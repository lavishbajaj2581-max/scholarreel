import type { Reel, ReelChapter, ReelScene, SceneVisualType } from '../types/scholar.ts';
import { toDoiSlug } from './reelLogic.ts';
import { sanitizeSvgCode } from './svgSanitizer.ts';

export interface CandidatePaper {
  doi: string;
  doiSlug: string;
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
  scoreBreakdown?: {
    recency: number;
    citationVelocity: number;
    keywordMatch: number;
    oaCompleteness: number;
  };
  sourceUrl: string;
  pdfUrl: string;
  sourceProvider: 'OpenAlex' | 'arXiv';
}

export interface CriticCorrection {
  sceneId?: string;
  fabricatedClaim?: string;
  replacementText?: string;
  action?: 'strip' | 'replace';
}

export interface CriticEvaluation {
  factCheckScore: number;
  warnings: string[];
  corrections: CriticCorrection[];
}

const DOMAIN_TO_ARXIV_CATS: Record<string, string[]> = {
  // Legacy shorthands
  'AI & ML': ['cs.LG', 'cs.AI', 'cs.CL'],
  Biotech: ['q-bio.BM', 'q-bio.GN'],
  'Clean Energy & Batteries': ['cond-mat.mtrl-sci', 'physics.app-ph'],
  'Climate Science': ['physics.ao-ph', 'physics.geo-ph'],
  Physics: ['quant-ph', 'physics.optics', 'hep-th'],
  Medicine: ['q-bio.QM', 'q-bio.NC'],
  Economics: ['econ.GN', 'econ.EM', 'q-fin.EC'],
  'Materials Science': ['cond-mat.mtrl-sci', 'cond-mat.mes-hall'],
  // 4 OpenAlex Domains
  'Physical Sciences': ['cs.LG', 'quant-ph', 'cond-mat.mtrl-sci', 'physics.ao-ph', 'math.OC'],
  'Life Sciences': ['q-bio.BM', 'q-bio.GN', 'q-bio.NC'],
  'Social Sciences': ['econ.GN', 'econ.EM', 'cs.CY', 'q-fin.EC'],
  'Health Sciences': ['q-bio.QM', 'q-bio.NC', 'cs.AI'],
  // Official 26 OpenAlex Fields
  'Computer Science': ['cs.LG', 'cs.AI', 'cs.CL'],
  Mathematics: ['math.OC', 'math.ST', 'math.CO'],
  'Physics and Astronomy': ['quant-ph', 'physics.optics', 'astro-ph.GA'],
  Chemistry: ['physics.chem-ph', 'cond-mat.mtrl-sci'],
  'Chemical Engineering': ['physics.chem-ph', 'cond-mat.mtrl-sci'],
  Energy: ['cond-mat.mtrl-sci', 'physics.app-ph'],
  Engineering: ['eess.SY', 'cs.RO', 'physics.app-ph'],
  'Earth and Planetary Sciences': ['physics.geo-ph', 'astro-ph.EP'],
  'Environmental Science': ['physics.ao-ph', 'physics.geo-ph'],
  'Agricultural and Biological Sciences': ['q-bio.PE', 'q-bio.OT'],
  'Biochemistry, Genetics and Molecular Biology': ['q-bio.BM', 'q-bio.GN'],
  'Immunology and Microbiology': ['q-bio.CB', 'q-bio.PE'],
  Neuroscience: ['q-bio.NC'],
  'Pharmacology, Toxicology and Pharmaceutics': ['q-bio.QM', 'q-bio.BM'],
  'Economics, Econometrics and Finance': ['econ.GN', 'econ.EM', 'q-fin.EC'],
  'Business, Management and Accounting': ['econ.GN', 'cs.CY'],
  'Decision Sciences': ['math.OC', 'stat.ML', 'econ.TH'],
  Psychology: ['q-bio.NC', 'cs.CY'],
  'Arts and Humanities': ['cs.CL', 'cs.CY'],
  Dentistry: ['q-bio.QM'],
  'Health Professions': ['q-bio.QM'],
  Nursing: ['q-bio.QM'],
  Veterinary: ['q-bio.PE'],
};

