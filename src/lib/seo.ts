import {
  OPENALEX_26_FIELDS,
  OPENALEX_DOMAINS,
  OPENALEX_TAXONOMY,
  resolveOpenAlexDomain,
} from '../data/openalexTaxonomy.ts';
import type {
  FeedItem,
  InitialReelSummary,
  KnowledgeBite,
  Paper,
  Reel,
  ReelSeoFaq,
  ReelSeoSection,
} from '../types/scholar.ts';

export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safely serializes JSON-LD so embedded script tags cannot break out via </script> or U+2028/U+2029.
 */
export function safeJsonLdStringify(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Keeps only http(s) URLs safe for href / schema.org links.
 */
export function sanitizePublicUrl(rawUrl: string | undefined | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

/**
 * Converts arbitrary text into a clean lowercase kebab-case URL slug, trimmed at word boundaries.
 */
export function toReadableSlug(text: string, maxLen = 72): string {
  const full = String(text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!full) return 'research-paper';
  if (full.length <= maxLen) return full;
  const sliced = full.slice(0, maxLen);
  const lastHyphen = sliced.lastIndexOf('-');
  const trimmed = lastHyphen >= Math.floor(maxLen * 0.5) ? sliced.slice(0, lastHyphen) : sliced;
  return trimmed.replace(/-+$/g, '') || 'research-paper';
}

/**
 * Deterministic slug for an OpenAlex research field (e.g., "Computer Science" -> "computer-science").
 */
export function toFieldSlug(field: string): string {
  return toReadableSlug(field, 80);
}

const FIELD_SLUG_MAP: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const field of OPENALEX_26_FIELDS) {
    map.set(toFieldSlug(field), field);
  }
  for (const domain of OPENALEX_DOMAINS) {
    map.set(toFieldSlug(domain), domain);
  }
  map.set('ai-ml', 'Computer Science');
  map.set('ai-and-ml', 'Computer Science');
  map.set('machine-learning', 'Computer Science');
  map.set('physics', 'Physics and Astronomy');
  map.set('biotech', 'Biochemistry, Genetics and Molecular Biology');
  map.set('economics', 'Economics, Econometrics and Finance');
  map.set('climate-science', 'Environmental Science');
  map.set('clean-energy-and-batteries', 'Energy');
  return map;
})();

export function resolveFieldFromSlug(fieldSlug: string): string | null {
  const normalized = toFieldSlug(decodeURIComponent(fieldSlug || ''));
  return FIELD_SLUG_MAP.get(normalized) ?? null;
}

export const CANONICAL_ORIGIN = 'https://scholarreel.ai.studio';

/**
 * Returns true only for unmodified primary (left) mouse clicks so Ctrl/Cmd/Shift/middle-clicks
 * preserve native browser open-in-new-tab behavior.
 */
export function isPlainLeftClick(e: {
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  button: number;
}): boolean {
  return !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0;
}

/**
 * Returns the canonical public URL slug for a reel, preferring Firestore's explicit `reel.slug`.
 */
export function getReelSeoSlug(
  paper: Pick<Paper, 'id' | 'title'>,
  reel?: Pick<Reel, 'slug'>
): string {
  const explicit = reel?.slug?.trim();
  if (explicit) return explicit;
  const base = toReadableSlug(paper.title, 68);
  if (!base || base === 'research-paper') {
    return toReadableSlug(paper.id, 80);
  }
  return base.endsWith('-explained') ? base : `${base}-explained`;
}

/**
 * Builds the canonical shareable URL for any reel on https://scholarreel.ai.studio.
 */
export function buildCanonicalReelUrl(
  paper: Pick<Paper, 'id' | 'title'>,
  reel?: Pick<Reel, 'slug'>
): string {
  return `${CANONICAL_ORIGIN}/reel/${encodeURIComponent(getReelSeoSlug(paper, reel))}`;
}

/**
 * Matches an incoming /reel/:slug param against `reel.slug` first, then title slug, then doc ID.
 */
export function matchesReelSlug(
  item: { paper: Pick<Paper, 'id' | 'title'>; reel?: Pick<Reel, 'id' | 'title' | 'slug'> },
  rawSlug: string
): boolean {
  let decoded = rawSlug;
  try {
    decoded = decodeURIComponent(rawSlug);
  } catch {
    decoded = rawSlug;
  }
  const target = decoded.trim().toLowerCase().replace(/\/+$/, '');
  if (!target) return false;

  const explicitSlug = (item.reel?.slug || '').trim().toLowerCase();
  const paperId = (item.paper.id || '').toLowerCase();
  const reelId = (item.reel?.id || '').toLowerCase();
  const seoSlug = getReelSeoSlug(item.paper, item.reel).toLowerCase();
  const bareSlug = toReadableSlug(item.paper.title, 68).toLowerCase();

  return (
    (explicitSlug && target === explicitSlug) ||
    target === seoSlug ||
    target === paperId ||
    target === reelId ||
    target === bareSlug ||
    `${target}-explained` === seoSlug
  );
}

/**
 * Looks up a reel strictly by Firestore `slug` first; if not found, checks doc ID (`reel.id` / `paper.id`)
 * and signals whether the server should issue a 301 redirect to `/reel/{doc.slug}`.
 */
