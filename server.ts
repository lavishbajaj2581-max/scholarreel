import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  applyCriticCorrections,
  buildArxivSearchQuery,
  buildOpenAlexTopicSearchUrl,
  computePaperTrendScore,
  isSafeAcademicFetchUrl,
  normalizeGeneratedReel,
  parseArxivAtomXml,
  parseStrictJsonResponse,
  reconstructOpenAlexAbstract,
  withRateLimitRetry,
  type CandidatePaper,
  type CriticEvaluation,
} from './src/lib/agentPipeline.ts';
import { resolveUniquePaperSlug, toDoiSlug } from './src/lib/reelLogic.ts';
import { buildFriendlyQuotaResponse, classifyGeminiQuotaError } from './src/lib/aiErrors.ts';
import { extractBearerToken, verifyFirebaseIdToken } from './src/lib/authVerify.ts';
import {
  ReelAudioError,
  synthesizeAndStoreFullReelAudio,
} from './src/lib/serverReelAudio.ts';
import {
  BITES_CATALOG_CACHE_TTL_MS,
  fetchBitesCatalogViaRest,
  fetchFieldReelsViaRest,
  fetchGlobalStatsViaRest,
  fetchKnowledgeBiteBySlugViaRest,
  fetchLatestPublishedReelsViaRest,
  fetchReelBySlugViaRest,
  fetchRelatedReelsViaRest,
  fetchSitemapEntriesViaRest,
  findBiteForReelViaRest,
  getServerFirestoreTelemetry,
  QUOTA_COOLDOWN_MS,
  REST_PAGE_LIMIT,
} from './src/lib/firestoreRest.ts';
import {
  buildFieldJsonLd,
  buildFieldSemanticHtml,
  buildHowItWorksJsonLd,
  buildHowItWorksSemanticHtml,
  buildInitialReelSummaries,
  buildKnowledgeBiteJsonLd,
  buildKnowledgeBiteSemanticHtml,
  buildKnowledgeBoxJsonLd,
  buildKnowledgeBoxSemanticHtml,
  buildReelJsonLd,
  buildReelSemanticHtml,
  buildRobotsTxt,
  buildSitemapXml,
  extractReelSeoContent,
  injectSeoIntoHtml,
  resolveFieldFromSlug,
  toFieldSlug,
  type SeoInjectionPayload,
} from './src/lib/seo.ts';
import { buildBiteSlug } from './src/lib/knowledgeBites.ts';
import { OPENALEX_26_FIELDS } from './src/data/openalexTaxonomy.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadFirebaseWebApiKey(): string {
  const envKey = process.env.FIREBASE_WEB_API_KEY?.trim();
  if (envKey) return envKey;
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
      if (typeof parsed.apiKey === 'string' && parsed.apiKey.trim()) {
        return parsed.apiKey.trim();
      }
    }
  } catch {
    // Ignore read error; middleware returns 500 cleanly if key is absent
  }
  return '';
}

const FIREBASE_WEB_API_KEY = loadFirebaseWebApiKey();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';
const CANONICAL_BASE_URL = "https://scholarreel.ai.studio";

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
  primary_topic?: {
    display_name?: string;
    field?: { display_name?: string };
    domain?: { display_name?: string };
  };
  topics?: Array<{ display_name?: string }>;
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
  return reconstructOpenAlexAbstract(invertedIndex, 2400);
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

  const openAlexField = w.primary_topic?.field?.display_name ?? w.concepts?.[0]?.display_name ?? domain;
  const openAlexDomain = w.primary_topic?.domain?.display_name ?? domain;
  const topicList = Array.from(
    new Set(
      [
        w.primary_topic?.display_name ?? '',
        ...(w.topics ?? []).map((t) => t.display_name ?? ''),
        ...(w.concepts ?? []).map((c) => c.display_name ?? ''),
      ].filter(Boolean)
    )
  ).slice(0, 6);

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
    domain: openAlexDomain,
    field: openAlexField,
    topics: topicList,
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

interface EuropePmcResult {
  id?: string;
  pmid?: string;
  pmcid?: string;
  doi?: string;
  title?: string;
  authorString?: string;
  journalTitle?: string;
  pubYear?: string;
  firstPublicationDate?: string;
  abstractText?: string;
  citedByCount?: number;
  isOpenAccess?: string;
}