const ALLOWED_ACADEMIC_HOSTS = new Set([
  'arxiv.org',
  'export.arxiv.org',
  'openalex.org',
  'api.openalex.org',
  'pmc.ncbi.nlm.nih.gov',
  'europepmc.org',
  'www.biorxiv.org',
  'biorxiv.org',
  'www.medrxiv.org',
  'medrxiv.org',
]);

export function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildArxivSearchQuery(
  targetDomains: string[],
  customKeywords: string[]
): string {
  const cats = new Set<string>();
  for (const domain of targetDomains) {
    const mapped = DOMAIN_TO_ARXIV_CATS[domain];
    if (mapped) {
      mapped.forEach((c) => cats.add(`cat:${c}`));
    }
  }
  const catClause = cats.size > 0 ? `(${Array.from(cats).slice(0, 8).join(' OR ')})` : '';

  const kwTerms = customKeywords
    .map((k) => k.replace(/[^a-zA-Z0-9\s-]/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 5)
    .map((k) => `all:"${k}"`);

  const domainFallback =
    cats.size === 0 && targetDomains.length > 0
      ? targetDomains
          .map((d) => d.replace(/[^a-zA-Z0-9\s]/g, ' ').trim())
          .filter(Boolean)
          .slice(0, 3)
          .map((d) => `all:${d.split(/\s+/)[0]}`)
      : [];

  const topicParts = [...kwTerms, ...domainFallback];
  if (catClause && topicParts.length > 0) {
    return `${catClause} AND (${topicParts.join(' OR ')})`;
  }
  if (catClause) return catClause;
  if (topicParts.length > 0) return topicParts.join(' OR ');
  return 'cat:cs.LG OR cat:quant-ph OR cat:cond-mat.mtrl-sci';
}

export function inferDomainFromCategories(
  categories: string[],
  targetDomains: string[]
): string {
  const joined = categories.join(' ').toLowerCase();
  if (/cs\.lg|cs\.ai|cs\.cl|stat\.ml/.test(joined)) {
    return targetDomains.includes('Computer Science') ? 'Computer Science' : 'AI & ML';
  }
  if (/q-bio\.nc/.test(joined) && targetDomains.includes('Neuroscience')) {
    return 'Neuroscience';
  }
  if (/q-bio\.bm|q-bio\.gn/.test(joined)) {
    return targetDomains.includes('Biochemistry, Genetics and Molecular Biology')
      ? 'Biochemistry, Genetics and Molecular Biology'
      : 'Biotech';
  }
  if (/q-bio\.qm|q-bio\.nc/.test(joined)) return 'Medicine';
  if (/physics\.ao-ph|physics\.geo-ph/.test(joined)) {
    return targetDomains.includes('Environmental Science')
      ? 'Environmental Science'
      : 'Climate Science';
  }
  if (/econ\.|q-fin\./.test(joined)) {
    return targetDomains.includes('Economics, Econometrics and Finance')
      ? 'Economics, Econometrics and Finance'
      : 'Economics';
  }
  if (/cond-mat\.mtrl/.test(joined)) {
    if (targetDomains.includes('Energy')) return 'Energy';
    return targetDomains.includes('Clean Energy & Batteries')
      ? 'Clean Energy & Batteries'
      : 'Materials Science';
  }
  if (/quant-ph|physics\.|hep-/.test(joined)) {
    return targetDomains.includes('Physics and Astronomy') ? 'Physics and Astronomy' : 'Physics';
  }
  return targetDomains[0] || 'AI & ML';
}

export function parseArxivAtomXml(
  xml: string,
  targetDomains: string[] = ['AI & ML']
): CandidatePaper[] {
  const entries = xml.split('<entry>').slice(1);
  const parsed: CandidatePaper[] = [];

  for (const entry of entries) {
    const extractTag = (tag: string): string => {
      const m = entry.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
      return m ? decodeXmlEntities(m[1]) : '';
    };

    const idUrl = extractTag('id');
    const title = extractTag('title');
    if (!title) continue;

    const abstract = extractTag('summary') || 'Open-access arXiv preprint.';
    const arxivId =
      idUrl.split('/abs/')[1]?.replace(/v\d+$/, '') ??
      `2601.${Math.floor(10000 + Math.random() * 89999)}`;
    const explicitDoi = extractTag('arxiv:doi');
    const doi = explicitDoi || `10.48550/arXiv.${arxivId}`;
    const publishedRaw = extractTag('published');
    const publishedAt = /^\d{4}-\d{2}-\d{2}/.test(publishedRaw)
      ? publishedRaw.slice(0, 10)
      : new Date().toISOString().slice(0, 10);
    const year = Number(publishedAt.slice(0, 4)) || new Date().getUTCFullYear();

    const authors = Array.from(
      entry.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/gi)
    )
      .map((m) => decodeXmlEntities(m[1]))
      .filter(Boolean)
      .slice(0, 10);

    const categories = Array.from(
      entry.matchAll(/<category[^>]*term=["']([^"']+)["'][^>]*\/?>/gi)
    ).map((m) => m[1]);

    const pdfLinkMatch = entry.match(
      /<link[^>]*title=["']pdf["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i
    );
    const pdfUrl = pdfLinkMatch?.[1] || `https://arxiv.org/pdf/${arxivId}`;
    const domain = inferDomainFromCategories(categories, targetDomains);

    parsed.push({
      doi,
      doiSlug: toDoiSlug(doi),
      title: title.slice(0, 400),
      abstract: abstract.slice(0, 2400),
      authors: authors.length > 0 ? authors : ['arXiv Contributors'],
      year,
      publishedAt,
      venue: 'arXiv Preprint',
      isPreprint: true,
      openAccessLicense: 'arXiv-OA',
      domain,
      field: categories[0] || domain,
      topics: categories.slice(0, 5),
      citations: 0,
      trendScore: 0,
      sourceUrl: idUrl || `https://arxiv.org/abs/${arxivId}`,
      pdfUrl,
      sourceProvider: 'arXiv',
    });
  }

  return parsed;
}

/**
 * Deterministic trendScore (0-100):
 * 35% Recency + 30% Citation Velocity + 25% Keyword/Interest Match + 10% Open-Access Completeness
 */
export function computePaperTrendScore(
  paper: Pick<
    CandidatePaper,
    'publishedAt' | 'year' | 'citations' | 'title' | 'abstract' | 'domain' | 'topics' | 'pdfUrl' | 'sourceUrl' | 'authors' | 'openAccessLicense'
  >,
  opts: {
    targetDomains: string[];
    customKeywords: string[];
    nowMs?: number;
  }
): {
  trendScore: number;
  breakdown: {
    recency: number;
    citationVelocity: number;
    keywordMatch: number;
    oaCompleteness: number;
  };
} {
  const nowMs = opts.nowMs ?? Date.now();
  const parsedMs = Date.parse(paper.publishedAt || `${paper.year}-01-01`);
  const ageDays = Number.isFinite(parsedMs)
    ? Math.max(0, (nowMs - parsedMs) / (1000 * 60 * 60 * 24))
    : 365;

  // 1. Recency (0..35)
  let recency = 6;
  if (ageDays <= 30) {
    recency = 35 - (ageDays / 30) * 5; // 30..35
  } else if (ageDays <= 180) {
    recency = 30 - ((ageDays - 30) / 150) * 10; // 20..30
  } else if (ageDays <= 365) {
    recency = 20 - ((ageDays - 180) / 185) * 6; // 14..20
  } else {
    const yearsOld = ageDays / 365;
    recency = Math.max(5, 14 - Math.min(9, yearsOld * 1.5));
  }

  // 2. Citation Velocity (0..30)
  const yearsActive = Math.max(0.25, ageDays / 365);
  const citationsPerYear = Math.max(0, paper.citations) / yearsActive;
  const citationVelocity = Math.min(
    30,
    (Math.log10(citationsPerYear + 1) / Math.log10(501)) * 30
  );

  // 3. Keyword / Interest Match (0..25)
  const haystack = [
    paper.domain,
    paper.title,
    paper.abstract,
    ...(paper.topics || []),
  ]
    .join(' ')
    .toLowerCase();

  const terms = [
    ...opts.customKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean),
    ...opts.targetDomains
      .map((d) => d.replace('&', ' ').trim().toLowerCase())
      .filter(Boolean),
  ];

  let keywordMatch = 0;
  if (terms.length === 0) {
    keywordMatch = 15;
  } else {
    let matchedWeight = 0;
    let totalWeight = 0;
    for (const term of terms) {
      const isDomainMatch = opts.targetDomains.some(
        (d) => d.toLowerCase() === paper.domain.toLowerCase()
      );
      totalWeight += 1;
      const tokens = term.split(/\s+/).filter((t) => t.length >= 2);
      if (haystack.includes(term) || isDomainMatch) {
        matchedWeight += 1;
      } else if (tokens.length > 0 && tokens.some((tok) => haystack.includes(tok))) {
        matchedWeight += 0.6;
      }
    }
    keywordMatch = totalWeight > 0 ? Math.min(25, (matchedWeight / totalWeight) * 25) : 15;
  }

  // 4. Open-Access Completeness (0..10)
  let oaCompleteness = 0;
  if ((paper.abstract || '').trim().length >= 120) oaCompleteness += 4;
  else if ((paper.abstract || '').trim().length >= 30) oaCompleteness += 2;
  if (paper.pdfUrl && /^https?:\/\//i.test(paper.pdfUrl)) oaCompleteness += 3;
  if (paper.sourceUrl && /^https?:\/\//i.test(paper.sourceUrl)) oaCompleteness += 2;
  if (paper.authors.length > 0 && paper.openAccessLicense) oaCompleteness += 1;

  const total = Math.round(
    Math.min(100, Math.max(0, recency + citationVelocity + keywordMatch + oaCompleteness)) * 10
  ) / 10;

  return {
    trendScore: total,
    breakdown: {
      recency: Math.round(recency * 10) / 10,
      citationVelocity: Math.round(citationVelocity * 10) / 10,
      keywordMatch: Math.round(keywordMatch * 10) / 10,
      oaCompleteness: Math.round(oaCompleteness * 10) / 10,
    },
  };
}

/**
 * Validates external URLs for safe server-side academic text fetching (blocks SSRF).
 */
export function isSafeAcademicFetchUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === '::1'
    ) {
      return false;
    }
    return ALLOWED_ACADEMIC_HOSTS.has(host);
  } catch {
    return false;
  }
}