export function resolveReelRouteMatch(
  catalog: FeedItem[],
  rawSlug: string
): { item: FeedItem; redirectToSlug: string | null } | null {
  let decoded = rawSlug;
  try {
    decoded = decodeURIComponent(rawSlug);
  } catch {
    decoded = rawSlug;
  }
  const target = decoded.trim().toLowerCase().replace(/\/+$/, '');
  if (!target) return null;

  // 1. Exact match against explicit Firestore `slug` field first
  const byExplicitSlug = catalog.find(
    (entry) => (entry.reel.slug || '').trim().toLowerCase() === target
  );
  if (byExplicitSlug) {
    return { item: byExplicitSlug, redirectToSlug: null };
  }

  // 2. Match against derived SEO slug when no explicit slug exists
  const bySeoSlug = catalog.find(
    (entry) => getReelSeoSlug(entry.paper, entry.reel).toLowerCase() === target
  );
  if (bySeoSlug) {
    return { item: bySeoSlug, redirectToSlug: null };
  }

  // 3. Fallback: lookup by document ID (older doiSlug links) -> 301 redirect to /reel/{doc.slug} if slug exists
  const byId = catalog.find(
    (entry) =>
      entry.reel.id.toLowerCase() === target ||
      entry.paper.id.toLowerCase() === target
  );
  if (byId) {
    const explicitSlug = byId.reel.slug?.trim();
    if (explicitSlug && explicitSlug.toLowerCase() !== target) {
      return { item: byId, redirectToSlug: explicitSlug };
    }
    return { item: byId, redirectToSlug: null };
  }

  // 4. Bare title fallback (without -explained suffix)
  const byBareTitle = catalog.find((entry) => {
    const bare = toReadableSlug(entry.paper.title, 68).toLowerCase();
    return bare === target || `${target}-explained` === getReelSeoSlug(entry.paper, entry.reel).toLowerCase();
  });
  if (byBareTitle) {
    const explicitSlug = byBareTitle.reel.slug?.trim();
    if (explicitSlug && explicitSlug.toLowerCase() !== target) {
      return { item: byBareTitle, redirectToSlug: explicitSlug };
    }
    return { item: byBareTitle, redirectToSlug: null };
  }

  return null;
}

export function trimWords(text: string, maxWords = 50): string {
  const clean = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  const words = clean.split(' ');
  if (words.length <= maxWords) return clean;
  return `${words.slice(0, maxWords).join(' ').replace(/[,;:.]+$/, '')}.`;
}

export interface ReelSeoContent {
  title: string;
  metaTitle: string;
  metaDescription: string;
  seoSlug: string;
  canonicalPath: string;
  fieldName: string;
  fieldSlug: string;
  domainName: string;
  authorsText: string;
  institution: string;
  year: string;
  venue: string;
  publishedDateIso: string;
  updatedDateIso: string;
  publishedDateDisplay: string;
  doi: string;
  sourceUrl: string;
  keyTakeaway: string;
  methodology: string;
  keyResult: string;
  seoSections: ReelSeoSection[];
  faqs: ReelSeoFaq[];
}

function normalizeIsoDate(raw: string | undefined, fallbackYear: number): string {
  const clean = String(raw ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) return clean.slice(0, 10);
  const parsed = Date.parse(clean);
  if (Number.isFinite(parsed) && parsed > 0) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  const safeYear = fallbackYear >= 1900 && fallbackYear <= 2100 ? fallbackYear : 2026;
  return `${safeYear}-01-01`;
}

