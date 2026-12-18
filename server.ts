import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  applyCriticCorrections,
  buildArxivSearchQuery,
  computePaperTrendScore,
  isSafeAcademicFetchUrl,
  normalizeGeneratedReel,
  parseArxivAtomXml,
  withRateLimitRetry,
  type CandidatePaper,
  type CriticEvaluation,
} from './src/lib/agentPipeline.ts';
import { toDoiSlug } from './src/lib/reelLogic.ts';
import { buildFriendlyQuotaResponse, classifyGeminiQuotaError } from './src/lib/aiErrors.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const OPENALEX_USER_AGENT = 'ScholarReel/1.0 (mailto:research@scholarreel.app)';
const OPENALEX_MAILTO = 'research@scholarreel.app';

interface DiscoveredPaper {
  doi: string;
  title: string;
  abstract: string;
  authors: string[];
  year: number;
  publishedAt: string;
  venue: string;
  isPreprint: boolean;
  openAccessLicense: string;
  domain: string;
  field: string;
  topics: string[];
  citations: number;
  trendScore: number;
  sourceUrl: string;
  pdfUrl: string;
}

interface OpenAlexWork {
  id?: string;
  doi?: string;
  title?: string;
  publication_year?: number;
  publication_date?: string;
  cited_by_count?: number;
  type?: string;
  primary_location?: {
    source?: { display_name?: string; type?: string };
    pdf_url?: string;
    landing_page_url?: string;
  };
  open_access?: { oa_url?: string };
  authorships?: Array<{ author?: { display_name?: string } }>;
  concepts?: Array<{ display_name?: string }>;
  abstract_inverted_index?: Record<string, number[]>;
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Audio transcription and TTS require v1beta (SDK 3.0+ defaults to v1).
const audioAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function reconstructAbstract(invertedIndex: Record<string, number[]> | null | undefined): string {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const words: string[] = [];
  for (const [token, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      words[pos] = token;
    }
  }
  return words.filter(Boolean).join(' ').slice(0, 2400);
}

function mapOpenAlexWorkToCandidate(w: OpenAlexWork, domain: string): CandidatePaper {
  const cleanDoi = (w.doi ?? w.id ?? `openalex-${Date.now()}`)
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^https?:\/\/openalex\.org\//i, '');
  const venueName = w.primary_location?.source?.display_name ?? 'OpenAlex Repository';
  const isPreprint =
    w.type === 'preprint' ||
    w.primary_location?.source?.type === 'repository' ||
    /arxiv|biorxiv|medrxiv/i.test(venueName);
  const abstract = reconstructAbstract(w.abstract_inverted_index);

  return {
    doi: cleanDoi,
    doiSlug: toDoiSlug(cleanDoi),
    title: (w.title ?? 'Untitled Research Paper').slice(0, 400),
    abstract: abstract || `Open-access research paper published in ${venueName}.`,
    authors: (w.authorships ?? [])
      .map((a) => a.author?.display_name ?? '')
      .filter(Boolean)
      .slice(0, 10),
    year: w.publication_year ?? new Date().getUTCFullYear(),
    publishedAt: w.publication_date ?? `${w.publication_year ?? new Date().getUTCFullYear()}-01-01`,
    venue: venueName.slice(0, 200),
    isPreprint,
    openAccessLicense: 'CC-BY-4.0',
    domain,
    field: w.concepts?.[0]?.display_name ?? domain,
    topics: (w.concepts ?? [])
      .map((c) => c.display_name ?? '')
      .filter(Boolean)
      .slice(0, 6),
    citations: w.cited_by_count ?? 0,
    trendScore: Math.min(99, 72 + Math.log10((w.cited_by_count ?? 1) + 1) * 10),
    sourceUrl: w.primary_location?.landing_page_url ?? w.doi ?? 'https://openalex.org',
    pdfUrl: w.primary_location?.pdf_url ?? w.open_access?.oa_url ?? w.doi ?? 'https://openalex.org',
    sourceProvider: 'OpenAlex',
  };
}

async function fetchOpenAlexWorks(params: {
  queryText: string;
  domain: string;
  sort: 'cited_by_count:desc' | 'publication_date:desc';
  fromDate?: string;
  perPage: number;
}): Promise<CandidatePaper[]> {
  const filterParts = ['is_oa:true'];
  if (params.fromDate) {
    filterParts.push(`from_publication_date:${params.fromDate}`);
  }
  const url =
    `https://api.openalex.org/works?search=${encodeURIComponent(params.queryText)}` +
    `&filter=${encodeURIComponent(filterParts.join(','))}` +
    `&sort=${encodeURIComponent(params.sort)}` +
    `&per-page=${Math.min(12, Math.max(1, params.perPage))}` +
    `&mailto=${encodeURIComponent(OPENALEX_MAILTO)}`;

  const res = await fetch(url, {
    headers: { 'User-Agent': OPENALEX_USER_AGENT },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`OpenAlex responded with status ${res.status}`);
  }
  const json = (await res.json()) as { results?: OpenAlexWork[] };
  return (json.results ?? [])
    .filter((w) => Boolean(w.title))
    .map((w) => mapOpenAlexWorkToCandidate(w, params.domain));
}

async function fetchArxivCandidates(params: {
  targetDomains: string[];
  customKeywords: string[];
  maxResults: number;
}): Promise<CandidatePaper[]> {
  const searchQuery = buildArxivSearchQuery(params.targetDomains, params.customKeywords);
  const url = `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(
    searchQuery
  )}&start=0&max_results=${Math.min(12, Math.max(1, params.maxResults))}&sortBy=submittedDate&sortOrder=descending`;

  const res = await fetch(url, {
    headers: { 'User-Agent': OPENALEX_USER_AGENT },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`arXiv responded with status ${res.status}`);
  }
  const xml = await res.text();
  return parseArxivAtomXml(xml, params.targetDomains);
}

async function fetchSafeAcademicSnippets(rawUrl: string | undefined): Promise<string> {
  if (!rawUrl || !isSafeAcademicFetchUrl(rawUrl)) return '';
  try {
    const res = await fetch(rawUrl, {
      headers: { 'User-Agent': OPENALEX_USER_AGENT },
      signal: AbortSignal.timeout(5000),
      redirect: 'follow',
    });
    if (!res.ok || !isSafeAcademicFetchUrl(res.url || rawUrl)) return '';
    const contentType = res.headers.get('content-type') || '';
    if (!/text\/html|text\/plain|application\/xml/i.test(contentType)) return '';
    const html = (await res.text()).slice(0, 100_000);
    const stripped = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return stripped.slice(0, 3500);
  } catch {
    return '';
  }
}

const REEL_STORYBOARD_SCHEMA = {
  type: 'object',
  properties: {
    hookLine: { type: 'string' },
    totalDurationSec: { type: 'integer' },
    chapters: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          startSec: { type: 'integer' },
          endSec: { type: 'integer' },
        },
        required: ['id', 'label', 'startSec', 'endSec'],
      },
    },
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          chapterLabel: { type: 'string' },
          durationSec: { type: 'integer' },
          visualType: {
            type: 'string',
            enum: [
              'kinetic_hook',
              'problem_vs_solution',
              'animated_chart',
              'animated_flowchart',
              'concept_svg',
              'equation_reveal',
              'takeaway_limits',
            ],
          },
          headline: { type: 'string' },
          subtext: { type: 'string' },
          narration: { type: 'string' },
          visualData: {
            type: 'object',
            properties: {
              chartTitle: { type: 'string' },
              chartKind: { type: 'string', enum: ['bar', 'line', 'area'] },
              primaryLabel: { type: 'string' },
              baselineLabel: { type: 'string' },
              unit: { type: 'string' },
              highlightNote: { type: 'string' },
              metricValue: { type: 'string' },
              metricLabel: { type: 'string' },
              metricDelta: { type: 'string' },
              gapTitle: { type: 'string' },
              gapDetail: { type: 'string' },
              solutionTitle: { type: 'string' },
              solutionDetail: { type: 'string' },
              formula: { type: 'string' },
              formulaCaption: { type: 'string' },
              variables: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    symbol: { type: 'string' },
                    meaning: { type: 'string' },
                  },
                  required: ['symbol', 'meaning'],
                },
              },
              steps: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    detail: { type: 'string' },
                  },
                  required: ['title', 'detail'],
                },
              },
              impacts: { type: 'array', items: { type: 'string' } },
              limits: { type: 'array', items: { type: 'string' } },
              points: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    primary: { type: 'number' },
                    baseline: { type: 'number' },
                  },
                  required: ['name', 'primary'],
                },
              },
            },
          },
          svgCode: { type: 'string' },
        },
        required: [
          'id',
          'chapterLabel',
          'durationSec',
          'visualType',
          'headline',
          'subtext',
          'narration',
          'visualData',
          'svgCode',
        ],
      },
    },
    summaries: {
      type: 'object',
      properties: {
        eli5: { type: 'string' },
        practitioner: { type: 'string' },
        scholarly: { type: 'string' },
      },
      required: ['eli5', 'practitioner', 'scholarly'],
    },
    glossary: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          term: { type: 'string' },
          definition: { type: 'string' },
          timestampSec: { type: 'integer' },
        },
        required: ['term', 'definition', 'timestampSec'],
      },
    },
    bibtex: { type: 'string' },
    factCheckScore: { type: 'number' },
  },
  required: [
    'hookLine',
    'totalDurationSec',
    'chapters',
    'scenes',
    'summaries',
    'glossary',
    'bibtex',
    'factCheckScore',
  ],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'ScholarReel' });
  });

  // Legacy quick discovery endpoint retained for compatibility
  app.post('/api/papers/discover', async (req, res) => {
    try {
      const body = req.body as {
        domain?: string;
        keywords?: string[];
        sources?: string[];
        limit?: number;
      };
      const domain = typeof body.domain === 'string' && body.domain.trim() ? body.domain.trim() : 'AI & ML';
      const keywords = Array.isArray(body.keywords) ? body.keywords.filter((k) => typeof k === 'string') : [];
      const sources = Array.isArray(body.sources) && body.sources.length > 0 ? body.sources : ['arXiv', 'OpenAlex'];
      const count = Math.min(8, Math.max(1, Number(body.limit) || 3));

      const searchTerm = [domain.replace('&', ''), ...keywords.slice(0, 3)].join(' ').trim();
      const tasks: Array<Promise<CandidatePaper[]>> = [];

      if (sources.includes('OpenAlex')) {
        tasks.push(
          fetchOpenAlexWorks({
            queryText: searchTerm,
            domain,
            sort: 'cited_by_count:desc',
            perPage: count,
          })
        );
      }
      if (sources.includes('arXiv')) {
        tasks.push(
          fetchArxivCandidates({
            targetDomains: [domain],
            customKeywords: keywords,
            maxResults: count,
          })
        );
      }

      const settled = await Promise.allSettled(tasks);
      const papers: DiscoveredPaper[] = [];
      for (const r of settled) {
        if (r.status === 'fulfilled') {
          papers.push(...r.value);
        }
      }

      if (papers.length === 0) {
        res.status(502).json({ error: 'Unable to fetch papers from upstream academic repositories right now.' });
        return;
      }

      res.json({ papers: papers.slice(0, count * 2) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Discovery failed';
      res.status(500).json({ error: message });
    }
  });

  // 1. Agent 1 (Scout) + Agent 2 (Curator)
  app.post('/api/agents/scout', async (req, res) => {
    try {
      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured in the server environment. Configure it in Settings > Secrets.',
        });
        return;
      }

      const body = req.body as {
        targetDomains?: string[];
        customKeywords?: string[];
        existingDoiSlugs?: string[];
        maxCandidates?: number;
      };

      const targetDomains = Array.isArray(body.targetDomains) && body.targetDomains.length > 0
        ? body.targetDomains.filter((d): d is string => typeof d === 'string' && d.trim().length > 0).slice(0, 8)
        : ['AI & ML', 'Clean Energy & Batteries'];
      const customKeywords = Array.isArray(body.customKeywords)
        ? body.customKeywords.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).slice(0, 10)
        : [];
      const existingSet = new Set(
        (Array.isArray(body.existingDoiSlugs) ? body.existingDoiSlugs : [])
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => toDoiSlug(s))
      );
      const maxCandidates = Math.min(12, Math.max(2, Number(body.maxCandidates) || 12));

      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      const primaryDomain = targetDomains[0];
      const openAlexRecentQuery =
        (customKeywords[0] || primaryDomain.replace('&', '')).trim();
      const openAlexLandmarkQuery =
        (customKeywords[1] || primaryDomain.replace('&', '')).trim();

      const [recentOpenAlex, landmarkOpenAlex, arxivRecent] = await Promise.allSettled([
        fetchOpenAlexWorks({
          queryText: openAlexRecentQuery,
          domain: primaryDomain,
          sort: 'publication_date:desc',
          fromDate: thirtyDaysAgo,
          perPage: 6,
        }),
        fetchOpenAlexWorks({
          queryText: openAlexLandmarkQuery,
          domain: primaryDomain,
          sort: 'cited_by_count:desc',
          perPage: 6,
        }),
        fetchArxivCandidates({
          targetDomains,
          customKeywords,
          maxResults: 8,
        }),
      ]);

      const rawPool: CandidatePaper[] = [];
      let openAlexCount = 0;
      let arxivCount = 0;

      for (const result of [recentOpenAlex, landmarkOpenAlex]) {
        if (result.status === 'fulfilled') {
          openAlexCount += result.value.length;
          rawPool.push(...result.value);
        }
      }
      if (arxivRecent.status === 'fulfilled') {
        arxivCount = arxivRecent.value.length;
        rawPool.push(...arxivRecent.value);
      }

      if (rawPool.length === 0) {
        res.status(502).json({
          error: 'Unable to fetch open-access candidates from OpenAlex or arXiv right now.',
        });
        return;
      }

      // Deduplicate and filter out existing doiSlugs
      const seenSlugs = new Set<string>();
      let filteredOutCount = 0;
      const scoredCandidates: CandidatePaper[] = [];

      for (const candidate of rawPool) {
        const slug = toDoiSlug(candidate.doi);
        if (existingSet.has(slug)) {
          filteredOutCount += 1;
          continue;
        }
        if (seenSlugs.has(slug)) continue;
        seenSlugs.add(slug);

        const { trendScore, breakdown } = computePaperTrendScore(candidate, {
          targetDomains,
          customKeywords,
        });

        scoredCandidates.push({
          ...candidate,
          doiSlug: slug,
          trendScore,
          scoreBreakdown: breakdown,
        });
      }

      scoredCandidates.sort((a, b) => b.trendScore - a.trendScore);
      const topCandidates = scoredCandidates.slice(0, maxCandidates);

      if (topCandidates.length === 0) {
        res.json({
          shortlist: [],
          shortlistedPapers: [],
          candidates: [],
          stats: { fetchedCount: rawPool.length, openAlexCount, arxivCount, filteredOutCount },
        });
        return;
      }

      // Agent 2: Curator (single batched JSON call using gemini-3.5-flash-lite)
      const candidateSummaries = topCandidates.map((c, idx) => ({
        index: idx,
        doiSlug: c.doiSlug,
        doi: c.doi,
        title: c.title,
        domain: c.domain,
        venue: c.venue,
        publishedAt: c.publishedAt,
        citations: c.citations,
        trendScore: c.trendScore,
        sourceProvider: c.sourceProvider,
        abstractSnippet: c.abstract.slice(0, 420),
      }));

      const curatorInteraction = await withRateLimitRetry(() =>
        ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: `Screen these ${candidateSummaries.length} open-access research candidates and select the top 2 to 4 most compelling papers for both general curious readers and technical practitioners.

Target domains: ${targetDomains.join(', ')}
Custom keywords: ${customKeywords.join(', ') || 'None specified'}

Candidates:
${JSON.stringify(candidateSummaries, null, 2)}`,
          system_instruction:
            'You are Agent 2 (Research Curator) for ScholarReel. Pick 2-4 standout papers from the candidate list only, using exact doiSlug values from the input. Explain why each paper stands out scientifically and visually.',
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                shortlist: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      doiSlug: { type: 'string' },
                      rank: { type: 'integer' },
                      audienceHook: { type: 'string' },
                      rationale: { type: 'string' },
                      recommendedVisualFocus: { type: 'string' },
                    },
                    required: ['doiSlug', 'rank', 'audienceHook', 'rationale'],
                  },
                },
              },
              required: ['shortlist'],
            },
          },
        })
      );

      const rawCuratorText = curatorInteraction.output_text?.trim();
      if (!rawCuratorText) {
        res.status(502).json({ error: 'Curator agent returned an empty shortlist response.' });
        return;
      }

      const parsedCurator = JSON.parse(rawCuratorText) as {
        shortlist?: Array<{
          doiSlug: string;
          rank: number;
          audienceHook: string;
          rationale: string;
          recommendedVisualFocus?: string;
        }>;
      };

      const candidateMap = new Map(topCandidates.map((c) => [c.doiSlug, c]));
      const shortlist = (parsedCurator.shortlist ?? [])
        .filter((item) => candidateMap.has(item.doiSlug))
        .slice(0, 4);

      const shortlistedPapers = shortlist
        .map((s) => candidateMap.get(s.doiSlug))
        .filter((p): p is CandidatePaper => Boolean(p));

      res.json({
        shortlist,
        shortlistedPapers,
        candidates: topCandidates,
        stats: {
          fetchedCount: rawPool.length,
          openAlexCount,
          arxivCount,
          filteredOutCount,
        },
      });
    } catch (err) {
      if (classifyGeminiQuotaError(err) !== 'none') {
        const quota = buildFriendlyQuotaResponse('scout', err);
        res.status(quota.status).json(quota);
        return;
      }
      const msg = err instanceof Error ? err.message : 'Scout agent failed';
      res.status(500).json({ error: msg });
    }
  });

  // 2. Agent 3 (Scriptwriter & Animator) + Agent 4 (Anti-Hallucination Critic)
  app.post('/api/agents/generate-reel', async (req, res) => {
    try {
      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured in the server environment. Configure it in Settings > Secrets.',
        });
        return;
      }

      const body = req.body as {
        paper?: Partial<CandidatePaper> & { fullTextUrl?: string; fullTextSnippets?: string };
        fullTextUrl?: string;
        fullTextSnippets?: string;
      } & Partial<CandidatePaper>;

      const rawPaper = body.paper && typeof body.paper === 'object' ? body.paper : body;
      const title = typeof rawPaper.title === 'string' ? rawPaper.title.trim() : '';
      const doi = typeof rawPaper.doi === 'string' ? rawPaper.doi.trim() : '';
      if (!title || !doi) {
        res.status(400).json({ error: 'Selected paper must include at least title and doi.' });
        return;
      }

      const paperMeta = {
        doi,
        doiSlug: toDoiSlug(doi),
        title,
        abstract:
          typeof rawPaper.abstract === 'string' && rawPaper.abstract.trim()
            ? rawPaper.abstract.trim()
            : `Open-access study titled "${title}".`,
        authors: Array.isArray(rawPaper.authors)
          ? rawPaper.authors.filter((a): a is string => typeof a === 'string').slice(0, 12)
          : ['ScholarReel Contributors'],
        year: Number(rawPaper.year) || new Date().getUTCFullYear(),
        publishedAt:
          typeof rawPaper.publishedAt === 'string' && rawPaper.publishedAt.trim()
            ? rawPaper.publishedAt.trim()
            : new Date().toISOString().slice(0, 10),
        venue:
          typeof rawPaper.venue === 'string' && rawPaper.venue.trim()
            ? rawPaper.venue.trim()
            : 'Open Access Repository',
        isPreprint: Boolean(rawPaper.isPreprint),
        openAccessLicense:
          typeof rawPaper.openAccessLicense === 'string' && rawPaper.openAccessLicense.trim()
            ? rawPaper.openAccessLicense.trim()
            : 'CC-BY-4.0',
        domain:
          typeof rawPaper.domain === 'string' && rawPaper.domain.trim()
            ? rawPaper.domain.trim()
            : 'AI & ML',
        field:
          typeof rawPaper.field === 'string' && rawPaper.field.trim()
            ? rawPaper.field.trim()
            : 'Research',
        topics: Array.isArray(rawPaper.topics)
          ? rawPaper.topics.filter((t): t is string => typeof t === 'string').slice(0, 10)
          : [],
        citations: Math.max(0, Math.round(Number(rawPaper.citations) || 0)),
        trendScore: Math.max(0, Number(rawPaper.trendScore) || 80),
        sourceUrl: typeof rawPaper.sourceUrl === 'string' ? rawPaper.sourceUrl : '',
        pdfUrl: typeof rawPaper.pdfUrl === 'string' ? rawPaper.pdfUrl : '',
      };

      const candidateTextUrl =
        (typeof body.fullTextUrl === 'string' && body.fullTextUrl) ||
        (typeof rawPaper.fullTextUrl === 'string' && rawPaper.fullTextUrl) ||
        paperMeta.sourceUrl;
      const fetchedSnippets = await fetchSafeAcademicSnippets(candidateTextUrl);
      const userSuppliedSnippets =
        (typeof body.fullTextSnippets === 'string' && body.fullTextSnippets) ||
        (typeof rawPaper.fullTextSnippets === 'string' && rawPaper.fullTextSnippets) ||
        '';

      const sourceEvidence = [
        `Title: ${paperMeta.title}`,
        `Authors: ${paperMeta.authors.join(', ')}`,
        `Venue: ${paperMeta.venue} (${paperMeta.year})`,
        `DOI: ${paperMeta.doi}`,
        `Citations: ${paperMeta.citations}`,
        `Abstract: ${paperMeta.abstract}`,
        userSuppliedSnippets ? `Additional Snippets: ${userSuppliedSnippets.slice(0, 3000)}` : '',
        fetchedSnippets ? `Fetched Open-Access Excerpts: ${fetchedSnippets}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const scriptwriterPrompt = `Turn this open-access research paper into a complete 3-to-5-minute animated storyboard (10 to 12 scenes, ~500-650 narration words total, 180-300 seconds total duration).

${sourceEvidence}

Strict Storyboard Requirements:
1. Cover exactly these 5 chapters in order:
   - "01. Hook" (~20s total, 1-2 scenes)
   - "02. The Gap" (~45s total, 2 scenes)
   - "03. Core Method" (~90s total, 3-4 scenes)
   - "04. Key Evidence" (~75s total, 2-3 scenes)
   - "05. Limits & Impact" (~30s total, 1-2 scenes)
2. Produce 10 to 12 scenes total (~500-650 words across all scene.narration fields combined).
3. Vary visualType across scenes and MUST include:
   - At least 1 "animated_chart" scene using ONLY real metrics/trends grounded in the source paper (populate visualData.points with name, primary, optional baseline, chartKind, unit, highlightNote).
   - At least 1 "animated_flowchart" scene (populate visualData.steps with 3-4 concrete pipeline steps: title, detail).
   - At least 1 "concept_svg" scene with a clean minimal geometric SVG diagram using ONLY simple geometric elements (<rect>, <circle>, <ellipse>, <line>, <polygon>, <path>, <text>) and viewBox="0 0 400 300" (no scripts, no external refs).
   - Also use "kinetic_hook", "problem_vs_solution", "equation_reveal", and "takeaway_limits" where appropriate.
4. Provide 3 tailored depth summaries: "eli5", "practitioner", and "scholarly".
5. Provide 5 to 8 glossary terms with clear definitions and accurate timestampSec.
6. Provide valid BibTeX for the paper.
7. NEVER fabricate numbers, p-values, sample sizes, or experimental metrics not grounded in the source evidence.`;

      let scriptModelUsed = 'gemini-4-hydrogen';
      const runScriptwriter = (model: string, timeoutMs: number) => {
        const payload = {
          model,
          input: scriptwriterPrompt,
          system_instruction:
            'You are Agent 3 (Science Scriptwriter & Visual Director). Output strictly valid JSON matching the schema. Ground every claim and number strictly in the source text.',
          stream: false as const,
          store: false,
          response_format: {
            type: 'text' as const,
            mime_type: 'application/json' as const,
            schema: REEL_STORYBOARD_SCHEMA,
          },
          ...(model === 'gemini-4-hydrogen'
            ? { generation_config: { thinking_level: 'low' as const } }
            : {}),
        };
        return withRateLimitRetry(
          () => runWithTimeout(ai.interactions.create(payload), timeoutMs, model),
          { delaysMs: [15000, 30000] }
        );
      };

      let scriptInteraction;
      try {
        scriptInteraction = await runScriptwriter('gemini-4-hydrogen', 25000);
      } catch {
        try {
          scriptModelUsed = 'gemini-3.8-flash';
          scriptInteraction = await runScriptwriter('gemini-3.8-flash', 25000);
        } catch {
          scriptModelUsed = 'gemini-3.5-flash-lite';
          scriptInteraction = await runScriptwriter('gemini-3.5-flash-lite', 60000);
        }
      }

      const scriptRaw = scriptInteraction.output_text?.trim();
      if (!scriptRaw) {
        res.status(502).json({ error: 'Scriptwriter agent returned an empty storyboard.' });
        return;
      }

      const rawParsedStoryboard = JSON.parse(scriptRaw) as Record<string, unknown>;
      const normalizedReel = normalizeGeneratedReel(rawParsedStoryboard, paperMeta);

      // Step B (Anti-Hallucination Critic): wait 4 seconds respecting free-tier RPM limits
      await sleepMs(4000);

      const criticPrompt = `Cross-check EVERY numerical statistic, chart data point, and causal claim in this generated storyboard against the source paper evidence.

SOURCE PAPER EVIDENCE:
${sourceEvidence}

GENERATED STORYBOARD TO AUDIT:
${JSON.stringify({
  hookLine: normalizedReel.hookLine,
  summaries: normalizedReel.summaries,
  scenes: normalizedReel.scenes.map((s) => ({
    id: s.id,
    chapterLabel: s.chapterLabel,
    visualType: s.visualType,
    headline: s.headline,
    subtext: s.subtext,
    narration: s.narration,
    visualData: s.visualData,
  })),
})}

If any specific number or claim in the storyboard is fabricated or unsupported by the source paper evidence, list a correction entry with the exact fabricatedClaim substring to strip or replace. Return factCheckScore on a 0 to 100 percentage scale (for example, 96 for 96%, never 0.96 or 1.0).`;

      const criticInteraction = await withRateLimitRetry(
        () =>
          ai.interactions.create({
            model: 'gemini-3.5-flash-lite',
            input: criticPrompt,
            system_instruction:
              'You are Agent 4 (Anti-Hallucination Critic). Verify every numerical claim, chart figure, and causal assertion against the source paper. Be strict and accurate. Always express factCheckScore on a 0-100 scale (e.g. 95, not 0.95).',
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  factCheckScore: {
                    type: 'number',
                    description: 'Verification confidence score on a 0 to 100 scale (e.g. 95 for 95%).',
                  },
                  warnings: { type: 'array', items: { type: 'string' } },
                  corrections: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        sceneId: { type: 'string' },
                        fabricatedClaim: { type: 'string' },
                        replacementText: { type: 'string' },
                        action: { type: 'string', enum: ['strip', 'replace'] },
                      },
                      required: ['fabricatedClaim', 'action'],
                    },
                  },
                },
                required: ['factCheckScore', 'warnings', 'corrections'],
              },
            },
          }),
        { delaysMs: [15000, 30000] }
      );

      let criticEval: CriticEvaluation = {
        factCheckScore: normalizedReel.factCheckScore,
        warnings: [],
        corrections: [],
      };
      const criticText = criticInteraction.output_text?.trim();
      if (criticText) {
        const parsedCritic = JSON.parse(criticText) as Partial<CriticEvaluation>;
        criticEval = {
          factCheckScore:
            typeof parsedCritic.factCheckScore === 'number'
              ? parsedCritic.factCheckScore
              : normalizedReel.factCheckScore,
          warnings: Array.isArray(parsedCritic.warnings) ? parsedCritic.warnings : [],
          corrections: Array.isArray(parsedCritic.corrections) ? parsedCritic.corrections : [],
        };
      }

      const { reel: verifiedReel, correctionsApplied } = applyCriticCorrections(
        normalizedReel,
        criticEval
      );

      res.json({
        paper: {
          ...paperMeta,
          id: paperMeta.doiSlug,
        },
        reel: {
          ...verifiedReel,
          id: paperMeta.doiSlug,
        },
        factCheckScore: verifiedReel.factCheckScore,
        warnings: criticEval.warnings,
        correctionsApplied,
        modelUsed: scriptModelUsed,
      });
    } catch (err) {
      if (classifyGeminiQuotaError(err) !== 'none') {
        const quota = buildFriendlyQuotaResponse('generate', err);
        res.status(quota.status).json(quota);
        return;
      }
      const msg = err instanceof Error ? err.message : 'Reel generation agent failed';
      res.status(500).json({ error: msg });
    }
  });

  // Legacy synthesis alias kept compatible with existing SettingsDrawer calls
  app.post('/api/reels/synthesize', async (req, res) => {
    try {
      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured in the server environment. Configure it in Settings > Secrets.',
        });
        return;
      }

      const body = req.body as { paper?: DiscoveredPaper };
      const paper = body.paper;
      if (!paper || !paper.title) {
        res.status(400).json({ error: 'Paper metadata with a title is required.' });
        return;
      }

      const interaction = await withRateLimitRetry(() =>
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: `Transform this scientific paper into a structured, engaging 5-chapter vertical research reel (~200 seconds).
Paper Title: ${paper.title}
Authors: ${(paper.authors || []).join(', ')}
Venue: ${paper.venue} (${paper.year})
DOI: ${paper.doi}
Domain: ${paper.domain}
Abstract: ${paper.abstract}`,
          system_instruction:
            'You are an expert science communicator and academic editor. Return strictly valid JSON matching the requested schema without fabricated citations.',
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: REEL_STORYBOARD_SCHEMA,
          },
        })
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty response.' });
        return;
      }

      const synthesized = normalizeGeneratedReel(JSON.parse(rawText), paper);
      res.json({ synthesized });
    } catch (err) {
      if (classifyGeminiQuotaError(err) !== 'none') {
        const quota = buildFriendlyQuotaResponse('generate', err);
        res.status(quota.status).json(quota);
        return;
      }
      const message = err instanceof Error ? err.message : 'Reel synthesis failed';
      res.status(500).json({ error: message });
    }
  });

  // 3. Grounded Q&A Chat with Paper
  app.post('/api/chat-paper', async (req, res) => {
    try {
      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured in the server environment.',
        });
        return;
      }

      const body = req.body as {
        paperContext?: {
          title?: string;
          authors?: string[];
          venue?: string;
          year?: number;
          doi?: string;
          hookLine?: string;
          summaries?: { eli5?: string; practitioner?: string; scholarly?: string };
          scenes?: Array<{
            chapterLabel?: string;
            headline?: string;
            subtext?: string;
            narration?: string;
          }>;
          glossary?: Array<{ term?: string; definition?: string }>;
        };
        question?: string;
        depth?: 'eli5' | 'practitioner' | 'scholarly';
      };

      const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1000) : '';
      if (!question) {
        res.status(400).json({ error: 'A non-empty question is required.' });
        return;
      }

      const ctx = body.paperContext;
      if (!ctx || !ctx.title) {
        res.status(400).json({ error: 'paperContext with paper title and content is required.' });
        return;
      }

      const depth =
        body.depth === 'eli5' || body.depth === 'scholarly' ? body.depth : 'practitioner';

      const serializedContext = JSON.stringify(
        {
          title: String(ctx.title).slice(0, 400),
          authors: Array.isArray(ctx.authors) ? ctx.authors.slice(0, 12) : [],
          venue: ctx.venue || '',
          year: ctx.year || '',
          doi: ctx.doi || '',
          hookLine: ctx.hookLine || '',
          summaries: ctx.summaries || {},
          scenes: Array.isArray(ctx.scenes) ? ctx.scenes.slice(0, 15) : [],
          glossary: Array.isArray(ctx.glossary) ? ctx.glossary.slice(0, 20) : [],
        },
        null,
        2
      );

      const chatPayload = {
        model: 'gemini-3.5-flash-lite',
        input: `PAPER CONTEXT (ONLY SOURCE OF TRUTH):
${serializedContext}

USER EXPLANATION DEPTH: ${depth}
USER QUESTION: ${question}`,
        system_instruction: `You are a strictly grounded research paper Q&A assistant for ScholarReel.
Rules:
1. Answer ONLY using facts explicitly present in the provided PAPER CONTEXT (summaries, scenes, visual data, and glossary).
2. Adapt explanation complexity to the requested depth ("eli5" = intuitive analogy, "practitioner" = concrete engineering/applied takeaways, "scholarly" = rigorous technical detail).
3. If the provided PAPER CONTEXT does not cover or specify the answer to the user's question, explicitly say so (e.g. "This paper's provided summary, scenes, and glossary do not cover [topic].") and set grounded=false. NEVER speculate or bring in outside facts.
4. List any chapterLabel names from the context that support your answer in citedChapters.`,
        stream: false as const,
        store: false,
        response_format: {
          type: 'text' as const,
          mime_type: 'application/json' as const,
          schema: {
            type: 'object',
            properties: {
              answer: { type: 'string' },
              citedChapters: { type: 'array', items: { type: 'string' } },
              grounded: { type: 'boolean' },
            },
            required: ['answer', 'citedChapters', 'grounded'],
          },
        },
      };

      const chatInteraction = await withRateLimitRetry(
        () => runWithTimeout(ai.interactions.create(chatPayload), 20000, 'gemini-3.5-flash-lite-chat'),
        { delaysMs: [2000, 5000] }
      );

      const rawChat = chatInteraction.output_text?.trim();
      if (!rawChat) {
        res.status(502).json({ error: 'Paper Q&A returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(rawChat) as {
        answer?: string;
        citedChapters?: string[];
        grounded?: boolean;
      };

      res.json({
        answer: parsed.answer || 'Unable to derive an answer from the provided paper context.',
        citedChapters: Array.isArray(parsed.citedChapters) ? parsed.citedChapters.slice(0, 6) : [],
        grounded: Boolean(parsed.grounded),
      });
    } catch (err) {
      if (classifyGeminiQuotaError(err) !== 'none') {
        const quota = buildFriendlyQuotaResponse('chat', err);
        res.status(quota.status).json(quota);
        return;
      }
      const msg = err instanceof Error ? err.message : 'Paper Q&A failed';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/tts', async (req, res) => {
    try {
      const client =
        audioAi ??
        (process.env.GEMINI_API_KEY
          ? new GoogleGenAI({
              apiKey: process.env.GEMINI_API_KEY,
              apiVersion: 'v1beta',
              httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
            })
          : null);

      if (!client) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured in the server environment.',
        });
        return;
      }

      const body = req.body as {
        text?: string;
        style?: string;
        voice?: string;
      };
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 1500) : '';
      if (!text) {
        res.status(400).json({ error: 'Non-empty narration text is required.' });
        return;
      }

      const allowedVoices = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);
      const voice =
        typeof body.voice === 'string' && allowedVoices.has(body.voice) ? body.voice : 'Kore';
      const toneStyle =
        typeof body.style === 'string' && body.style.trim()
          ? body.style.trim().slice(0, 200)
          : 'Clear, enthusiastic, well-paced science communicator';

      const ttsPayload = {
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text' as const,
            text,
            annotations: [
              {
                type: 'speech_metadata' as const,
                style: toneStyle,
              },
            ],
          },
        ],
        response_format: { type: 'audio' as const },
        generation_config: {
          speech_config: [
            {
              language: 'en-US',
              voice,
            },
          ],
        },
        stream: false as const,
        store: false,
      };

      const interaction = await runWithTimeout(
        client.interactions.create(ttsPayload),
        12000,
        'gemini-3.8-flash-lite-tts'
      );

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'TTS model returned empty audio output.' });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
      });
    } catch (err) {
      if (classifyGeminiQuotaError(err) !== 'none') {
        const quota = buildFriendlyQuotaResponse('tts', err);
        res.status(quota.status).json(quota);
        return;
      }
      const msg = err instanceof Error ? err.message : 'TTS generation failed';
      const statusProp = (err as { status?: number })?.status;
      res.status(statusProp && statusProp >= 400 && statusProp < 600 ? statusProp : 500).json({
        error: msg,
      });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`ScholarReel server listening on http://0.0.0.0:${PORT}`);
  });
  httpServer.requestTimeout = 300_000;
}

void startServer();