async function findOpenAlexPaperForTopic(params: {
  topic: string;
  existingDoiSlugs: string[];
}): Promise<CandidatePaper | null> {
  const existingSet = new Set(
    params.existingDoiSlugs
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .map((s) => toDoiSlug(s))
  );

  const pickUnseenCandidate = (candidate: CandidatePaper): CandidatePaper | null => {
    const slug = resolveUniquePaperSlug({
      doi: candidate.doi,
      id: candidate.doiSlug,
      title: candidate.title,
    });
    if (existingSet.has(slug)) return null;
    if (!candidate.abstract || candidate.abstract.trim().length < 40) return null;
    return {
      ...candidate,
      doiSlug: slug,
    };
  };

  // 1. Primary: OpenAlex open-access works with abstracts
  let openAlexRateLimited = false;
  const attempts: Array<{ sort: 'cited_by_count:desc' | 'relevance_score:desc'; page: number }> = [
    { sort: 'cited_by_count:desc', page: 1 },
    { sort: 'cited_by_count:desc', page: 2 },
    { sort: 'relevance_score:desc', page: 1 },
  ];

  for (const attempt of attempts) {
    try {
      const url = buildOpenAlexTopicSearchUrl({
        topic: params.topic,
        perPage: 10,
        page: attempt.page,
        sort: attempt.sort,
        mailto: OPENALEX_MAILTO,
      });
      const res = await fetch(url, {
        headers: { 'User-Agent': OPENALEX_USER_AGENT },
        signal: AbortSignal.timeout(7000),
      });
      if (res.status === 429 || res.status === 403) {
        openAlexRateLimited = true;
        break;
      }
      if (!res.ok) continue;

      const json = (await res.json()) as { results?: OpenAlexWork[] };
      const works = (json.results ?? []).filter((w) => Boolean(w.title));
      for (const work of works) {
        const picked = pickUnseenCandidate(mapOpenAlexWorkToCandidate(work, params.topic));
        if (picked) return picked;
      }
    } catch {
      break;
    }
  }

  // 2. Fallback A: arXiv Atom API (always open access with full abstracts, no API key required)
  const arxivQueries = [
    `all:"${params.topic.replace(/"/g, '').trim()}"`,
    `all:${params.topic.replace(/[^\w\s-]/g, ' ').trim()}`,
  ];
  for (const q of arxivQueries) {
    try {
      const arxivUrl =
        `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(q)}` +
        `&start=0&max_results=10&sortBy=relevance&sortOrder=descending`;
      const res = await fetch(arxivUrl, {
        headers: { 'User-Agent': OPENALEX_USER_AGENT },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const xml = await res.text();
      const parsed = parseArxivAtomXml(xml, [params.topic]);
      for (const candidate of parsed) {
        const picked = pickUnseenCandidate(candidate);
        if (picked) return picked;
      }
    } catch {
      // Continue to Europe PMC fallback
    }
  }

  // 3. Fallback B: Europe PMC Open-Access Repository (covers Life, Health, Physical & Social Sciences)
  try {
    const epmcUrl =
      `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(
        `(${params.topic}) AND OPEN_ACCESS:Y`
      )}&format=json&resultType=core&pageSize=10`;
    const res = await fetch(epmcUrl, {
      headers: { 'User-Agent': OPENALEX_USER_AGENT },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        resultList?: { result?: EuropePmcResult[] };
      };
      const rows = json.resultList?.result ?? [];
      for (const r of rows) {
        const title = (r.title ?? '').replace(/<[^>]+>/g, '').trim();
        const abstract = (r.abstractText ?? '').replace(/<[^>]+>/g, '').trim();
        const rawDoi = (r.doi ?? r.pmcid ?? r.pmid ?? r.id ?? '').trim();
        if (!title || !rawDoi || abstract.length < 40) continue;
        const yearNum = Number(r.pubYear) || new Date().getUTCFullYear();
        const doiSlug = toDoiSlug(rawDoi, title);
        const candidate: CandidatePaper = {
          doi: rawDoi,
          doiSlug,
          title: title.slice(0, 400),
          abstract: abstract.slice(0, 2400),
          authors: (r.authorString ?? 'ScholarReel Contributors')
            .split(/,\s*/)
            .filter(Boolean)
            .slice(0, 10),
          year: yearNum,
          publishedAt: r.firstPublicationDate || `${yearNum}-01-01`,
          venue: (r.journalTitle || 'Europe PMC Open Access').slice(0, 200),
          isPreprint: /preprint|biorxiv|medrxiv/i.test(r.journalTitle || ''),
          openAccessLicense: 'CC-BY-4.0',
          domain: params.topic,
          field: params.topic,
          topics: [params.topic],
          citations: Number(r.citedByCount) || 0,
          trendScore: Math.min(98, 74 + Math.log10((Number(r.citedByCount) || 1) + 1) * 10),
          sourceUrl: r.doi
            ? `https://doi.org/${encodeURIComponent(r.doi)}`
            : `https://europepmc.org/article/PMC/${r.pmcid || r.id || ''}`,
          pdfUrl: r.pmcid
            ? `https://europepmc.org/articles/${r.pmcid}?pdf=render`
            : r.doi
              ? `https://doi.org/${encodeURIComponent(r.doi)}`
              : 'https://europepmc.org',
          sourceProvider: 'OpenAlex',
        };
        const picked = pickUnseenCandidate(candidate);
        if (picked) return picked;
      }
    }
  } catch {
    // Handled cleanly below
  }

  if (openAlexRateLimited) {
    throw new Error(
      `OpenAlex is temporarily rate-limited and no matching open-access papers were found on arXiv/Europe PMC for "${params.topic}". Try another keyword!`
    );
  }
  return null;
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

  const requireFirebaseAuth: express.RequestHandler = async (req, res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({ error: 'Sign in required to generate reels.' });
      return;
    }
    const result = await verifyFirebaseIdToken(token, FIREBASE_WEB_API_KEY);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.locals.firebaseUser = result.user;
    next();
  };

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

  // Fast topic paper lookup via OpenAlex (type:article|preprint, is_oa:true, has_abstract:true)
  app.post('/api/papers/find-for-topic', requireFirebaseAuth, async (req, res) => {
    try {
      const body = req.body as {
        topic?: string;
        existingDoiSlugs?: string[];
      };
      const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 120) : '';
      if (!topic) {
        res.status(400).json({ error: 'Please enter a research topic or keyword first.' });
        return;
      }

      const existingDoiSlugs = Array.isArray(body.existingDoiSlugs)
        ? body.existingDoiSlugs.filter((s): s is string => typeof s === 'string')
        : [];

      const paper = await findOpenAlexPaperForTopic({ topic, existingDoiSlugs });
      if (!paper) {
        res.status(404).json({
          error: `No fresh open-access papers with abstracts were found for "${topic}" outside your feed.`,
        });
        return;
      }

      res.json({ paper });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to search OpenAlex.';
      res.status(502).json({ error: message });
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

  // 2. Agent 3 (Scriptwriter & Animator) + optional Agent 4 (Anti-Hallucination Critic)
  app.post('/api/agents/generate-reel', requireFirebaseAuth, async (req, res) => {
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
        topic?: string;
        existingDoiSlugs?: string[];
        quickMode?: boolean;
        fullTextUrl?: string;
        fullTextSnippets?: string;
      } & Partial<CandidatePaper>;

      let rawPaper: Partial<CandidatePaper> & { fullTextUrl?: string; fullTextSnippets?: string } =
        body.paper && typeof body.paper === 'object' ? body.paper : body;

      if ((!rawPaper.title || !rawPaper.doi) && typeof body.topic === 'string' && body.topic.trim()) {
        const discovered = await findOpenAlexPaperForTopic({
          topic: body.topic.trim(),
          existingDoiSlugs: Array.isArray(body.existingDoiSlugs) ? body.existingDoiSlugs : [],
        });
        if (!discovered) {
          res.status(404).json({
            error: `No fresh open-access papers with abstracts were found for "${body.topic.trim()}".`,
          });
          return;
        }
        rawPaper = discovered;
      }

      const title = typeof rawPaper.title === 'string' ? rawPaper.title.trim() : '';
      const doi = typeof rawPaper.doi === 'string' ? rawPaper.doi.trim() : '';
      if (!title || !doi) {
        res.status(400).json({ error: 'Selected paper must include title and doi (or provide a topic).' });
        return;
      }

      const uniqueSlug = resolveUniquePaperSlug({
        doi,
        id: typeof rawPaper.doiSlug === 'string' ? rawPaper.doiSlug : '',
        title,
      });

      const paperMeta = {
        doi,
        doiSlug: uniqueSlug,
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
            : 'Physical Sciences',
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

      const scriptwriterPrompt = `Turn this open-access research paper into a complete 3-to-5-minute animated storyboard (8 to 10 scenes, ~450-600 narration words total, 180-280 seconds total duration).

${sourceEvidence}

Strict Storyboard Requirements:
1. Cover exactly these 5 chapters in order:
   - "01. Hook" (~20s total, 1-2 scenes)
   - "02. The Gap" (~40s total, 1-2 scenes)
   - "03. Core Method" (~75s total, 2-3 scenes)
   - "04. Key Evidence" (~65s total, 2 scenes)
   - "05. Limits & Impact" (~30s total, 1-2 scenes)
2. Produce 8 to 10 scenes total (~450-600 words across all scene.narration fields combined).
3. Vary visualType across scenes and MUST include:
   - At least 1 "animated_chart" scene using ONLY real metrics/trends grounded in the source paper (populate visualData.points with name, primary, optional baseline, chartKind, unit, highlightNote).
   - At least 1 "animated_flowchart" scene (populate visualData.steps with 3-4 concrete pipeline steps: title, detail).
   - At least 1 "concept_svg" scene with a clean minimal geometric SVG diagram using ONLY simple geometric elements (<rect>, <circle>, <ellipse>, <line>, <polygon>, <path>, <text>) and viewBox="0 0 400 300" (no scripts, no external refs).
   - Also use "kinetic_hook", "problem_vs_solution", "equation_reveal", and "takeaway_limits" where appropriate.
4. Provide 3 tailored depth summaries: "eli5", "practitioner", and "scholarly".
5. Provide 5 to 8 glossary terms with clear definitions and accurate timestampSec.
6. Provide valid BibTeX for the paper.
7. NEVER fabricate numbers, p-values, sample sizes, or experimental metrics not grounded in the source evidence.`;

      const runScriptwriter = (model: string, timeoutMs: number) =>
        runWithTimeout(
          ai.interactions.create({
            model,
            input: scriptwriterPrompt,
            system_instruction:
              'You are Agent 3 (Science Scriptwriter & Visual Director). Output strictly valid JSON matching the schema. Ground every claim and number strictly in the source text.',
            stream: false,
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: REEL_STORYBOARD_SCHEMA,
            },
          }),
          timeoutMs,
          model
        );

      let scriptModelUsed = 'gemini-3.8-flash';
      let rawParsedStoryboard: Record<string, unknown> | null = null;
      let primaryError: unknown = null;

      try {
        const scriptInteraction = await runScriptwriter('gemini-3.8-flash', 55000);
        const scriptRaw = scriptInteraction.output_text?.trim();
        if (!scriptRaw) {
          throw new Error('gemini-3.8-flash returned an empty response.');
        }
        rawParsedStoryboard = parseStrictJsonResponse<Record<string, unknown>>(scriptRaw);
      } catch (err) {
        primaryError = err;
        try {
          scriptModelUsed = 'gemini-3.5-flash-lite';
          const fallbackInteraction = await withRateLimitRetry(
            () => runScriptwriter('gemini-3.5-flash-lite', 50000),
            { delaysMs: [3000] }
          );
          const fallbackRaw = fallbackInteraction.output_text?.trim();
          if (!fallbackRaw) {
            throw new Error('gemini-3.5-flash-lite returned an empty response.');
          }
          rawParsedStoryboard = parseStrictJsonResponse<Record<string, unknown>>(fallbackRaw);
        } catch (fallbackErr) {
          throw fallbackErr ?? primaryError;
        }
      }

      const normalizedReel = normalizeGeneratedReel(rawParsedStoryboard, paperMeta);

      let verifiedReel = normalizedReel;
      let warnings: string[] = [];
      let correctionsApplied = 0;

      // Full Anti-Hallucination Critic pass for scheduled/admin batches; quickMode finishes in 1 Gemini call for Free Tier reliability
      if (!body.quickMode) {
        try {
          await sleepMs(2500);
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
              runWithTimeout(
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
                          description:
                            'Verification confidence score on a 0 to 100 scale (e.g. 95 for 95%).',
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
                25000,
                'critic'
              ),
            { delaysMs: [5000] }
          );

          const criticText = criticInteraction.output_text?.trim();
          if (criticText) {
            const parsedCritic = parseStrictJsonResponse<Partial<CriticEvaluation>>(criticText);
            const criticEval: CriticEvaluation = {
              factCheckScore:
                typeof parsedCritic.factCheckScore === 'number'
                  ? parsedCritic.factCheckScore
                  : normalizedReel.factCheckScore,
              warnings: Array.isArray(parsedCritic.warnings) ? parsedCritic.warnings : [],
              corrections: Array.isArray(parsedCritic.corrections) ? parsedCritic.corrections : [],
            };
            const audited = applyCriticCorrections(normalizedReel, criticEval);
            verifiedReel = audited.reel;
            correctionsApplied = audited.correctionsApplied;
            warnings = criticEval.warnings;
          }
        } catch {
          // Non-fatal on Free Tier if Critic hits rate limit; still return normalized & sanitized reel
        }
      }

      // Generate and upload single-track full-reel MP3 to Supabase Storage right after storyboard synthesis.
      let audioMeta: {
        audioUrl?: string;
        audioDurationSec?: number;
        audioModel?: string;
        sceneTimings?: Array<{ sceneId: string; startSec: number; endSec: number }>;
      } = {};
      try {
        const audioRes = await synthesizeAndStoreFullReelAudio(
          paperMeta.doiSlug,
          verifiedReel.scenes
        );
        audioMeta = {
          audioUrl: audioRes.audioUrl,
          ...(audioRes.audioDurationSec !== undefined
            ? { audioDurationSec: audioRes.audioDurationSec }
            : {}),
          ...(audioRes.audioModel ? { audioModel: audioRes.audioModel } : {}),
          ...(audioRes.sceneTimings ? { sceneTimings: audioRes.sceneTimings } : {}),
        };
      } catch (audioErr) {
        console.warn(
          `[GenerateReel] Studio audio generation skipped for ${paperMeta.doiSlug}:`,
          audioErr instanceof Error ? audioErr.message : audioErr
        );
        warnings = [
          ...warnings,
          'Storyboard saved without studio MP3 audio yet. Tap Retry Studio Audio in the player to generate it.',
        ];
      }

      res.json({
        paper: {
          ...paperMeta,
          id: paperMeta.doiSlug,
        },
        reel: {
          ...verifiedReel,
          id: paperMeta.doiSlug,
          ...audioMeta,
        },
        factCheckScore: verifiedReel.factCheckScore,
        warnings,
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
  app.post('/api/reels/synthesize', requireFirebaseAuth, async (req, res) => {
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

  // 4. Single-track full-reel Gemini TTS + Supabase Storage caching (replaces legacy per-scene /api/tts)
  app.post('/api/reel-audio', async (req, res) => {
    try {
      const body = req.body as {
        doiSlug?: unknown;
        scenes?: unknown;
      };
      const doiSlug = typeof body.doiSlug === 'string' ? body.doiSlug.trim() : '';
      if (!doiSlug) {
        res.status(400).json({ error: 'A valid doiSlug is required.' });
        return;
      }
      if (!Array.isArray(body.scenes) || body.scenes.length === 0) {
        res.status(400).json({ error: 'At least one scene with narration is required.' });
        return;
      }

      const safeScenes = body.scenes
        .slice(0, 30)
        .map((entry, idx) => {
          const obj = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
          const id =
            typeof obj.id === 'string' && obj.id.trim()
              ? obj.id.trim().slice(0, 80)
              : `scene-${idx + 1}`;
          const narration =
            typeof obj.narration === 'string' ? obj.narration.trim().slice(0, 4000) : '';
          return { id, narration };
        })
        .filter((s) => s.narration.length > 0);

      if (safeScenes.length === 0) {
        res.status(400).json({ error: 'Scenes must include non-empty narration text.' });
        return;
      }

      const result = await synthesizeAndStoreFullReelAudio(doiSlug, safeScenes, {
        waitForUpload: false,
        includeAudioData: true,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof ReelAudioError) {
        res.status(err.status).json({
          error: err.message,
          code: err.code,
          retryable: err.retryable,
        });
        return;
      }
      const quotaKind = classifyGeminiQuotaError(err);
      if (quotaKind !== 'none') {
        const quota = buildFriendlyQuotaResponse('tts', err);
        res.status(quota.status).json({ ...quota, retryable: true });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Failed to prepare studio audio.';
      res.status(500).json({ error: msg, retryable: true });
    }
  });

  // Robots.txt allowing major search & AI search crawlers and blocking high-volume scrapers
  app.get('/robots.txt', (_req, res) => {
    res
      .setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400')
      .type('text/plain; charset=utf-8')
      .send(buildRobotsTxt(CANONICAL_BASE_URL));
  });

  // IndexNow domain ownership verification file
  const INDEXNOW_KEY = "7f3c9a1e4b820d65c3a9f12e84b7d019";
  app.get(`/${INDEXNOW_KEY}.txt`, (_req, res) => {
    res.status(200).type("text/plain; charset=utf-8").send(INDEXNOW_KEY);
  });

  // Google Search Console HTML file verification
  app.get('/google4d00fe98584a9d05.html', (_req, res) => {
    res
      .status(200)
      .type('text/html; charset=utf-8')
      .send('google-site-verification: google4d00fe98584a9d05.html');
  });

  const PUBLIC_CACHE_HEADER = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';
  const SITEMAP_CACHE_HEADER = 'public, max-age=900';
  const SSR_SIX_HOUR_CACHE_HEADER =
    'public, max-age=600, s-maxage=21600, stale-while-revalidate=86400';
  const QUOTA_CACHE_HEADER = 'public, max-age=300, s-maxage=900';
  const ERROR_CACHE_HEADER = 'public, max-age=30, s-maxage=45';
  const NOT_FOUND_CACHE_HEADER = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';

  const SSR_CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours for /feed, /explore, /api/public-reels
  const SSR_SIX_HOUR_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours for /sitemap.xml, /reel/:slug, /field/:slug
  const SSR_QUOTA_CACHE_TTL_MS = QUOTA_COOLDOWN_MS; // 15 minutes on 429 / RESOURCE_EXHAUSTED
  const SSR_ERROR_CACHE_TTL_MS = 45 * 1000; // 45 seconds for non-quota transient errors only
  const SSR_404_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
  const MAX_SSR_CACHE_ENTRIES = 300; // bounded LRU cache

  const getFailureCachePolicy = (): { ttlMs: number; header: string } => {
    const telemetry = getServerFirestoreTelemetry();
    if (telemetry.breakerActive) {
      return { ttlMs: SSR_QUOTA_CACHE_TTL_MS, header: QUOTA_CACHE_HEADER };
    }
    return { ttlMs: SSR_ERROR_CACHE_TTL_MS, header: ERROR_CACHE_HEADER };
  };

  type SeoRouteResult =
    | { redirect: string; cacheHeader?: string }
    | { status: number; seo: SeoInjectionPayload; cacheTtlMs?: number; cacheHeader?: string };

  let cachedSitemapXml: { xml: string; expiresAt: number; healthy: boolean; header: string } | null =
    null;
  let cachedPublicReelsJson: {
    reels: ReturnType<typeof buildInitialReelSummaries>;
    expiresAt: number;
    healthy: boolean;
    header: string;
  } | null = null;
  const cachedSeoPayloads = new Map<string, { payload: SeoRouteResult; expiresAt: number }>();

  const setBoundedSeoCache = (key: string, payload: SeoRouteResult, ttlMs: number) => {
    if (cachedSeoPayloads.has(key)) cachedSeoPayloads.delete(key);
    cachedSeoPayloads.set(key, { payload, expiresAt: Date.now() + ttlMs });
    while (cachedSeoPayloads.size > MAX_SSR_CACHE_ENTRIES) {
      const oldestKey = cachedSeoPayloads.keys().next().value;
      if (oldestKey === undefined) break;
      cachedSeoPayloads.delete(oldestKey);
    }
  };

  // Dynamic XML Sitemap powered by single stats/catalog document (1 read), cached for 6 hours
  app.get('/sitemap.xml', async (_req, res) => {
    try {
      if (cachedSitemapXml && Date.now() < cachedSitemapXml.expiresAt) {
        res
          .status(200)
          .setHeader('Content-Type', 'application/xml; charset=utf-8')
          .setHeader('Cache-Control', cachedSitemapXml.header)
          .send(cachedSitemapXml.xml);
        return;
      }
      const [reelEntries, biteCatalog] = await Promise.all([
        fetchSitemapEntriesViaRest(),
        fetchBitesCatalogViaRest(),
      ]);
      const biteEntries = biteCatalog.map((b) => ({
        slug: b.biteSlug || buildBiteSlug(b.reelSlug || b.reelId),
        lastmod: (b.updatedAt || (b.createdAtMs > 0 ? new Date(b.createdAtMs).toISOString() : '')).slice(0, 10),
      }));
      const healthy = biteEntries.length > 0 && (reelEntries.length > 0 || !cachedSitemapXml?.healthy);
      if (biteEntries.length === 0 && cachedSitemapXml?.healthy) {
        const failPolicy = getFailureCachePolicy();
        res
          .status(200)
          .setHeader('Content-Type', 'application/xml; charset=utf-8')
          .setHeader('Cache-Control', failPolicy.header)
          .send(cachedSitemapXml.xml);
        return;
      }
      const xml = buildSitemapXml(CANONICAL_BASE_URL, OPENALEX_26_FIELDS, reelEntries, biteEntries);
      if (healthy) {
        cachedSitemapXml = {
          xml,
          expiresAt: Date.now() + BITES_CATALOG_CACHE_TTL_MS,
          healthy: true,
          header: SITEMAP_CACHE_HEADER,
        };
        res
          .status(200)
          .setHeader('Content-Type', 'application/xml; charset=utf-8')
          .setHeader('Cache-Control', SITEMAP_CACHE_HEADER)
          .send(xml);
      } else {
        // Do not freeze an empty/incomplete sitemap without Knowledge Bites in memory
        cachedSitemapXml = null;
        res
          .status(200)
          .setHeader('Content-Type', 'application/xml; charset=utf-8')
          .setHeader('Cache-Control', 'no-store')
          .send(xml);
      }
    } catch {
      const failPolicy = getFailureCachePolicy();
      const fallbackXml =
        cachedSitemapXml?.xml ?? buildSitemapXml(CANONICAL_BASE_URL, OPENALEX_26_FIELDS, []);
      res
        .status(200)
        .setHeader('Content-Type', 'application/xml; charset=utf-8')
        .setHeader('Cache-Control', cachedSitemapXml?.healthy ? failPolicy.header : 'no-store')
        .send(fallbackXml);
    }
  });

  // Lightweight public reels JSON endpoint strictly capped at limit(25)
  app.get('/api/public-reels', async (_req, res) => {
    try {
      if (cachedPublicReelsJson && Date.now() < cachedPublicReelsJson.expiresAt) {
        res
          .status(200)
          .setHeader('Cache-Control', cachedPublicReelsJson.header)
          .json({ reels: cachedPublicReelsJson.reels });
        return;
      }
      const latestReels = await fetchLatestPublishedReelsViaRest(REST_PAGE_LIMIT);
      const reels = buildInitialReelSummaries(latestReels, REST_PAGE_LIMIT);
      const healthy = reels.length > 0;
      if (!healthy && cachedPublicReelsJson?.healthy) {
        const failPolicy = getFailureCachePolicy();
        res
          .status(200)
          .setHeader('Cache-Control', failPolicy.header)
          .json({ reels: cachedPublicReelsJson.reels });
        return;
      }
      if (healthy) {
        cachedPublicReelsJson = {
          reels,
          expiresAt: Date.now() + SSR_CACHE_TTL_MS,
          healthy: true,
          header: PUBLIC_CACHE_HEADER,
        };
      } else {
        const failPolicy = getFailureCachePolicy();
        cachedPublicReelsJson = {
          reels,
          expiresAt: Date.now() + failPolicy.ttlMs,
          healthy: false,
          header: failPolicy.header,
        };
      }
      res
        .status(200)
        .setHeader('Cache-Control', cachedPublicReelsJson.header)
        .json({ reels });
    } catch {
      const failPolicy = getFailureCachePolicy();
      res
        .status(200)
        .setHeader('Cache-Control', failPolicy.header)
        .json({ reels: cachedPublicReelsJson?.reels ?? [] });
    }
  });

  const buildSeoPagePayload = async (req: express.Request): Promise<SeoRouteResult> => {
    const baseUrl = CANONICAL_BASE_URL;
    const reqPath = (req.path || '/').replace(/\/+$/, '') || '/';

    // Keep the homepage (/) lightweight: no Firestore fetch, no window.__INITIAL_REELS__, no bottom directory dump
    if (reqPath === '/') {
      return {
        status: 200,
        cacheHeader: PUBLIC_CACHE_HEADER,
        seo: {
          title: 'ScholarReel — Vertical Research Paper Discovery',
          description:
            'Complex research papers turned into 3–5 minute animated reels with plain-English takeaways, study facts, and verified citations across 26 academic fields.',
          canonicalUrl: `${baseUrl}/`,
          ogType: 'website' as const,
          jsonLd: [
            {
              '@context': 'https://schema.org',
              '@type': 'WebApplication',
              name: 'ScholarReel',
              url: `${baseUrl}/`,
              applicationCategory: 'EducationalApplication',
              operatingSystem: 'All',
              description:
                'Animated multi-scene research paper explainers, study facts, and verified citations across 26 academic fields.',
            },
          ],
        },
      };
    }

    // Static SSR guide route (/how-it-works): 0 Firestore reads, full semantic HTML + HowTo JSON-LD
    if (reqPath === '/how-it-works') {
      return {
        status: 200,
        cacheHeader: SSR_SIX_HOUR_CACHE_HEADER,
        seo: {
          title: 'How ScholarReel Works — 60-Second Guide',
          description:
            'Learn how ScholarReel turns complex research papers into 3–5 minute animated reels and Knowledge Box bites across 26 academic fields with two-stage curiosity reveals, Curiosity Score, image sharing, Latest, All (25-reel pagination), Explore, Library, and Curiosity Radar.',
          canonicalUrl: `${baseUrl}/how-it-works`,
          ogType: 'website' as const,
          jsonLd: buildHowItWorksJsonLd(baseUrl),
          bodyHtml: buildHowItWorksSemanticHtml(baseUrl),
        },
      };
    }

    const cacheKey = reqPath.toLowerCase();
    const cached = cachedSeoPayloads.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      // Refresh LRU position on hit
      cachedSeoPayloads.delete(cacheKey);
      cachedSeoPayloads.set(cacheKey, cached);
      return cached.payload;
    }

    // Knowledge Box index (/knowledge-box): 15-min cached catalog, CollectionPage JSON-LD
    if (reqPath === '/knowledge-box') {
      const bites = await fetchBitesCatalogViaRest();
      const result: SeoRouteResult = {
        status: 200,
        cacheTtlMs: BITES_CATALOG_CACHE_TTL_MS,
        cacheHeader: 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600',
        seo: {
          title: 'Knowledge Box — Bite-Sized Research Facts & Wild Questions | ScholarReel',
          description:
            'Swipe through mind-bending research facts, wild questions, and counter-intuitive discoveries distilled directly from peer-reviewed papers.',
          canonicalUrl: `${baseUrl}/knowledge-box`,
          ogType: 'website' as const,
          jsonLd: buildKnowledgeBoxJsonLd(baseUrl, bites),
          bodyHtml: buildKnowledgeBoxSemanticHtml(baseUrl, bites),
        },
      };
      setBoundedSeoCache(cacheKey, result, BITES_CATALOG_CACHE_TTL_MS);
      return result;
    }

    // Knowledge Bite permalink (/knowledge-box/:biteSlug): Article JSON-LD + semantic HTML
    if (reqPath.startsWith('/knowledge-box/')) {
      const rawBiteSlug = reqPath.slice('/knowledge-box/'.length);
      const bite = await fetchKnowledgeBiteBySlugViaRest(rawBiteSlug);
      if (!bite) {
        const result: SeoRouteResult = {
          status: 404,
          cacheHeader: NOT_FOUND_CACHE_HEADER,
          seo: {
            title: 'Knowledge Bite Not Found — ScholarReel',
            description: 'Explore bite-sized research facts and wild questions in the ScholarReel Knowledge Box.',
            canonicalUrl: `${baseUrl}${reqPath}`,
            robots: 'noindex, follow',
            bodyHtml: `<main style="max-width:720px;margin:40px auto;padding:20px;font-family:system-ui,sans-serif;"><h1>Knowledge Bite Not Found</h1><p><a href="${baseUrl}/knowledge-box">Open Knowledge Box</a> or <a href="${baseUrl}/">return to ScholarReel</a>.</p></main>`,
          },
        };
        setBoundedSeoCache(cacheKey, result, SSR_404_CACHE_TTL_MS);
        return result;
      }

      const canonicalSlug = bite.biteSlug || buildBiteSlug(bite.reelSlug || bite.reelId);
      const canonicalUrl = `${baseUrl}/knowledge-box/${encodeURIComponent(canonicalSlug)}`;
      const result: SeoRouteResult = {
        status: 200,
        cacheTtlMs: BITES_CATALOG_CACHE_TTL_MS,
        cacheHeader: 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600',
        seo: {
          title: `${bite.seoTitle || bite.headline} | ScholarReel Knowledge Box`,
          description: bite.seoDescription || bite.body || bite.headline,
          canonicalUrl,
          ogType: 'article' as const,
          jsonLd: buildKnowledgeBiteJsonLd(bite, baseUrl, canonicalUrl),
          bodyHtml: buildKnowledgeBiteSemanticHtml(bite, baseUrl),
        },
      };
      setBoundedSeoCache(cacheKey, result, BITES_CATALOG_CACHE_TTL_MS);
      return result;
    }

    if (reqPath.startsWith('/reel/')) {
      const rawSlug = reqPath.slice('/reel/'.length);
      const match = await fetchReelBySlugViaRest(rawSlug);
      if (!match) {
        const telemetry = getServerFirestoreTelemetry();
        if (telemetry.breakerActive) {
          const result: SeoRouteResult = {
            status: 200,
            cacheTtlMs: SSR_QUOTA_CACHE_TTL_MS,
            cacheHeader: QUOTA_CACHE_HEADER,
            seo: {
              title: 'ScholarReel — Research Reel Temporarily Unavailable',
              description:
                'Live research reel loading is temporarily paused. Please check back shortly.',
              canonicalUrl: `${baseUrl}${reqPath}`,
              robots: 'noindex, follow',
              bodyHtml: `<main style="max-width:720px;margin:40px auto;padding:20px;font-family:system-ui,sans-serif;"><h1>Research Reel Temporarily Paused</h1><p>Live database reads are briefly paused. Please check back soon or <a href="${baseUrl}/how-it-works">see how ScholarReel works</a>.</p></main>`,
            },
          };
          setBoundedSeoCache(cacheKey, result, SSR_QUOTA_CACHE_TTL_MS);
          return result;
        }
        const result: SeoRouteResult = {
          status: 404,
          cacheHeader: NOT_FOUND_CACHE_HEADER,
          seo: {
            title: 'Research Reel Not Found — ScholarReel',
            description: 'Explore animated research paper explainers across 26 academic fields on ScholarReel.',
            canonicalUrl: `${baseUrl}${reqPath}`,
            robots: 'noindex, follow',
            bodyHtml: `<main style="max-width:720px;margin:40px auto;padding:20px;font-family:system-ui,sans-serif;"><h1>Research Reel Not Found</h1><p><a href="${baseUrl}/">Return to ScholarReel</a> or browse <a href="${baseUrl}/explore">all 26 research fields</a>.</p></main>`,
          },
        };
        setBoundedSeoCache(cacheKey, result, SSR_404_CACHE_TTL_MS);
        return result;
      }
      if (match.redirectToSlug) {
        const result: SeoRouteResult = {
          redirect: `/reel/${encodeURIComponent(match.redirectToSlug)}`,
          cacheHeader: SSR_SIX_HOUR_CACHE_HEADER,
        };
        setBoundedSeoCache(cacheKey, result, SSR_SIX_HOUR_CACHE_TTL_MS);
        return result;
      }
      const c = extractReelSeoContent(match.item);
      const canonicalUrl = `${baseUrl}${c.canonicalPath}`;
      const [relatedItems, matchingBite] = await Promise.all([
        fetchRelatedReelsViaRest(c.fieldSlug, match.item.reel.id, 4),
        findBiteForReelViaRest(match.item.reel.id, c.seoSlug),
      ]);
      const result: SeoRouteResult = {
        status: 200,
        cacheTtlMs: SSR_SIX_HOUR_CACHE_TTL_MS,
        cacheHeader: SSR_SIX_HOUR_CACHE_HEADER,
        seo: {
          title: c.metaTitle,
          description: c.metaDescription,
          canonicalUrl,
          ogType: 'article' as const,
          jsonLd: buildReelJsonLd(match.item, canonicalUrl),
          bodyHtml: buildReelSemanticHtml(match.item, baseUrl, relatedItems, matchingBite),
        },
      };
      setBoundedSeoCache(cacheKey, result, SSR_SIX_HOUR_CACHE_TTL_MS);
      return result;
    }

    if (reqPath.startsWith('/field/')) {
      const rawFieldSlug = reqPath.slice('/field/'.length);
      let decodedFieldSlug = rawFieldSlug;
      try {
        decodedFieldSlug = decodeURIComponent(rawFieldSlug);
      } catch {
        decodedFieldSlug = rawFieldSlug;
      }
      const normalizedFieldSlug = decodedFieldSlug.trim().toLowerCase().replace(/\/+$/, '');
      const resolvedFieldName = resolveFieldFromSlug(decodedFieldSlug);

      // Single field query (strict limit 25) + single stats/global doc read (1 read) — no extra catalog/latest scan!
      const [fieldItems, globalStats] = await Promise.all([
        fetchFieldReelsViaRest(normalizedFieldSlug, REST_PAGE_LIMIT),
        fetchGlobalStatsViaRest(),
      ]);
      const initialReels = buildInitialReelSummaries(fieldItems, REST_PAGE_LIMIT);

      const fieldName =
        resolvedFieldName ??
        (fieldItems.length > 0
          ? fieldItems[0].reel.seo?.factTable?.field ||
            fieldItems[0].reel.field ||
            fieldItems[0].paper.field ||
            decodedFieldSlug
          : null);

      if (!fieldName) {
        const result: SeoRouteResult = {
          status: 404,
          cacheHeader: NOT_FOUND_CACHE_HEADER,
          seo: {
            title: 'Research Field Not Found — ScholarReel',
            description: 'Browse all 26 OpenAlex research fields on ScholarReel.',
            canonicalUrl: `${baseUrl}${reqPath}`,
            robots: 'noindex, follow',
            bodyHtml: `<main style="max-width:720px;margin:40px auto;padding:20px;font-family:system-ui,sans-serif;"><h1>Research Field Not Found</h1><p><a href="${baseUrl}/">Return to ScholarReel</a></p></main>`,
            initialReels,
          },
        };
        setBoundedSeoCache(cacheKey, result, SSR_404_CACHE_TTL_MS);
        return result;
      }

      const canonicalFieldSlug = resolvedFieldName ? toFieldSlug(resolvedFieldName) : normalizedFieldSlug;
      const canonicalUrl = `${baseUrl}/field/${encodeURIComponent(canonicalFieldSlug)}`;
      const countForDescription =
        (globalStats?.fieldCounts?.[fieldName] ?? globalStats?.fieldCounts?.[canonicalFieldSlug]) ||
        fieldItems.length;
      const healthyField = fieldItems.length > 0;
      const failPolicy = getFailureCachePolicy();
      const fieldTtlMs = healthyField ? SSR_SIX_HOUR_CACHE_TTL_MS : failPolicy.ttlMs;
      const fieldHeader = healthyField ? SSR_SIX_HOUR_CACHE_HEADER : failPolicy.header;
      const result: SeoRouteResult = {
        status: 200,
        cacheTtlMs: fieldTtlMs,
        cacheHeader: fieldHeader,
        seo: {
          title: `${fieldName} Research Reels — ScholarReel`,
          description: `Browse ${countForDescription} animated research paper explainers in ${fieldName} with plain-English takeaways, study facts, and original citations.`,
          canonicalUrl,
          ogType: 'website' as const,
          jsonLd: buildFieldJsonLd(fieldName, fieldItems, baseUrl, canonicalUrl),
          bodyHtml: buildFieldSemanticHtml(fieldName, fieldItems, baseUrl),
          initialReels,
        },
      };
      setBoundedSeoCache(cacheKey, result, fieldTtlMs);
      return result;
    }

    const latestReels = await fetchLatestPublishedReelsViaRest(REST_PAGE_LIMIT);
    const initialReels = buildInitialReelSummaries(latestReels, REST_PAGE_LIMIT);

    const pageTitle =
      reqPath === '/explore'
        ? 'Explore 26 Research Fields — ScholarReel'
        : 'Latest Research Reels Feed — ScholarReel';
    const pageDescription =
      reqPath === '/explore'
        ? 'Browse animated research paper explainers across all 4 OpenAlex domains and 26 academic fields with verified citations.'
        : 'Watch the latest vertical animated research paper explainers with synced narration, study facts, and original sources.';

    // /explore and /feed preload up to 25 reel summaries for instant crawlable links.
    // On quota/breaker error use 15-min cooldown; on transient error use 45s.
    const healthyHub = initialReels.length > 0;
    const failPolicy = getFailureCachePolicy();
    const hubTtlMs = healthyHub ? SSR_CACHE_TTL_MS : failPolicy.ttlMs;
    const hubHeader = healthyHub ? PUBLIC_CACHE_HEADER : failPolicy.header;
    const result: SeoRouteResult = {
      status: 200,
      cacheTtlMs: hubTtlMs,
      cacheHeader: hubHeader,
      seo: {
        title: pageTitle,
        description: pageDescription,
        canonicalUrl: `${baseUrl}${reqPath}`,
        ogType: 'website' as const,
        jsonLd: [
          {
            '@context': 'https://schema.org',
            '@type': 'WebApplication',
            name: 'ScholarReel',
            url: `${baseUrl}/`,
            applicationCategory: 'EducationalApplication',
            operatingSystem: 'All',
            description:
              'Animated multi-scene research paper explainers, study facts, and verified citations across 26 academic fields.',
          },
        ],
        initialReels,
      },
    };
    setBoundedSeoCache(cacheKey, result, hubTtlMs);
    return result;
  };

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    // Server-side SEO injection & reel preloading for AI & search crawlers in dev mode
    app.get(['/', '/how-it-works', '/knowledge-box', '/knowledge-box/:biteSlug', '/explore', '/feed', '/reel/:slug', '/field/:fieldSlug'], async (req, res, next) => {
      try {
        const payload = await buildSeoPagePayload(req);
        if ('redirect' in payload) {
          res
            .setHeader('Cache-Control', payload.cacheHeader ?? SSR_SIX_HOUR_CACHE_HEADER)
            .redirect(301, payload.redirect);
          return;
        }
        const indexPath = path.resolve(__dirname, 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const cacheHeader =
          payload.cacheHeader ??
          (payload.status === 404 ? NOT_FOUND_CACHE_HEADER : PUBLIC_CACHE_HEADER);
        res
          .status(payload.status)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .setHeader('Cache-Control', cacheHeader)
          .send(injectSeoIntoHtml(transformed, payload.seo));
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexFile = path.join(distDir, 'index.html');

    app.get(['/', '/how-it-works', '/knowledge-box', '/knowledge-box/:biteSlug', '/explore', '/feed', '/reel/:slug', '/field/:fieldSlug'], async (req, res) => {
      try {
        const payload = await buildSeoPagePayload(req);
        if ('redirect' in payload) {
          res
            .setHeader('Cache-Control', payload.cacheHeader ?? SSR_SIX_HOUR_CACHE_HEADER)
            .redirect(301, payload.redirect);
          return;
        }
        if (!fs.existsSync(indexFile)) {
          res.status(404).send('Build output not found.');
          return;
        }
        const rawHtml = fs.readFileSync(indexFile, 'utf8');
        const cacheHeader =
          payload.cacheHeader ??
          (payload.status === 404 ? NOT_FOUND_CACHE_HEADER : PUBLIC_CACHE_HEADER);
        res
          .status(payload.status)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .setHeader('Cache-Control', cacheHeader)
          .send(injectSeoIntoHtml(rawHtml, payload.seo));
      } catch (err) {
        console.error('[SSR Fallback] Unexpected route error:', err instanceof Error ? err.message : err);
        if (!fs.existsSync(indexFile)) {
          res.status(503).send('Temporarily unavailable.');
          return;
        }
        const failPolicy = getFailureCachePolicy();
        const rawHtml = fs.readFileSync(indexFile, 'utf8');
        res
          .status(200)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .setHeader('Cache-Control', failPolicy.header)
          .send(rawHtml);
      }
    });

    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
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