function formatReadableDate(isoDate: string): string {
  const parsed = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return isoDate;
  return new Date(parsed).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function pickSceneByKeywords(reel: Reel, regex: RegExp) {
  return reel.scenes.find(
    (s) => regex.test(s.chapterLabel || '') || regex.test(s.headline || '')
  );
}

/**
 * Extracts SEO metadata, fact table, article sections, and FAQs preferring exact Firestore
 * `reels` fields (`seo.*`, `slug`, `fieldSlug`, `publishedAtIso`, `updatedAtIso`, `sourceUrl`).
 */
export function extractReelSeoContent(item: FeedItem): ReelSeoContent {
  const { paper, reel } = item;
  const seo = reel.seo;
  const ft = seo?.factTable;

  const title = (reel.title || paper.title || 'Research Paper').trim();
  const metaTitle = (seo?.metaTitle || '').trim() || `${title} Explained — ScholarReel`;
  const metaDescription =
    (seo?.metaDescription || '').trim() ||
    trimWords(reel.hookLine || seo?.keyTakeaway || reel.summaries?.eli5 || title, 28).slice(0, 160);

  const fieldName =
    (ft?.field || '').trim() || paper.field || reel.field || paper.domain || 'Computer Science';
  const domainName = paper.domain || resolveOpenAlexDomain(fieldName);
  const fieldSlug = (reel.fieldSlug || '').trim() || toFieldSlug(fieldName);
  const seoSlug = getReelSeoSlug(paper, reel);

  const defaultAuthors =
    Array.isArray(paper.authors) && paper.authors.length > 0
      ? paper.authors.slice(0, 8).join(', ') + (paper.authors.length > 8 ? ' et al.' : '')
      : 'Open-Access Researchers';
  const authorsText = (ft?.authors || '').trim() || defaultAuthors;
  const institution = (ft?.institution || '').trim() || 'Open-Access Research Team';
  const numericYear = paper.year || new Date().getUTCFullYear();
  const year = String(ft?.year ?? numericYear).trim() || String(numericYear);
  const venue = (ft?.venue || '').trim() || paper.venue || 'Open-Access Repository';

  const publishedDateIso = normalizeIsoDate(
    reel.publishedAtIso || reel.publishedAt || paper.publishedAt,
    numericYear
  );
  const updatedDateIso = normalizeIsoDate(
    reel.updatedAtIso || reel.publishedAtIso || reel.publishedAt || paper.publishedAt,
    numericYear
  );
  const publishedDateDisplay = formatReadableDate(publishedDateIso);

  const methodScene =
    pickSceneByKeywords(reel, /method|how|architect|approach|framework|model|design/i) ??
    reel.scenes[Math.min(1, Math.max(0, reel.scenes.length - 1))];
  const resultScene =
    pickSceneByKeywords(reel, /result|metric|finding|benchmark|outcome|data|gain|impact/i) ??
    reel.scenes.find(
      (s) =>
        Boolean(s.visualData?.metricValue) ||
        Boolean(s.visualData?.points && s.visualData.points.length > 0)
    ) ??
    reel.scenes[Math.min(2, Math.max(0, reel.scenes.length - 1))];
  const takeawayScene =
    pickSceneByKeywords(reel, /why|matter|impact|future|limit|takeaway|conclusion/i) ??
    reel.scenes[Math.max(0, reel.scenes.length - 1)];

  const keyTakeaway =
    (seo?.keyTakeaway || '').trim() ||
    trimWords(reel.summaries?.eli5 || reel.hookLine || reel.summaries?.practitioner || title, 50);

  const methodology =
    (ft?.methodology || '').trim() ||
    trimWords(
      (methodScene
        ? `${methodScene.headline}: ${methodScene.subtext || methodScene.narration}`
        : '') ||
        reel.summaries?.practitioner ||
        'Structured empirical and analytical study reported in the original paper.',
      30
    );

  let derivedKeyResult = '';
  if (resultScene?.visualData?.metricValue) {
    derivedKeyResult = [
      resultScene.visualData.metricLabel
        ? `${resultScene.visualData.metricLabel}: ${resultScene.visualData.metricValue}`
        : resultScene.visualData.metricValue,
      resultScene.visualData.metricDelta ? `(${resultScene.visualData.metricDelta})` : '',
    ]
      .filter(Boolean)
      .join(' ');
  } else if (resultScene?.visualData?.points && resultScene.visualData.points.length > 0) {
    const unitFallback = resultScene.visualData.unit ?? '';
    derivedKeyResult = resultScene.visualData.points
      .slice(0, 2)
      .map((pt) => {
        const unit = pt.unit ?? unitFallback;
        return `${pt.name}: ${pt.primary}${unit ? ` ${unit}` : ''}`;
      })
      .join(' · ');
  } else if (resultScene) {
    derivedKeyResult = resultScene.headline || resultScene.subtext;
  }
  const keyResult =
    (ft?.keyResult || '').trim() ||
    trimWords(derivedKeyResult || `Reported in ${venue} (${year})`, 28);

  const fallbackFindings =
    (reel.summaries?.practitioner || '').trim() ||
    (resultScene?.narration || '').trim() ||
    keyTakeaway;
  const fallbackHow =
    (methodScene?.narration || '').trim() ||
    (reel.summaries?.scholarly || '').trim() ||
    methodology;
  const fallbackWhy =
    (reel.summaries?.eli5 || '').trim() ||
    (takeawayScene?.narration || '').trim() ||
    `This work advances ${fieldName} with open-access methods and verifiable citations.`;

  const seoSections: ReelSeoSection[] =
    seo?.seoSections && seo.seoSections.length > 0
      ? seo.seoSections
      : [
          { heading: 'What did this study find?', body: fallbackFindings },
          { heading: 'How the research worked', body: fallbackHow },
          { heading: 'Why it matters', body: fallbackWhy },
        ];

  const faqs: ReelSeoFaq[] =
    seo?.faqs && seo.faqs.length > 0
      ? seo.faqs
      : [
          { question: `What did "${title}" find?`, answer: fallbackFindings },
          { question: `How did the research in "${title}" work?`, answer: fallbackHow },
          { question: `Why does "${title}" matter?`, answer: fallbackWhy },
        ];

  const sourceUrl =
    sanitizePublicUrl(reel.sourceUrl) ||
    sanitizePublicUrl(paper.sourceUrl) ||
    sanitizePublicUrl(paper.pdfUrl);

  return {
    title,
    metaTitle,
    metaDescription,
    seoSlug,
    canonicalPath: `/reel/${encodeURIComponent(seoSlug)}`,
    fieldName,
    fieldSlug,
    domainName,
    authorsText,
    institution,
    year,
    venue,
    publishedDateIso,
    updatedDateIso,
    publishedDateDisplay,
    doi: paper.doi || paper.id,
    sourceUrl,
    keyTakeaway,
    methodology,
    keyResult,
    seoSections,
    faqs,
  };
}

export function buildReelJsonLd(item: FeedItem, canonicalUrl: string): unknown[] {
  const c = extractReelSeoContent(item);
  const { paper } = item;

  const scholarlyArticle = {
    '@context': 'https://schema.org',
    '@type': 'ScholarlyArticle',
    headline: c.title,
    name: c.title,
    description: c.metaDescription,
    author: (paper.authors || []).slice(0, 12).map((name) => ({
      '@type': 'Person',
      name,
    })),
    datePublished: c.publishedDateIso,
    dateModified: c.updatedDateIso,
    about: [c.fieldName, c.domainName],
    publisher: {
      '@type': 'Organization',
      name: c.venue,
    },
    ...(c.doi ? { identifier: `https://doi.org/${c.doi.replace(/^https?:\/\/doi\.org\//i, '')}` } : {}),
    ...(c.sourceUrl ? { sameAs: c.sourceUrl, isBasedOn: c.sourceUrl } : {}),
    url: canonicalUrl,
    mainEntityOfPage: canonicalUrl,
  };

  const faqPage = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: c.faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };

  return [scholarlyArticle, faqPage];
}

export function buildFieldJsonLd(
  fieldName: string,
  items: FeedItem[],
  baseUrl: string,
  canonicalUrl: string
): unknown[] {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: `${fieldName} Research Reels — ScholarReel`,
      description: `Explore animated research paper explainers, plain-English takeaways, and verified citations in ${fieldName}.`,
      url: canonicalUrl,
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: items.slice(0, 50).map((entry, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: entry.reel.title || entry.paper.title,
          url: `${baseUrl}/reel/${encodeURIComponent(getReelSeoSlug(entry.paper, entry.reel))}`,
        })),
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'ScholarReel', item: `${baseUrl}/` },
        { '@type': 'ListItem', position: 2, name: fieldName, item: canonicalUrl },
      ],
    },
  ];
}

export interface MatchingBiteLink {
  biteSlug: string;
  headline: string;
}