export function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: number }).status;
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /\b429\b|RESOURCE_EXHAUSTED|rate[- ]?limit/i.test(msg);
}

/**
 * Retries a Gemini request on HTTP 429 using exponential backoff (default: 15s, 30s).
 */
export async function withRateLimitRetry<T>(
  operation: () => Promise<T>,
  opts: {
    delaysMs?: number[];
    sleepFn?: (ms: number) => Promise<void>;
  } = {}
): Promise<T> {
  const delays = opts.delaysMs ?? [15000, 30000];
  const sleep =
    opts.sleepFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err) {
      if (!isRateLimitError(err) || attempt >= delays.length) {
        throw err;
      }
      const waitMs = delays[attempt];
      attempt += 1;
      await sleep(waitMs);
    }
  }
}

const VALID_VISUAL_TYPES = new Set<SceneVisualType>([
  'kinetic_hook',
  'problem_vs_solution',
  'animated_chart',
  'animated_flowchart',
  'concept_svg',
  'equation_reveal',
  'takeaway_limits',
]);

export function normalizeGeneratedReel(
  raw: Record<string, unknown>,
  paper: {
    doi: string;
    title: string;
    authors: string[];
    year: number;
    publishedAt: string;
    venue: string;
    domain?: string;
    field?: string;
    topics?: string[];
    status?: 'draft' | 'published';
  }
): Omit<Reel, 'id'> {
  const doiSlug = toDoiSlug(paper.doi);
  const rawScenes = Array.isArray(raw.scenes) ? raw.scenes : [];

  const scenes: ReelScene[] = rawScenes
    .slice(0, 14)
    .map((entry, idx) => {
      const s = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      const rawType = String(s.visualType || 'kinetic_hook') as SceneVisualType;
      const visualType: SceneVisualType = VALID_VISUAL_TYPES.has(rawType)
        ? rawType
        : 'kinetic_hook';
      const durationSec = Math.min(60, Math.max(10, Math.round(Number(s.durationSec) || 22)));
      const visualData =
        s.visualData && typeof s.visualData === 'object'
          ? (s.visualData as ReelScene['visualData'])
          : {};

      return {
        id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `s${idx + 1}`,
        chapterLabel:
          typeof s.chapterLabel === 'string' && s.chapterLabel.trim()
            ? s.chapterLabel.trim()
            : '01. Hook',
        durationSec,
        visualType,
        headline:
          typeof s.headline === 'string' && s.headline.trim()
            ? s.headline.trim().slice(0, 140)
            : paper.title.slice(0, 90),
        subtext:
          typeof s.subtext === 'string' && s.subtext.trim()
            ? s.subtext.trim().slice(0, 260)
            : '',
        narration:
          typeof s.narration === 'string' && s.narration.trim()
            ? s.narration.trim().slice(0, 1000)
            : '',
        visualData,
        svgCode: sanitizeSvgCode(typeof s.svgCode === 'string' ? s.svgCode : ''),
      };
    });

  // Build synchronized chapters from scenes if missing or misaligned
  const totalDurationSec = scenes.reduce((acc, s) => acc + s.durationSec, 0) || 240;
  const rawChapters = Array.isArray(raw.chapters) ? raw.chapters : [];
  let chapters: ReelChapter[] = [];

  if (rawChapters.length >= 5) {
    let cursor = 0;
    chapters = rawChapters.slice(0, 8).map((c, idx) => {
      const ch = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
      const matchingScenes = scenes.filter(
        (s) => s.chapterLabel.toLowerCase() === String(ch.label || '').toLowerCase()
      );
      const span =
        matchingScenes.length > 0
          ? matchingScenes.reduce((sum, s) => sum + s.durationSec, 0)
          : Math.max(15, Math.round(totalDurationSec / rawChapters.length));
      const startSec = cursor;
      const endSec =
        idx === rawChapters.length - 1 ? totalDurationSec : Math.min(totalDurationSec, cursor + span);
      cursor = endSec;
      return {
        id: typeof ch.id === 'string' && ch.id.trim() ? ch.id.trim() : `ch-${idx + 1}`,
        label:
          typeof ch.label === 'string' && ch.label.trim()
            ? ch.label.trim()
            : `0${idx + 1}. Section`,
        startSec,
        endSec: Math.max(startSec + 1, endSec),
      };
    });
  } else {
    const groups = new Map<string, number>();
    for (const s of scenes) {
      groups.set(s.chapterLabel, (groups.get(s.chapterLabel) ?? 0) + s.durationSec);
    }
    let cursor = 0;
    let idx = 0;
    const entries = Array.from(groups.entries());
    chapters = entries.map(([label, span]) => {
      idx += 1;
      const startSec = cursor;
      const endSec = idx === entries.length ? totalDurationSec : cursor + span;
      cursor = endSec;
      return {
        id: `ch-${idx}`,
        label,
        startSec,
        endSec: Math.max(startSec + 1, endSec),
      };
    });
  }

  const rawSummaries =
    raw.summaries && typeof raw.summaries === 'object'
      ? (raw.summaries as Record<string, unknown>)
      : {};

  const rawGlossary = Array.isArray(raw.glossary) ? raw.glossary : [];
  const glossary = rawGlossary
    .slice(0, 12)
    .map((g) => {
      const obj = (g && typeof g === 'object' ? g : {}) as Record<string, unknown>;
      return {
        term: typeof obj.term === 'string' ? obj.term.trim().slice(0, 80) : 'Key Term',
        definition:
          typeof obj.definition === 'string' ? obj.definition.trim().slice(0, 320) : '',
        timestampSec: Math.min(
          totalDurationSec,
          Math.max(0, Math.round(Number(obj.timestampSec) || 0))
        ),
      };
    })
    .filter((g) => g.term && g.definition);

  const fallbackAuthor = (paper.authors[0] || 'Scholar').split(/\s+/).pop() || 'Scholar';
  const fallbackBibtex = `@article{${fallbackAuthor.toLowerCase()}${paper.year},\n  title={${paper.title}},\n  author={${paper.authors.join(' and ')}},\n  journal={${paper.venue}},\n  year={${paper.year}},\n  doi={${paper.doi}}\n}`;

  return {
    paperId: doiSlug,
    title: paper.title.slice(0, 400),
    hookLine:
      typeof raw.hookLine === 'string' && raw.hookLine.trim()
        ? raw.hookLine.trim().slice(0, 300)
        : scenes[0]?.headline || paper.title.slice(0, 180),
    totalDurationSec,
    chapters,
    scenes,
    summaries: {
      eli5:
        typeof rawSummaries.eli5 === 'string' && rawSummaries.eli5.trim()
          ? rawSummaries.eli5.trim().slice(0, 4000)
          : scenes[0]?.narration || paper.title,
      practitioner:
        typeof rawSummaries.practitioner === 'string' && rawSummaries.practitioner.trim()
          ? rawSummaries.practitioner.trim().slice(0, 4000)
          : scenes.map((s) => s.narration).join(' ').slice(0, 1200),
      scholarly:
        typeof rawSummaries.scholarly === 'string' && rawSummaries.scholarly.trim()
          ? rawSummaries.scholarly.trim().slice(0, 4000)
          : scenes.map((s) => s.narration).join(' ').slice(0, 2000),
    },
    glossary,
    bibtex:
      typeof raw.bibtex === 'string' && raw.bibtex.trim().includes('@')
        ? raw.bibtex.trim().slice(0, 4000)
        : fallbackBibtex,
    factCheckScore: (() => {
      const rawScore = Number(raw.factCheckScore);
      if (!Number.isFinite(rawScore) || rawScore < 0) return 90;
      const pct = rawScore > 0 && rawScore <= 1 ? rawScore * 100 : rawScore;
      return Math.min(100, Math.max(0, Math.round(pct)));
    })(),
    flaggedCount: 0,
    viewCount: 1,
    publishedAt: paper.publishedAt || new Date().toISOString().slice(0, 10),
    ...(paper.status ? { status: paper.status } : {}),
    ...(paper.domain ? { domain: paper.domain } : {}),
    ...(paper.field ? { field: paper.field } : {}),
    ...(paper.topics && paper.topics.length > 0 ? { topics: paper.topics.slice(0, 25) } : {}),
  };
}