export function buildReelSemanticHtml(
  item: FeedItem,
  baseUrl: string,
  relatedItems: FeedItem[] = [],
  matchingBite?: MatchingBiteLink | null
): string {
  const c = extractReelSeoContent(item);
  const sourceLink = c.sourceUrl
    ? `<a href="${escapeHtml(c.sourceUrl)}" rel="noopener noreferrer" target="_blank">Original paper source (${escapeHtml(c.venue)})</a>`
    : `<span>Source: ${escapeHtml(c.venue)}</span>`;

  const sectionsHtml = c.seoSections
    .map(
      (sec) => `
  <section style="margin:20px 0;">
    <h2 style="font-size:20px;margin:0 0 8px;">${escapeHtml(sec.heading)}</h2>
    <p>${escapeHtml(sec.body)}</p>
  </section>`
    )
    .join('\n');

  const faqsHtml = c.faqs
    .map(
      (faq) => `
    <div style="margin:0 0 14px;">
      <h3 style="font-size:16px;margin:0 0 4px;">${escapeHtml(faq.question)}</h3>
      <p style="margin:0;">${escapeHtml(faq.answer)}</p>
    </div>`
    )
    .join('\n');

  const relatedList = relatedItems
    .filter(
      (entry) =>
        entry.reel.id !== item.reel.id &&
        entry.reel.status !== 'draft' &&
        entry.paper.status !== 'draft'
    )
    .slice(0, 6);
  const relatedHtml =
    relatedList.length > 0
      ? `
  <section aria-label="Related Research Reels" style="margin:24px 0;border-top:1px solid #e2e8f0;padding-top:18px;">
    <h2 style="font-size:18px;margin:0 0 10px;">Related Research Reels</h2>
    <ul style="list-style:none;padding:0;margin:0;">
      ${relatedList
        .map((entry) => {
          const rc = extractReelSeoContent(entry);
          return `<li style="margin:0 0 8px;"><a href="${escapeHtml(baseUrl)}${escapeHtml(rc.canonicalPath)}">${escapeHtml(rc.title)}</a> <span style="font-size:12px;color:#475569;">(${escapeHtml(rc.fieldName)})</span></li>`;
        })
        .join('\n      ')}
    </ul>
  </section>`
      : '';

  const cleanBase = baseUrl.replace(/\/+$/, '');
  const biteLinkHtml =
    matchingBite && matchingBite.biteSlug
      ? `
  <section aria-label="Knowledge Bite" style="margin:24px 0;padding:16px 18px;border-radius:14px;background:#12152E;color:#FFFFFF;">
    <h2 style="font-size:16px;margin:0 0 6px;color:#67E8F9;">Quick Knowledge Bite</h2>
    <p style="margin:0 0 10px;font-size:15px;">${escapeHtml(matchingBite.headline)}</p>
    <a href="${escapeHtml(cleanBase)}/knowledge-box/${encodeURIComponent(matchingBite.biteSlug)}" style="color:#A5B4FC;font-weight:700;text-decoration:underline;">Open this paper&rsquo;s Knowledge Bite &rarr;</a>
  </section>`
      : '';

  return `
<article style="max-width:820px;margin:0 auto;padding:24px 16px;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#181C3A;">
  <nav aria-label="Breadcrumb" style="font-size:13px;margin-bottom:16px;">
    <a href="${escapeHtml(baseUrl)}/">ScholarReel</a> &rsaquo;
    <a href="${escapeHtml(baseUrl)}/field/${escapeHtml(c.fieldSlug)}">${escapeHtml(c.fieldName)}</a>
  </nav>
  <header>
    <h1 style="font-size:28px;line-height:1.25;margin:0 0 12px;">${escapeHtml(c.title)}</h1>
    <p style="font-size:16px;background:#EEF2FF;padding:14px 16px;border-radius:12px;margin:0 0 16px;">
      <strong>Key Takeaway:</strong> ${escapeHtml(c.keyTakeaway)}
    </p>
    <p style="font-size:13px;color:#475569;margin:0 0 20px;">
      Published: <time datetime="${escapeHtml(c.publishedDateIso)}">${escapeHtml(c.publishedDateDisplay)}</time>
      &middot; ${sourceLink}
    </p>
  </header>${biteLinkHtml}
  <section aria-label="Study Fact Table" style="margin:20px 0;">
    <h2 style="font-size:18px;margin:0 0 10px;">Study Overview</h2>
    <table style="width:100%;border-collapse:collapse;font-size:14px;background:#fff;border:1px solid #cbd5e1;">
      <tbody>
        <tr><th style="text-align:left;padding:8px 12px;border:1px solid #e2e8f0;width:30%;">Authors</th><td style="padding:8px 12px;border:1px solid #e2e8f0;">${escapeHtml(c.authorsText)}</td></tr>
        <tr><th style="text-align:left;padding:8px 12px;border:1px solid #e2e8f0;">Institution</th><td style="padding:8px 12px;border:1px solid #e2e8f0;">${escapeHtml(c.institution)}</td></tr>
        <tr><th style="text-align:left;padding:8px 12px;border:1px solid #e2e8f0;">Year</th><td style="padding:8px 12px;border:1px solid #e2e8f0;">${escapeHtml(c.year)}</td></tr>
        <tr><th style="text-align:left;padding:8px 12px;border:1px solid #e2e8f0;">Venue</th><td style="padding:8px 12px;border:1px solid #e2e8f0;">${escapeHtml(c.venue)}</td></tr>
        <tr><th style="text-align:left;padding:8px 12px;border:1px solid #e2e8f0;">Field</th><td style="padding:8px 12px;border:1px solid #e2e8f0;"><a href="${escapeHtml(baseUrl)}/field/${escapeHtml(c.fieldSlug)}">${escapeHtml(c.fieldName)}</a></td></tr>
        <tr><th style="text-align:left;padding:8px 12px;border:1px solid #e2e8f0;">Methodology</th><td style="padding:8px 12px;border:1px solid #e2e8f0;">${escapeHtml(c.methodology)}</td></tr>
        <tr><th style="text-align:left;padding:8px 12px;border:1px solid #e2e8f0;">Key Result</th><td style="padding:8px 12px;border:1px solid #e2e8f0;">${escapeHtml(c.keyResult)}</td></tr>
      </tbody>
    </table>
  </section>
  ${sectionsHtml}
  <section aria-label="Frequently Asked Questions" style="margin:24px 0;">
    <h2 style="font-size:20px;margin:0 0 12px;">Frequently Asked Questions</h2>
    ${faqsHtml}
  </section>${relatedHtml}
</article>`.trim();
}

export function buildFieldSemanticHtml(
  fieldName: string,
  items: FeedItem[],
  baseUrl: string
): string {
  const domain = resolveOpenAlexDomain(fieldName);
  const group = OPENALEX_TAXONOMY.find((g) => g.domain === domain);
  const listHtml =
    items.length > 0
      ? items
          .map((entry) => {
            const c = extractReelSeoContent(entry);
            return `<li style="margin:0 0 18px;padding:14px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;">
              <h2 style="font-size:18px;margin:0 0 6px;"><a href="${escapeHtml(baseUrl)}${escapeHtml(c.canonicalPath)}">${escapeHtml(c.title)}</a></h2>
              <p style="font-size:14px;margin:0 0 6px;">${escapeHtml(c.keyTakeaway)}</p>
              <p style="font-size:12px;color:#475569;margin:0;">${escapeHtml(c.authorsText)} &middot; <time datetime="${escapeHtml(c.publishedDateIso)}">${escapeHtml(c.year)}</time></p>
            </li>`;
          })
          .join('\n')
      : '<li>No published reels in this research field yet.</li>';

  const relatedLinks = (group?.fields ?? OPENALEX_26_FIELDS)
    .slice(0, 12)
    .map(
      (f) =>
        `<a href="${escapeHtml(baseUrl)}/field/${escapeHtml(toFieldSlug(f))}" style="margin-right:12px;font-size:13px;">${escapeHtml(f)}</a>`
    )
    .join('');

  return `
<main style="max-width:860px;margin:0 auto;padding:24px 16px;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#181C3A;">
  <nav aria-label="Breadcrumb" style="font-size:13px;margin-bottom:14px;">
    <a href="${escapeHtml(baseUrl)}/">ScholarReel</a> &rsaquo; <span>${escapeHtml(fieldName)}</span>
  </nav>
  <h1 style="font-size:28px;margin:0 0 10px;">${escapeHtml(fieldName)} Research Reels</h1>
  <p style="margin:0 0 20px;">Browse ${items.length} animated research paper explainer${items.length === 1 ? '' : 's'} in ${escapeHtml(fieldName)} (${escapeHtml(domain)}). Every page includes plain-English takeaways, study facts, and original citations.</p>
  <ul style="list-style:none;padding:0;margin:0 0 28px;">${listHtml}</ul>
  <section aria-label="Related Research Fields">
    <h2 style="font-size:16px;margin:0 0 8px;">Explore Related Fields</h2>
    <div>${relatedLinks}</div>
  </section>
</main>`.trim();
}

export function buildInitialReelSummaries(
  catalog: FeedItem[],
  maxItems = 30
): InitialReelSummary[] {
  const out: InitialReelSummary[] = [];
  const seen = new Set<string>();
  for (const entry of catalog) {
    if (entry.reel.status !== 'published') continue;
    const slug = getReelSeoSlug(entry.paper, entry.reel);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const field =
      (entry.reel.seo?.factTable?.field || '').trim() ||
      (entry.reel.field || '').trim() ||
      (entry.paper.field || '').trim() ||
      (entry.paper.domain || '').trim() ||
      'Computer Science';
    const fieldSlug = (entry.reel.fieldSlug || '').trim() || toFieldSlug(field);
    out.push({
      id: entry.reel.id,
      slug,
      title: (entry.reel.title || entry.paper.title || 'Research Reel').trim(),
      field,
      fieldSlug,
      hookLine: (entry.reel.hookLine || entry.reel.seo?.keyTakeaway || '').trim(),
      reelUrl: `/reel/${encodeURIComponent(slug)}`,
    });
    if (out.length >= maxItems) break;
  }
  return out;
}

export interface SeoInjectionPayload {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType?: 'website' | 'article';
  robots?: string;
  jsonLd?: unknown[];
  bodyHtml?: string;
  initialReels?: InitialReelSummary[];
}

export function injectSeoIntoHtml(templateHtml: string, seo: SeoInjectionPayload): string {
  const safeTitle = escapeHtml(seo.title);
  const safeDesc = escapeHtml(seo.description);
  const safeCanonical = escapeHtml(seo.canonicalUrl);
  const ogType = seo.ogType ?? 'website';

  let out = templateHtml;

  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);

  if (/<meta\s+name="description"[^>]*>/i.test(out)) {
    out = out.replace(
      /<meta\s+name="description"[^>]*>/i,
      `<meta name="description" content="${safeDesc}" />`
    );
  } else {
    out = out.replace('</head>', `    <meta name="description" content="${safeDesc}" />\n  </head>`);
  }

  out = out.replace(/<!-- SEO_DYNAMIC_START -->[\s\S]*?<!-- SEO_DYNAMIC_END -->\s*/i, '');

  const dynamicHeadTags: string[] = [
    '<!-- SEO_DYNAMIC_START -->',
    `<link rel="canonical" href="${safeCanonical}" />`,
    `<meta property="og:url" content="${safeCanonical}" />`,
    `<meta property="og:site_name" content="ScholarReel" />`,
    `<meta property="og:type" content="${ogType}" />`,
    `<meta property="og:title" content="${safeTitle}" />`,
    `<meta property="og:description" content="${safeDesc}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:url" content="${safeCanonical}" />`,
    `<meta name="twitter:title" content="${safeTitle}" />`,
    `<meta name="twitter:description" content="${safeDesc}" />`,
  ];

  if (seo.robots) {
    dynamicHeadTags.push(`<meta name="robots" content="${escapeHtml(seo.robots)}" />`);
  }

  if (Array.isArray(seo.jsonLd)) {
    for (const block of seo.jsonLd) {
      dynamicHeadTags.push(
        `<script type="application/ld+json">${safeJsonLdStringify(block)}</script>`
      );
    }
  }

  if (Array.isArray(seo.initialReels)) {
    dynamicHeadTags.push(
      `<script>window.__INITIAL_REELS__ = ${safeJsonLdStringify(seo.initialReels)};</script>`
    );
  }
  dynamicHeadTags.push('<!-- SEO_DYNAMIC_END -->');

  out = out.replace(/<meta\s+property="og:(title|description|type|site_name)"[^>]*>\s*/gi, '');
  out = out.replace(/<meta\s+name="twitter:card"[^>]*>\s*/gi, '');
  out = out.replace('</head>', `    ${dynamicHeadTags.join('\n    ')}\n  </head>`);

  const rootReplacement = `<div id="root">${seo.bodyHtml ?? ''}</div>`;
  out = out.replace(/<div\s+id="root"\s*><\/div>/i, rootReplacement);

  return out;
}

export const ALLOWED_SEARCH_BOTS = [
  'Googlebot',
  'Bingbot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'PerplexityBot',
  'Claude-SearchBot',
] as const;

export const DISALLOWED_SCRAPER_BOTS = [
  'Bytespider',
  'PetalBot',
  'CCBot',
  'AhrefsBot',
  'SemrushBot',
  'MJ12bot',
  'DotBot',
  'ClaudeBot',
  'Amazonbot',
] as const;