/**
 * Applies Anti-Hallucination Critic corrections by stripping or replacing any flagged
 * fabricated numbers/claims from scenes and summaries.
 */
export function applyCriticCorrections(
  reel: Omit<Reel, 'id'>,
  evaluation: CriticEvaluation
): {
  reel: Omit<Reel, 'id'>;
  correctionsApplied: number;
} {
  let correctionsApplied = 0;
  const corrections = Array.isArray(evaluation.corrections) ? evaluation.corrections : [];

  const scrubText = (input: string, fabricated: string, replacement: string): string => {
    if (!input || !fabricated) return input;
    if (!input.includes(fabricated)) return input;
    correctionsApplied += 1;
    if (replacement) {
      return input.split(fabricated).join(replacement);
    }
    return input
      .split(fabricated)
      .join('[unverified metric removed]')
      .replace(/\s{2,}/g, ' ')
      .trim();
  };

  const nextScenes = reel.scenes.map((scene) => {
    let updated = { ...scene, visualData: { ...scene.visualData } };
    for (const corr of corrections) {
      if (corr.sceneId && corr.sceneId !== scene.id) continue;
      const fab = (corr.fabricatedClaim || '').trim();
      if (!fab) continue;
      const rep = corr.action === 'replace' && corr.replacementText ? corr.replacementText.trim() : '';

      updated.headline = scrubText(updated.headline, fab, rep);
      updated.subtext = scrubText(updated.subtext, fab, rep);
      updated.narration = scrubText(updated.narration, fab, rep);
      if (updated.visualData.metricValue) {
        updated.visualData.metricValue = scrubText(updated.visualData.metricValue, fab, rep);
      }
      if (updated.visualData.highlightNote) {
        updated.visualData.highlightNote = scrubText(updated.visualData.highlightNote, fab, rep);
      }
    }
    return updated;
  });

  let nextHookLine = reel.hookLine;
  const nextSummaries = { ...reel.summaries };
  for (const corr of corrections) {
    const fab = (corr.fabricatedClaim || '').trim();
    if (!fab) continue;
    const rep = corr.action === 'replace' && corr.replacementText ? corr.replacementText.trim() : '';
    nextHookLine = scrubText(nextHookLine, fab, rep);
    nextSummaries.eli5 = scrubText(nextSummaries.eli5, fab, rep);
    nextSummaries.practitioner = scrubText(nextSummaries.practitioner, fab, rep);
    nextSummaries.scholarly = scrubText(nextSummaries.scholarly, fab, rep);
  }

  const rawEvalScore = Number(evaluation.factCheckScore);
  const scaledEvalScore =
    Number.isFinite(rawEvalScore) && rawEvalScore > 0 && rawEvalScore <= 1
      ? rawEvalScore * 100
      : Number.isFinite(rawEvalScore)
        ? rawEvalScore
        : reel.factCheckScore;

  return {
    reel: {
      ...reel,
      hookLine: nextHookLine,
      scenes: nextScenes,
      summaries: nextSummaries,
      factCheckScore: Math.min(100, Math.max(0, Math.round(scaledEvalScore))),
    },
    correctionsApplied,
  };
}