export function buildRobotsTxt(baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const allowedBlocks = ALLOWED_SEARCH_BOTS.map(
    (ua) =>
      `User-agent: ${ua}\nAllow: /\nAllow: /field/\nAllow: /reel/\nAllow: /knowledge-box/\nDisallow: /admin`
  );
  const blockedBlocks = DISALLOWED_SCRAPER_BOTS.map(
    (ua) => `User-agent: ${ua}\nDisallow: /`
  );
  const defaultBlock =
    `User-agent: *\nAllow: /\nAllow: /field/\nAllow: /reel/\nAllow: /knowledge-box/\nDisallow: /admin`;
  return `${[...allowedBlocks, ...blockedBlocks, defaultBlock].join('\n\n')}\n\nSitemap: ${cleanBase}/sitemap.xml\n`;
}

export function buildSitemapXml(
  baseUrl: string,
  fields: readonly string[],
  reels: Array<{ slug: string; lastmod: string }>,
  bites: Array<{ slug: string; lastmod: string }> = []
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const today = new Date().toISOString().slice(0, 10);

  const urls: Array<{ loc: string; lastmod: string; priority: string; changefreq: string }> = [
    { loc: `${cleanBase}/`, lastmod: today, priority: '1.0', changefreq: 'daily' },
    { loc: `${cleanBase}/knowledge-box`, lastmod: today, priority: '0.9', changefreq: 'daily' },
    { loc: `${cleanBase}/feed`, lastmod: today, priority: '0.9', changefreq: 'hourly' },
    { loc: `${cleanBase}/explore`, lastmod: today, priority: '0.8', changefreq: 'daily' },
    { loc: `${cleanBase}/how-it-works`, lastmod: today, priority: '0.8', changefreq: 'weekly' },
  ];

  for (const field of fields) {
    urls.push({
      loc: `${cleanBase}/field/${encodeURIComponent(toFieldSlug(field))}`,
      lastmod: today,
      priority: '0.8',
      changefreq: 'daily',
    });
  }

  const seenReels = new Set<string>();
  for (const reel of reels) {
    if (!reel.slug || seenReels.has(reel.slug)) continue;
    seenReels.add(reel.slug);
    const lastmod = /^\d{4}-\d{2}-\d{2}/.test(reel.lastmod) ? reel.lastmod.slice(0, 10) : today;
    urls.push({
      loc: `${cleanBase}/reel/${encodeURIComponent(reel.slug)}`,
      lastmod,
      priority: '0.9',
      changefreq: 'weekly',
    });
  }

  const seenBites = new Set<string>();
  for (const bite of bites) {
    if (!bite.slug || seenBites.has(bite.slug)) continue;
    seenBites.add(bite.slug);
    const lastmod = /^\d{4}-\d{2}-\d{2}/.test(bite.lastmod) ? bite.lastmod.slice(0, 10) : today;
    urls.push({
      loc: `${cleanBase}/knowledge-box/${encodeURIComponent(bite.slug)}`,
      lastmod,
      priority: '0.8',
      changefreq: 'weekly',
    });
  }

  const body = urls
    .map(
      (u) =>
        `  <url>\n    <loc>${escapeHtml(u.loc)}</loc>\n    <lastmod>${escapeHtml(u.lastmod)}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export interface HowItWorksStep {
  name: string;
  text: string;
}

export const HOW_IT_WORKS_STEPS: readonly HowItWorksStep[] = [
  {
    name: 'Pick Your Starting Point',
    text: 'Whether you are a student, researcher, practitioner, or curious mind, ScholarReel turns dense academic PDFs into 3–5 minute animated reels with synced audio narration across all 26 OpenAlex research fields.',
  },
  {
    name: 'Master the Feed and Filters',
    text: 'Switch between Latest (reels uploaded today) and All (total published catalog paginated 25 reels at a time with Load More Reels). Filter by the 4 OpenAlex domains (Physical, Life, Health, and Social Sciences) or expand all 26 research fields with live counts, and search or generate reels right from the top bar.',
  },
  {
    name: 'Watch Fullscreen and Deep-Dive with Study Tools',
    text: 'Tap any reel card for fullscreen vertical playback with 5 structured chapters (Hook, Gap, Method, Evidence, Impact & Limits). Switch between ELI5, Practitioner, and Scholarly notes, check the Verified Fact-Check score and Glossary, chat with the paper, copy BibTeX or APA citations, open the source DOI / PDF, and sign in anytime to Like, Save, or Comment.',
  },
  {
    name: 'Personalize Explore and Generate Missing Topics',
    text: 'Open Explore and select Filter by My Interests to open Select Your Research Interests. Search your curated reels (25 per page with Load More Reels). When no field or topic matched your query, click Generate Reel to build a brand-new animated research reel saved for the whole community.',
  },
  {
    name: 'Track Progress in Library and Curiosity Radar',
    text: 'My Research Library organizes your Saved Reels and My Generated Reels with Newest First and Top Trending sorting plus 25-per-page pagination. Curiosity Radar visualizes your learning footprint across Viewed, Saved, Generated, and Top Fields Explored.',
  },
  {
    name: 'Swipe Bite-Sized Knowledge Bites in Knowledge Box',
    text: 'Open Knowledge Box for a single-card stream of Mind-Blown Facts, Wild Questions, Hidden Details, and Counter-Intuitive Twists distilled 1-to-1 from real peer-reviewed reels by our autonomous AI pipeline. Experience the Two-Stage Curiosity Reveal, swipe or tap Surprise Me (loaded in batches of 10), earn Curiosity Score points (+5 per unique bite read, +20 when opening its full reel) across ranks Spark, Seeker, Explorer, Polymath, and Visionary, tap any bite to watch its full narrated reel, and share crisp 1080×1350 visual cards.',
  },
  {
    name: 'Start Exploring Free',
    text: 'Jump straight into Knowledge Box, Today’s Latest Reels, or all 26 academic fields with zero login required. Sign in with Google only when you want to bookmark reels, personalize Explore, like, comment, or generate new explainers.',
  },
];

export function buildHowItWorksJsonLd(baseUrl: string): unknown[] {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const canonicalUrl = `${cleanBase}/how-it-works`;
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: 'How ScholarReel Works — 60-Second Guide',
      description:
        'Learn how to discover, filter, watch, cite, and generate 3–5 minute animated research paper reels and swipe bite-sized Knowledge Bites in Knowledge Box across all 26 OpenAlex academic fields on ScholarReel.',
      totalTime: 'PT1M',
      url: canonicalUrl,
      step: HOW_IT_WORKS_STEPS.map((step, idx) => ({
        '@type': 'HowToStep',
        position: idx + 1,
        name: step.name,
        text: step.text,
        url: `${canonicalUrl}#step-${idx + 1}`,
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'ScholarReel',
      url: `${cleanBase}/`,
      applicationCategory: 'EducationalApplication',
      operatingSystem: 'All',
      description:
        'Animated multi-scene research paper explainers, swipeable Knowledge Box bites, plain-English takeaways, study facts, and verified citations across 26 academic fields.',
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
    },
  ];
}

export function buildHowItWorksSemanticHtml(baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const stepsHtml = HOW_IT_WORKS_STEPS.map(
    (step, idx) => `
    <li id="step-${idx + 1}" style="margin:0 0 18px;padding:16px;border:1px solid #e2e8f0;border-radius:14px;background:#ffffff;">
      <h2 style="font-size:19px;margin:0 0 6px;color:#181C3A;">${idx + 1}. ${escapeHtml(step.name)}</h2>
      <p style="margin:0;color:#334155;">${escapeHtml(step.text)}</p>
    </li>`
  ).join('\n');

  const fieldLinks = OPENALEX_26_FIELDS.map(
    (field) =>
      `<a href="${escapeHtml(cleanBase)}/field/${encodeURIComponent(toFieldSlug(field))}" style="display:inline-block;margin:0 8px 8px 0;padding:4px 10px;border-radius:999px;background:#EEF2FF;color:#3730A3;text-decoration:none;font-size:13px;">${escapeHtml(field)}</a>`
  ).join('');

  return `
<main style="max-width:860px;margin:0 auto;padding:28px 16px;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#181C3A;">
  <nav aria-label="Breadcrumb" style="font-size:13px;margin-bottom:14px;">
    <a href="${escapeHtml(cleanBase)}/">ScholarReel</a> &rsaquo; <span>How It Works</span>
  </nav>
  <header style="margin-bottom:24px;">
    <p style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#4F46E5;margin:0 0 6px;">60-Second Guide</p>
    <h1 style="font-size:32px;line-height:1.2;margin:0 0 10px;">How ScholarReel Works</h1>
    <p style="font-size:16px;color:#475569;margin:0;">Discover how to turn dense academic papers into 3–5 minute animated research reels across all 26 OpenAlex fields — with Latest (today) and All (25-reel pagination), domain and field filters, Search, Explore, on-demand generation, Library, and Curiosity Radar.</p>
  </header>
  <section aria-label="Step-by-step guide">
    <ol style="list-style:none;padding:0;margin:0 0 28px;">
${stepsHtml}
    </ol>
  </section>
  <section id="knowledge-box" aria-label="Introducing Knowledge Box and Knowledge Bites" style="margin:0 0 28px;padding:20px;border-radius:16px;background:#141838;color:#ffffff;">
    <h2 style="font-size:22px;margin:0 0 8px;color:#ffffff;">Introducing Knowledge Box &amp; Knowledge Bites</h2>
    <p style="margin:0 0 12px;color:#e0e7ff;">Knowledge Bites are bite-sized research discoveries distilled 1-to-1 from published ScholarReel papers across four formats: Mind-Blown Fact, Wild Question, Hidden Detail, and Counter-Intuitive Twist. Every newly published reel automatically receives one grounded snapshot from our autonomous AI pipeline — zero fluff or clickbait.</p>
    <ul style="margin:0 0 14px;padding-left:20px;color:#e0e7ff;">
      <li>Two-Stage Curiosity Reveal: see the Bite Type and field first, then the full card on a focused single-card canvas.</li>
      <li>Swipe &amp; Surprise Me: loaded in smooth batches of 10 with seamless background prefetching.</li>
      <li>Curiosity Score &amp; Ranks: earn +5 points per unique bite read and +20 points when diving into its full narrated reel (Spark &rarr; Seeker &rarr; Explorer &rarr; Polymath &rarr; Visionary).</li>
      <li>Direct Tap-to-Reel Dive: tap any bite to open the full narrated reel and press Back to resume.</li>
      <li>One-Tap Image Sharing: share 1080&times;1350 visual cards to WhatsApp, Instagram, X, Reddit, LinkedIn, or Email.</li>
    </ul>
    <p style="margin:0;"><a href="${escapeHtml(cleanBase)}/knowledge-box" style="font-weight:700;color:#67E8F9;">Open Knowledge Box &rarr;</a></p>
  </section>
  <section aria-label="Quick links" style="margin:0 0 28px;">
    <h2 style="font-size:20px;margin:0 0 10px;">Start Exploring</h2>
    <p style="margin:0;">
      <a href="${escapeHtml(cleanBase)}/knowledge-box" style="font-weight:700;color:#7C3AED;margin-right:16px;">Open Knowledge Box</a>
      <a href="${escapeHtml(cleanBase)}/feed" style="font-weight:700;color:#4F46E5;margin-right:16px;">Watch Today&rsquo;s Latest Reels</a>
      <a href="${escapeHtml(cleanBase)}/explore" style="font-weight:700;color:#0F766E;">Explore All 26 Fields</a>
    </p>
  </section>
  <section aria-label="All 26 OpenAlex research fields">
    <h2 style="font-size:20px;margin:0 0 10px;">All 26 Research Fields Covered</h2>
    <div>${fieldLinks}</div>
  </section>
</main>`.trim();
}