/**
 * Checks whether Smart Auto-Freshness crawl is due based on lastCrawlAt and autoRefreshHours.
 */
export function isAutoFreshnessDue(
  lastCrawlAt: string | null | undefined,
  autoRefreshHours: number,
  nowMs = Date.now()
): { due: boolean; hoursSinceLastCrawl: number | null } {
  const safeHours = Math.max(1, Number(autoRefreshHours) || 6);
  if (!lastCrawlAt || !lastCrawlAt.trim()) {
    return { due: true, hoursSinceLastCrawl: null };
  }
  const parsedMs = Date.parse(lastCrawlAt);
  if (!Number.isFinite(parsedMs)) {
    return { due: true, hoursSinceLastCrawl: null };
  }
  const diffMs = Math.max(0, nowMs - parsedMs);
  const hoursSinceLastCrawl = Number((diffMs / 3_600_000).toFixed(1));
  return {
    due: diffMs >= safeHours * 3_600_000,
    hoursSinceLastCrawl,
  };
}

/**
 * Reconstructs plain-text abstract from an OpenAlex abstract_inverted_index object.
 */
export function reconstructOpenAlexAbstract(
  invertedIndex: Record<string, number[]> | null | undefined,
  maxLength = 2400
): string {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const words: string[] = [];
  for (const [token, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos === 'number' && Number.isInteger(pos) && pos >= 0 && pos < 10_000) {
        words[pos] = token;
      }
    }
  }
  return words.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/**
 * Builds the OpenAlex query URL for topic-driven open-access paper discovery with abstracts.
 */
export function buildOpenAlexTopicSearchUrl(params: {
  topic: string;
  perPage?: number;
  page?: number;
  sort?: 'cited_by_count:desc' | 'relevance_score:desc' | 'publication_date:desc';
  mailto?: string;
}): string {
  const cleanTopic = params.topic.trim() || 'machine learning';
  const perPage = Math.min(25, Math.max(1, Math.round(params.perPage ?? 10)));
  const page = Math.max(1, Math.round(params.page ?? 1));
  const sort = params.sort ?? 'cited_by_count:desc';
  const filter = `type:article|preprint,is_oa:true,has_abstract:true,default.search:${cleanTopic}`;
  const mailtoPart = params.mailto ? `&mailto=${encodeURIComponent(params.mailto)}` : '';
  return (
    `https://api.openalex.org/works?filter=${encodeURIComponent(filter)}` +
    `&sort=${encodeURIComponent(sort)}` +
    `&per_page=${perPage}` +
    (page > 1 ? `&page=${page}` : '') +
    mailtoPart
  );
}

/**
 * Parses strict JSON output even if a model wraps it in markdown fences.
 */
export function parseStrictJsonResponse<T = Record<string, unknown>>(rawText: string): T {
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(unfenced) as T;
}