export function buildKnowledgeBoxJsonLd(
  baseUrl: string,
  bites: readonly Pick<KnowledgeBite, 'biteSlug' | 'reelSlug' | 'reelId' | 'headline' | 'field'>[]
): unknown[] {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const canonicalUrl = `${cleanBase}/knowledge-box`;
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'Knowledge Box — Bite-Sized Research Facts & Wild Questions | ScholarReel',
      description:
        'Swipe through bite-sized research discoveries, counter-intuitive facts, and wild questions distilled directly from peer-reviewed papers.',
      url: canonicalUrl,
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: bites.slice(0, 30).map((b, idx) => {
          const slug = b.biteSlug || b.reelSlug || b.reelId;
          return {
            '@type': 'ListItem',
            position: idx + 1,
            name: b.headline,
            url: `${cleanBase}/knowledge-box/${encodeURIComponent(slug)}`,
          };
        }),
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'ScholarReel', item: `${cleanBase}/` },
        { '@type': 'ListItem', position: 2, name: 'Knowledge Box', item: canonicalUrl },
      ],
    },
  ];
}

export function buildKnowledgeBoxSemanticHtml(
  baseUrl: string,
  bites: readonly Pick<KnowledgeBite, 'biteSlug' | 'reelSlug' | 'reelId' | 'headline' | 'badgeLabel' | 'field' | 'body'>[]
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const listHtml =
    bites.length > 0
      ? bites
          .slice(0, 25)
          .map((b) => {
            const slug = b.biteSlug || b.reelSlug || b.reelId;
            return `<li style="margin:0 0 14px;padding:14px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;">
              <div style="font-size:12px;color:#4F46E5;font-weight:700;">${escapeHtml(b.badgeLabel)} &middot; ${escapeHtml(b.field)}</div>
              <h2 style="font-size:18px;margin:4px 0;"><a href="${escapeHtml(cleanBase)}/knowledge-box/${encodeURIComponent(slug)}">${escapeHtml(b.headline)}</a></h2>
              ${b.body ? `<p style="margin:0;font-size:14px;color:#334155;">${escapeHtml(b.body)}</p>` : ''}
            </li>`;
          })
          .join('\n')
      : '<li>Fresh Knowledge Bites arrive with every published research reel.</li>';

  return `
<main style="max-width:860px;margin:0 auto;padding:24px 16px;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#181C3A;">
  <nav aria-label="Breadcrumb" style="font-size:13px;margin-bottom:14px;">
    <a href="${escapeHtml(cleanBase)}/">ScholarReel</a> &rsaquo; <span>Knowledge Box</span>
  </nav>
  <h1 style="font-size:28px;margin:0 0 10px;">Knowledge Box</h1>
  <p style="margin:0 0 20px;">Swipe through mind-bending research facts, wild questions, and counter-intuitive discoveries distilled from published academic papers.</p>
  <ul style="list-style:none;padding:0;margin:0;">${listHtml}</ul>
</main>`.trim();
}

export function buildKnowledgeBiteJsonLd(
  bite: KnowledgeBite,
  baseUrl: string,
  canonicalUrl: string
): unknown[] {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const reelUrl = `${cleanBase}/reel/${encodeURIComponent(bite.reelSlug || bite.reelId)}`;
  const datePublished = normalizeIsoDate(
    bite.updatedAt || (bite.createdAtMs > 0 ? new Date(bite.createdAtMs).toISOString() : undefined),
    bite.year || new Date().getUTCFullYear()
  );

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: bite.headline,
      name: bite.seoTitle || bite.headline,
      description: bite.seoDescription || bite.body || bite.headline,
      articleSection: bite.badgeLabel,
      about: bite.field,
      datePublished,
      dateModified: datePublished,
      ...(bite.keywords && bite.keywords.length > 0 ? { keywords: bite.keywords.join(', ') } : {}),
      url: canonicalUrl,
      mainEntityOfPage: canonicalUrl,
      isBasedOn: {
        '@type': 'ScholarlyArticle',
        name: bite.paperTitle || bite.headline,
        url: reelUrl,
      },
      publisher: {
        '@type': 'Organization',
        name: 'ScholarReel',
        url: `${cleanBase}/`,
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'ScholarReel', item: `${cleanBase}/` },
        { '@type': 'ListItem', position: 2, name: 'Knowledge Box', item: `${cleanBase}/knowledge-box` },
        { '@type': 'ListItem', position: 3, name: bite.headline, item: canonicalUrl },
      ],
    },
  ];
}

export function buildKnowledgeBiteSemanticHtml(bite: KnowledgeBite, baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const reelSlug = bite.reelSlug || bite.reelId;
  const reelHref = `${cleanBase}/reel/${encodeURIComponent(reelSlug)}`;
  const fieldSlug = toFieldSlug(bite.field || 'Research');

  return `
<article style="max-width:740px;margin:0 auto;padding:28px 16px;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;color:#181C3A;">
  <nav aria-label="Breadcrumb" style="font-size:13px;margin-bottom:14px;">
    <a href="${escapeHtml(cleanBase)}/">ScholarReel</a> &rsaquo;
    <a href="${escapeHtml(cleanBase)}/knowledge-box">Knowledge Box</a> &rsaquo;
    <span>${escapeHtml(bite.field)}</span>
  </nav>
  <header>
    <p style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#4F46E5;margin:0 0 8px;">${escapeHtml(bite.badgeLabel)} &middot; <a href="${escapeHtml(cleanBase)}/field/${encodeURIComponent(fieldSlug)}" style="color:#4F46E5;">${escapeHtml(bite.field)}</a>${bite.year ? ` &middot; ${escapeHtml(String(bite.year))}` : ''}</p>
    <h1 style="font-size:30px;line-height:1.22;margin:0 0 12px;">${escapeHtml(bite.headline)}</h1>
    ${bite.statHighlight ? `<p style="font-size:20px;font-weight:800;color:#B45309;margin:0 0 14px;">${escapeHtml(bite.statHighlight)}</p>` : ''}
  </header>
  <p style="font-size:17px;margin:0 0 18px;color:#1E293B;">${escapeHtml(bite.body)}</p>
  ${bite.paperTitle ? `<p style="font-size:13px;color:#475569;margin:0 0 20px;">Source study: <strong>${escapeHtml(bite.paperTitle)}</strong></p>` : ''}
  <p style="margin:0;">
    <a href="${escapeHtml(reelHref)}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#4F46E5;color:#FFFFFF;font-weight:700;text-decoration:none;">Watch full animated reel &rarr;</a>
  </p>
</article>`.trim();
}
