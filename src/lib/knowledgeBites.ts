import type {
  KnowledgeBite,
  KnowledgeBiteAccentTheme,
  KnowledgeBiteType,
} from '../types/scholar.ts';

export const BITE_TYPE_LABELS: Record<KnowledgeBiteType, string> = {
  'mind-blown-fact': 'Mind-Blown Fact',
  'wild-question': 'Wild Question',
  'hidden-detail': 'Hidden Detail',
  'counter-intuitive': 'Counter-Intuitive',
};

export interface BiteThemePalette {
  surface: string;
  border: string;
  accent: string;
  accentSoft: string;
  gradientFrom: string;
  gradientVia: string;
  gradientTo: string;
  textOnAccent: string;
  glow: string;
}

export const BITE_THEME_PALETTES: Record<KnowledgeBiteAccentTheme, BiteThemePalette> = {
  'electric-violet': {
    surface: '#F6F4FF',
    border: 'rgba(79, 70, 229, 0.24)',
    accent: '#4F46E5',
    accentSoft: 'rgba(79, 70, 229, 0.12)',
    gradientFrom: '#4F46E5',
    gradientVia: '#7C3AED',
    gradientTo: '#06B6D4',
    textOnAccent: '#FFFFFF',
    glow: 'rgba(79, 70, 229, 0.30)',
  },
  'solar-amber': {
    surface: '#FFFBF0',
    border: 'rgba(217, 119, 6, 0.26)',
    accent: '#B45309',
    accentSoft: 'rgba(245, 158, 11, 0.14)',
    gradientFrom: '#F59E0B',
    gradientVia: '#EA580C',
    gradientTo: '#4F46E5',
    textOnAccent: '#FFFFFF',
    glow: 'rgba(245, 158, 11, 0.28)',
  },
  'cyber-cyan': {
    surface: '#F0FDFA',
    border: 'rgba(6, 182, 212, 0.28)',
    accent: '#0E7490',
    accentSoft: 'rgba(6, 182, 212, 0.13)',
    gradientFrom: '#06B6D4',
    gradientVia: '#0284C7',
    gradientTo: '#4F46E5',
    textOnAccent: '#FFFFFF',
    glow: 'rgba(6, 182, 212, 0.28)',
  },
  'emerald-pulse': {
    surface: '#F0FDF7',
    border: 'rgba(5, 150, 105, 0.26)',
    accent: '#047857',
    accentSoft: 'rgba(16, 185, 129, 0.14)',
    gradientFrom: '#10B981',
    gradientVia: '#0D9488',
    gradientTo: '#0284C7',
    textOnAccent: '#FFFFFF',
    glow: 'rgba(16, 185, 129, 0.26)',
  },
  'crimson-spark': {
    surface: '#FFF5F6',
    border: 'rgba(225, 29, 72, 0.24)',
    accent: '#BE123C',
    accentSoft: 'rgba(244, 63, 94, 0.12)',
    gradientFrom: '#E11D48',
    gradientVia: '#9333EA',
    gradientTo: '#4F46E5',
    textOnAccent: '#FFFFFF',
    glow: 'rgba(225, 29, 72, 0.24)',
  },
};

const VALID_BITE_TYPES = new Set<KnowledgeBiteType>([
  'mind-blown-fact',
  'wild-question',
  'hidden-detail',
  'counter-intuitive',
]);

const VALID_ACCENT_THEMES = new Set<KnowledgeBiteAccentTheme>([
  'electric-violet',
  'solar-amber',
  'cyber-cyan',
  'emerald-pulse',
  'crimson-spark',
]);

export function pickAccentThemeForField(field: string, biteType: KnowledgeBiteType): KnowledgeBiteAccentTheme {
  const lower = String(field || '').toLowerCase();
  if (lower.includes('energy') || lower.includes('economics') || lower.includes('business')) {
    return 'solar-amber';
  }
  if (lower.includes('computer') || lower.includes('physics') || lower.includes('math')) {
    return 'cyber-cyan';
  }
  if (lower.includes('bio') || lower.includes('environment') || lower.includes('neuro') || lower.includes('agri')) {
    return 'emerald-pulse';
  }
  if (lower.includes('medicine') || lower.includes('health') || lower.includes('nursing')) {
    return 'crimson-spark';
  }
  if (biteType === 'wild-question') return 'solar-amber';
  if (biteType === 'counter-intuitive') return 'crimson-spark';
  if (biteType === 'hidden-detail') return 'cyber-cyan';
  return 'electric-violet';
}

export function normalizeKnowledgeBiteDoc(
  docId: string,
  raw: Record<string, unknown>,
  createdAtMs: number
): KnowledgeBite {
  const biteTypeRaw = String(raw.biteType || '').trim() as KnowledgeBiteType;
  const biteType: KnowledgeBiteType = VALID_BITE_TYPES.has(biteTypeRaw)
    ? biteTypeRaw
    : 'mind-blown-fact';

  const field = String(raw.field || 'Research').trim();
  const themeRaw = String(raw.accentTheme || '').trim() as KnowledgeBiteAccentTheme;
  const accentTheme: KnowledgeBiteAccentTheme = VALID_ACCENT_THEMES.has(themeRaw)
    ? themeRaw
    : pickAccentThemeForField(field, biteType);

  const rawYear = raw.year;
  const year =
    typeof rawYear === 'number' && Number.isFinite(rawYear)
      ? rawYear
      : typeof rawYear === 'string' && /^\d{4}$/.test(rawYear.trim())
        ? Number(rawYear.trim())
        : null;

  const reelId = String(raw.reelId || docId).trim();
  const reelSlug = String(raw.reelSlug || raw.reelId || docId).trim();
  const headline = String(raw.headline || 'A surprising discovery').trim().slice(0, 140);
  const body = String(raw.body || '').trim().slice(0, 600);
  const domain = String(raw.domain || '').trim();
  const paperTitle = String(raw.paperTitle || '').trim().slice(0, 220);

  const biteSlug = buildBiteSlug(
    typeof raw.biteSlug === 'string' && raw.biteSlug.trim() ? raw.biteSlug : reelSlug || reelId
  );
  const seoTitle =
    typeof raw.seoTitle === 'string' && raw.seoTitle.trim()
      ? raw.seoTitle.trim().slice(0, 72)
      : buildBiteSeoTitle(headline);
  const seoDescription =
    typeof raw.seoDescription === 'string' && raw.seoDescription.trim()
      ? raw.seoDescription.trim().slice(0, 165)
      : buildBiteSeoDescription(body || headline, field);
  const keywords = Array.isArray(raw.keywords) && raw.keywords.length > 0
    ? raw.keywords.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).slice(0, 6)
    : deriveBiteKeywords({ field, domain, paperTitle, biteType });
  const updatedAt =
    typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
      ? raw.updatedAt.trim()
      : createdAtMs > 0
        ? new Date(createdAtMs).toISOString()
        : undefined;

  return {
    reelId,
    reelSlug,
    biteSlug,
    biteType,
    badgeLabel: String(raw.badgeLabel || BITE_TYPE_LABELS[biteType]).trim().slice(0, 36),
    headline,
    body,
    statHighlight: String(raw.statHighlight || '').trim().slice(0, 48),
    curiosityPrompt: String(raw.curiosityPrompt || 'See how researchers proved this →').trim().slice(0, 90),
    field,
    domain,
    paperTitle,
    year,
    accentTheme,
    createdAtMs,
    seoTitle,
    seoDescription,
    keywords,
    updatedAt,
  };
}

/**
 * Produces a lowercase hyphenated URL-safe slug for a Knowledge Bite permalink.
 */
export function buildBiteSlug(rawSlugOrId: string): string {
  const cleaned = String(rawSlugOrId || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96)
    .replace(/-+$/g, '');
  return cleaned || 'research-bite';
}

/**
 * Deterministic concise SEO title (<= 60 chars) derived from bite headline.
 */
export function buildBiteSeoTitle(headline: string, maxLen = 60): string {
  const clean = String(headline || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'Knowledge Bite';
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const base = lastSpace >= Math.floor(maxLen * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return `${base.replace(/[,;:.!?-]+$/g, '')}…`;
}

/**
 * Deterministic SEO meta description (~130–155 chars) combining bite body and field.
 */
export function buildBiteSeoDescription(body: string, field: string): string {
  const cleanBody = String(body || '').replace(/\s+/g, ' ').trim();
  const cleanField = String(field || 'Research').trim();
  const suffix = cleanField && !cleanBody.toLowerCase().includes(cleanField.toLowerCase())
    ? ` (${cleanField} research bite on ScholarReel.)`
    : '';
  const combined = `${cleanBody}${suffix}`.replace(/\s+/g, ' ').trim();
  if (combined.length <= 155) return combined;
  const sliced = combined.slice(0, 152);
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = lastSpace >= 100 ? sliced.slice(0, lastSpace) : sliced;
  return `${trimmed.replace(/[,;:.!?-]+$/g, '')}...`;
}

const BITE_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'under',
  'how', 'why', 'what', 'when', 'where', 'are', 'was', 'were', 'been', 'using',
  'via', 'new', 'study', 'paper', 'research', 'based', 'towards', 'toward', 'between',
]);

/**
 * Derives 4–6 clean keywords from field, domain, bite type, and paper title.
 */
export function deriveBiteKeywords(input: {
  field?: string;
  domain?: string;
  paperTitle?: string;
  biteType?: KnowledgeBiteType;
}): string[] {
  const keywords: string[] = [];
  const seen = new Set<string>();
  const add = (val: string) => {
    const clean = val.replace(/\s+/g, ' ').trim();
    const key = clean.toLowerCase();
    if (!clean || key.length < 3 || seen.has(key)) return;
    seen.add(key);
    keywords.push(clean);
  };

  if (input.field) add(input.field);
  if (input.domain) add(input.domain);
  if (input.biteType) add(BITE_TYPE_LABELS[input.biteType] || input.biteType);
  add('Research Facts');

  const words = String(input.paperTitle || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/);
  for (const w of words) {
    if (keywords.length >= 6) break;
    if (w.length < 5 || BITE_STOPWORDS.has(w)) continue;
    add(w);
  }
  return keywords.slice(0, 6);
}

/**
 * Matches a permalink slug flexibly against bite.biteSlug, bite.reelSlug, or bite.reelId.
 */
export function resolveBiteBySlug<T extends Pick<KnowledgeBite, 'reelId' | 'reelSlug' | 'biteSlug'>>(
  bites: readonly T[],
  rawSlug: string | undefined | null
): T | null {
  if (!rawSlug) return null;
  let decoded = rawSlug;
  try {
    decoded = decodeURIComponent(rawSlug);
  } catch {
    decoded = rawSlug;
  }
  const target = decoded.trim().toLowerCase().replace(/\/+$/, '');
  if (!target) return null;
  const normalizedTarget = buildBiteSlug(target);

  for (const b of bites) {
    if (b.biteSlug && b.biteSlug.toLowerCase() === target) return b;
    if (b.reelSlug && b.reelSlug.toLowerCase() === target) return b;
    if (b.reelId && b.reelId.toLowerCase() === target) return b;
  }
  for (const b of bites) {
    if (b.biteSlug && buildBiteSlug(b.biteSlug) === normalizedTarget) return b;
    if (b.reelSlug && buildBiteSlug(b.reelSlug) === normalizedTarget) return b;
    if (b.reelId && buildBiteSlug(b.reelId) === normalizedTarget) return b;
  }
  return null;
}

/**
 * Returns a kinetic uppercase announcement label for the Phase 1 Bite Type Intro Splash.
 */
export function formatBiteTypeAnnouncement(
  bite: Pick<KnowledgeBite, 'biteType' | 'badgeLabel'>
): string {
  const fromBadge = String(bite.badgeLabel || '').trim();
  if (fromBadge) return fromBadge.toUpperCase();
  return (BITE_TYPE_LABELS[bite.biteType] || 'KNOWLEDGE BITE').toUpperCase();
}

export function filterKnowledgeBites(
  bites: readonly KnowledgeBite[],
  opts: { biteType?: KnowledgeBiteType | 'all'; field?: string; search?: string }
): KnowledgeBite[] {
  const typeFilter = opts.biteType ?? 'all';
  const fieldFilter = (opts.field || '').trim().toLowerCase();
  const query = (opts.search || '').trim().toLowerCase();

  return bites.filter((bite) => {
    if (typeFilter !== 'all' && bite.biteType !== typeFilter) return false;
    if (fieldFilter && fieldFilter !== 'all' && bite.field.toLowerCase() !== fieldFilter) return false;
    if (query) {
      const hay = `${bite.headline} ${bite.body} ${bite.paperTitle} ${bite.field} ${bite.badgeLabel} ${bite.statHighlight}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

export function buildKnowledgeBiteShareText(bite: KnowledgeBite, origin = 'https://scholarreel.org'): {
  url: string;
  title: string;
  text: string;
} {
  const safeOrigin = origin.replace(/\/+$/, '');
  const url = `${safeOrigin}/reel/${encodeURIComponent(bite.reelSlug || bite.reelId)}`;
  const stat = bite.statHighlight ? ` (${bite.statHighlight})` : '';
  return {
    url,
    title: bite.headline,
    text: `${bite.badgeLabel}: ${bite.headline}${stat}\n${bite.body}`,
  };
}

export interface CanvasBiteLayout {
  headlineFontSize: number;
  headlineLineHeight: number;
  headlineLines: string[];
  statFontSize: number;
  statLineHeight: number;
  statLines: string[];
  bodyFontSize: number;
  bodyLineHeight: number;
  bodyLines: string[];
  sourceFontSize: number;
  sourceLineHeight: number;
  sourceLines: string[];
  totalHeight: number;
}

/**
 * Wraps text into lines that strictly fit `maxWidth`, breaking oversized single words
 * character-by-character so nothing ever overflows past the right edge of the canvas.
 */
export function wrapCanvasLines(
  text: string,
  maxWidth: number,
  measureWidth: (s: string) => number
): string[] {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  const pushOversizedWord = (word: string) => {
    let chunk = '';
    for (const ch of word) {
      const candidate = chunk + ch;
      if (chunk && measureWidth(candidate) > maxWidth) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk = candidate;
      }
    }
    if (chunk) current = chunk;
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureWidth(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
      current = '';
    }
    if (measureWidth(word) <= maxWidth) {
      current = word;
    } else {
      pushOversizedWord(word);
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Dynamically selects readable font sizes so headline, statHighlight, body, and source
 * always fit completely inside `maxContentHeight` with zero clipped words or lines.
 */
export function computeKnowledgeBiteCanvasLayout(
  input: Pick<KnowledgeBite, 'headline' | 'statHighlight' | 'body' | 'paperTitle'>,
  maxWidth: number,
  maxContentHeight: number,
  measureWithFont: (font: string, text: string) => number
): CanvasBiteLayout {
  const fontStack = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const scales: ReadonlyArray<{
    headline: number;
    stat: number;
    body: number;
    source: number;
    gapAfterHeadline: number;
    gapAfterStat: number;
    gapBeforeSource: number;
  }> = [
    { headline: 60, stat: 44, body: 34, source: 24, gapAfterHeadline: 30, gapAfterStat: 28, gapBeforeSource: 34 },
    { headline: 54, stat: 40, body: 31, source: 23, gapAfterHeadline: 26, gapAfterStat: 24, gapBeforeSource: 30 },
    { headline: 48, stat: 36, body: 28, source: 22, gapAfterHeadline: 24, gapAfterStat: 22, gapBeforeSource: 26 },
    { headline: 42, stat: 32, body: 25, source: 20, gapAfterHeadline: 20, gapAfterStat: 18, gapBeforeSource: 22 },
    { headline: 36, stat: 28, body: 22, source: 19, gapAfterHeadline: 16, gapAfterStat: 16, gapBeforeSource: 18 },
    { headline: 32, stat: 25, body: 20, source: 18, gapAfterHeadline: 14, gapAfterStat: 14, gapBeforeSource: 16 },
  ];

  const sourceText = input.paperTitle ? `Source: ${input.paperTitle}` : '';
  const bodyText = input.body || 'Tap to open the full animated research reel and explore how this finding works.';

  let chosen: CanvasBiteLayout | null = null;

  for (const s of scales) {
    const headlineLineHeight = Math.round(s.headline * 1.22);
    const statLineHeight = Math.round(s.stat * 1.22);
    const bodyLineHeight = Math.round(s.body * 1.42);
    const sourceLineHeight = Math.round(s.source * 1.35);

    const headlineLines = wrapCanvasLines(input.headline, maxWidth, (t) =>
      measureWithFont(`800 ${s.headline}px ${fontStack}`, t)
    );
    const statLines = input.statHighlight
      ? wrapCanvasLines(input.statHighlight, maxWidth, (t) =>
          measureWithFont(`800 ${s.stat}px ${fontStack}`, t)
        )
      : [];
    const bodyLines = wrapCanvasLines(bodyText, maxWidth, (t) =>
      measureWithFont(`400 ${s.body}px ${fontStack}`, t)
    );
    const sourceLines = sourceText
      ? wrapCanvasLines(sourceText, maxWidth, (t) =>
          measureWithFont(`500 ${s.source}px ${fontStack}`, t)
        )
      : [];

    const totalHeight =
      headlineLines.length * headlineLineHeight +
      (statLines.length > 0 ? s.gapAfterHeadline + statLines.length * statLineHeight : 0) +
      (bodyLines.length > 0
        ? (statLines.length > 0 ? s.gapAfterStat : s.gapAfterHeadline) +
          bodyLines.length * bodyLineHeight
        : 0) +
      (sourceLines.length > 0 ? s.gapBeforeSource + sourceLines.length * sourceLineHeight : 0);

    chosen = {
      headlineFontSize: s.headline,
      headlineLineHeight,
      headlineLines,
      statFontSize: s.stat,
      statLineHeight,
      statLines,
      bodyFontSize: s.body,
      bodyLineHeight,
      bodyLines,
      sourceFontSize: s.source,
      sourceLineHeight,
      sourceLines,
      totalHeight,
    };

    if (totalHeight <= maxContentHeight) {
      return chosen;
    }
  }

  return chosen!;
}

/**
 * Returns the canonical URL-safe bite slug used in `/knowledge-box/:biteSlug`.
 */
export function getCanonicalBiteSlug(
  bite: Pick<KnowledgeBite, 'biteSlug' | 'reelSlug' | 'reelId'>
): string {
  return String(bite.biteSlug || bite.reelSlug || bite.reelId || '').trim() || 'research-bite';
}

/**
 * Builds the canonical Knowledge Bite URL, caption (containing the clickable link),
 * and PNG filename used for both image+link native sharing and `<ShareBiteModal />`.
 */
export function buildKnowledgeBiteShareData(
  bite: Pick<KnowledgeBite, 'biteSlug' | 'reelSlug' | 'reelId' | 'headline'>,
  origin = 'https://scholarreel.org'
): {
  biteSlug: string;
  biteUrl: string;
  shareText: string;
  filename: string;
} {
  const safeOrigin = String(origin || 'https://scholarreel.org').replace(/\/+$/, '');
  const biteSlug = getCanonicalBiteSlug(bite);
  const biteUrl = `${safeOrigin}/knowledge-box/${encodeURIComponent(biteSlug)}`;
  const shareText = `"${bite.headline}"\n\nExplore this Knowledge Bite & watch the full animated research reel on ScholarReel:\n${biteUrl}`;
  const safeFileSlug = buildBiteSlug(biteSlug);
  const filename = `${safeFileSlug}-knowledge-bite.png`;
  return { biteSlug, biteUrl, shareText, filename };
}

export interface RenderedKnowledgeBiteCard {
  file: File;
  blob: Blob;
  previewUrl: string;
  filename: string;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Pure Canvas 2D vector prism/spark icon — zero cross-origin images so canvas is never tainted.
 */
function drawKnowledgeBiteVectorIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  palette: BiteThemePalette
): void {
  ctx.save();
  ctx.translate(cx, cy);

  // Soft outer glow badge
  const bgGrad = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
  bgGrad.addColorStop(0, palette.gradientFrom);
  bgGrad.addColorStop(0.55, palette.gradientVia);
  bgGrad.addColorStop(1, palette.gradientTo);

  drawRoundedRectPath(ctx, -size / 2, -size / 2, size, size, size * 0.28);
  ctx.fillStyle = bgGrad;
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Inner prism diamond
  const d = size * 0.27;
  ctx.beginPath();
  ctx.moveTo(0, -d * 1.15);
  ctx.lineTo(d * 0.88, 0);
  ctx.lineTo(0, d * 1.15);
  ctx.lineTo(-d * 0.88, 0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.fill();

  // Facet line inside prism
  ctx.beginPath();
  ctx.moveTo(0, -d * 1.15);
  ctx.lineTo(0, d * 1.15);
  ctx.moveTo(-d * 0.88, 0);
  ctx.lineTo(d * 0.88, 0);
  ctx.strokeStyle = palette.gradientFrom + '80';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Corner four-point spark
  const sx = size * 0.25;
  const sy = -size * 0.24;
  const sr = size * 0.11;
  ctx.beginPath();
  ctx.moveTo(sx, sy - sr);
  ctx.quadraticCurveTo(sx, sy, sx + sr, sy);
  ctx.quadraticCurveTo(sx, sy, sx, sy + sr);
  ctx.quadraticCurveTo(sx, sy, sx - sr, sy);
  ctx.quadraticCurveTo(sx, sy, sx, sy - sr);
  ctx.closePath();
  ctx.fillStyle = '#FCD34D';
  ctx.fill();

  ctx.restore();
}

/**
 * Deterministic constellation dots + delicate lines matching a cosmic research theme.
 */
function drawConstellationPattern(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  accentHex: string
): void {
  const stars: ReadonlyArray<[number, number, number]> = [
    [110, 120, 2.2], [210, 92, 1.6], [340, 138, 2.4], [520, 88, 1.8],
    [680, 126, 2.0], [830, 96, 2.6], [965, 165, 2.0], [990, 320, 1.7],
    [82, 340, 1.9], [160, 520, 1.5], [955, 580, 2.2], [996, 770, 1.6],
    [96, 820, 2.0], [185, 1020, 1.6], [920, 1030, 2.1], [860, 1140, 1.5],
    [130, 1148, 2.2], [440, 1152, 1.4], [730, 1145, 1.8], [620, 220, 1.4],
  ];

  // Subtle connecting lines
  const links: ReadonlyArray<[number, number]> = [
    [0, 1], [1, 2], [4, 5], [5, 6], [6, 7], [11, 14], [14, 15], [12, 13], [13, 16],
  ];
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1.25;
  for (const [a, b] of links) {
    ctx.beginPath();
    ctx.moveTo(stars[a][0], stars[a][1]);
    ctx.lineTo(stars[b][0], stars[b][1]);
    ctx.stroke();
  }

  for (let i = 0; i < stars.length; i++) {
    const [x, y, r] = stars[i];
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = i % 4 === 0 ? accentHex + 'AA' : 'rgba(255,255,255,0.36)';
    ctx.fill();
  }

  // Subtle corner ticks
  ctx.strokeStyle = accentHex + '55';
  ctx.lineWidth = 2.5;
  const m = 44;
  const t = 28;
  ctx.beginPath();
  ctx.moveTo(m, m + t); ctx.lineTo(m, m); ctx.lineTo(m + t, m);
  ctx.moveTo(width - m - t, m); ctx.lineTo(width - m, m); ctx.lineTo(width - m, m + t);
  ctx.moveTo(m, height - m - t); ctx.lineTo(m, height - m); ctx.lineTo(m + t, height - m);
  ctx.moveTo(width - m - t, height - m); ctx.lineTo(width - m, height - m); ctx.lineTo(width - m, height - m - t);
  ctx.stroke();
  ctx.restore();
}

function drawBadgePill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  fill: string,
  stroke: string,
  textColor: string,
  font: string
): { width: number; height: number } {
  ctx.font = font;
  const padX = 22;
  const pillH = 48;
  let label = text.trim();
  while (label.length > 4 && ctx.measureText(label).width + padX * 2 > maxWidth) {
    label = `${label.slice(0, -2).trimEnd()}…`;
  }
  const textW = ctx.measureText(label).width;
  const pillW = Math.min(maxWidth, Math.ceil(textW + padX * 2));

  drawRoundedRectPath(ctx, x, y, pillW, pillH, 24);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + padX, y + pillH / 2 + 1);
  ctx.textBaseline = 'top';
  return { width: pillW, height: pillH };
}

function resolveDisplayBiteLink(bite: KnowledgeBite, biteUrl?: string): string {
  const biteSlug = getCanonicalBiteSlug(bite);
  if (biteUrl) {
    try {
      const parsed = new URL(biteUrl);
      return `${parsed.host}/knowledge-box/${biteSlug}`;
    } catch {
      return biteUrl.replace(/^https?:\/\//i, '');
    }
  }
  const host =
    typeof window !== 'undefined' && window.location?.host
      ? window.location.host
      : 'scholarreel.org';
  return `${host}/knowledge-box/${biteSlug}`;
}

function drawKnowledgeBiteCardCanvas(
  canvas: HTMLCanvasElement,
  bite: KnowledgeBite,
  biteUrl?: string
): boolean {
  const WIDTH = 1080;
  const HEIGHT = 1350;
  const PAD_X = 88;
  const MAX_TEXT_WIDTH = WIDTH - PAD_X * 2;
  const FOOTER_TOP_Y = 1154;
  const FONT_STACK = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const palette = BITE_THEME_PALETTES[bite.accentTheme] || BITE_THEME_PALETTES['electric-violet'];

  // Rich cosmic gradient background matching bite.accentTheme
  const bgGrad = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  bgGrad.addColorStop(0, '#090C1F');
  bgGrad.addColorStop(0.52, '#101534');
  bgGrad.addColorStop(1, '#080B1A');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Accent radial glows
  const glow1 = ctx.createRadialGradient(930, 150, 40, 930, 150, 700);
  glow1.addColorStop(0, palette.gradientFrom + '70');
  glow1.addColorStop(0.45, palette.gradientVia + '2C');
  glow1.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const glow2 = ctx.createRadialGradient(130, 1180, 30, 130, 1180, 580);
  glow2.addColorStop(0, palette.gradientTo + '4A');
  glow2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Constellation dots & subtle corner ticks
  drawConstellationPattern(ctx, WIDTH, HEIGHT, palette.gradientFrom);

  // Outer frame border
  drawRoundedRectPath(ctx, 44, 44, WIDTH - 88, HEIGHT - 88, 36);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Top bar: vector prism/spark icon + "ScholarReel • Knowledge Box"
  const iconSize = 64;
  drawKnowledgeBiteVectorIcon(ctx, PAD_X + iconSize / 2, 126, iconSize, palette);

  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 30px ${FONT_STACK}`;
  ctx.fillText('ScholarReel • Knowledge Box', PAD_X + iconSize + 20, 96);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = `600 20px ${FONT_STACK}`;
  ctx.fillText('Bite-sized discovery from peer-reviewed research', PAD_X + iconSize + 20, 134);

  // Badge label & Field pills
  let pillX = PAD_X;
  let pillY = 194;
  const badgeText = (bite.badgeLabel || BITE_TYPE_LABELS[bite.biteType] || 'KNOWLEDGE BITE').toUpperCase();
  const badgeRes = drawBadgePill(
    ctx,
    badgeText,
    pillX,
    pillY,
    MAX_TEXT_WIDTH,
    palette.gradientFrom + '44',
    palette.gradientFrom + 'CC',
    '#FFFFFF',
    `800 21px ${FONT_STACK}`
  );
  pillX += badgeRes.width + 14;

  const fieldLabel = [bite.field || 'Research', bite.year ? String(bite.year) : ''].filter(Boolean).join(' • ');
  ctx.font = `700 21px ${FONT_STACK}`;
  const neededFieldW = Math.min(MAX_TEXT_WIDTH, ctx.measureText(fieldLabel).width + 44);
  if (pillX + neededFieldW > WIDTH - PAD_X) {
    pillX = PAD_X;
    pillY += 60;
  }
  drawBadgePill(
    ctx,
    fieldLabel,
    pillX,
    pillY,
    WIDTH - PAD_X - pillX,
    'rgba(255,255,255,0.09)',
    'rgba(255,255,255,0.24)',
    '#E2E8F0',
    `700 21px ${FONT_STACK}`
  );

  // Header divider rule
  const headerRuleY = pillY + 68;
  const ruleGrad = ctx.createLinearGradient(PAD_X, headerRuleY, WIDTH - PAD_X, headerRuleY);
  ruleGrad.addColorStop(0, palette.gradientFrom + 'AA');
  ruleGrad.addColorStop(0.55, palette.gradientTo + '66');
  ruleGrad.addColorStop(1, 'rgba(255,255,255,0.12)');
  ctx.strokeStyle = ruleGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD_X, headerRuleY);
  ctx.lineTo(WIDTH - PAD_X, headerRuleY);
  ctx.stroke();

  // Dynamic text layout (guarantees zero clipping for headline, statHighlight, body, source)
  const contentStartY = headerRuleY + 34;
  const availableHeight = FOOTER_TOP_Y - 30 - contentStartY;

  const layout = computeKnowledgeBiteCanvasLayout(
    bite,
    MAX_TEXT_WIDTH,
    Math.max(360, availableHeight),
    (font, text) => {
      ctx.font = font;
      return ctx.measureText(text).width;
    }
  );

  const extraSpace = Math.max(0, availableHeight - layout.totalHeight);
  let cursorY = contentStartY + Math.min(Math.round(extraSpace * 0.34), 96);

  // Headline
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${layout.headlineFontSize}px ${FONT_STACK}`;
  for (const line of layout.headlineLines) {
    ctx.fillText(line, PAD_X, cursorY);
    cursorY += layout.headlineLineHeight;
  }

  // Optional statHighlight pill-callout
  if (layout.statLines.length > 0) {
    cursorY += Math.round(layout.headlineFontSize * 0.4);
    const statBoxPadY = 14;
    const statBoxPadX = 22;
    const statBoxH = layout.statLines.length * layout.statLineHeight + statBoxPadY * 2;
    drawRoundedRectPath(ctx, PAD_X, cursorY, MAX_TEXT_WIDTH, statBoxH, 20);
    ctx.fillStyle = palette.gradientFrom + '2B';
    ctx.fill();
    ctx.strokeStyle = '#FCD34D88';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#FCD34D';
    ctx.font = `800 ${layout.statFontSize}px ${FONT_STACK}`;
    let sy = cursorY + statBoxPadY;
    for (const line of layout.statLines) {
      ctx.fillText(line, PAD_X + statBoxPadX, sy);
      sy += layout.statLineHeight;
    }
    cursorY += statBoxH + Math.round(layout.statFontSize * 0.55);
  } else {
    cursorY += Math.round(layout.headlineFontSize * 0.45);
  }

  // Body text
  ctx.fillStyle = '#F1F5F9';
  ctx.font = `400 ${layout.bodyFontSize}px ${FONT_STACK}`;
  for (const line of layout.bodyLines) {
    ctx.fillText(line, PAD_X, cursorY);
    cursorY += layout.bodyLineHeight;
  }

  // Source paper metadata
  if (layout.sourceLines.length > 0) {
    cursorY += Math.round(layout.bodyFontSize * 0.75);
    ctx.fillStyle = '#94A3B8';
    ctx.font = `500 ${layout.sourceFontSize}px ${FONT_STACK}`;
    for (const line of layout.sourceLines) {
      ctx.fillText(line, PAD_X, cursorY);
      cursorY += layout.sourceLineHeight;
    }
  }

  // Bottom callout bar stamping the readable direct link
  const barX = PAD_X - 12;
  const barW = MAX_TEXT_WIDTH + 24;
  const barH = 118;
  drawRoundedRectPath(ctx, barX, FOOTER_TOP_Y, barW, barH, 26);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fill();
  ctx.strokeStyle = palette.gradientFrom + 'AA';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Accent vertical strip inside bottom callout bar
  drawRoundedRectPath(ctx, barX + 18, FOOTER_TOP_Y + 20, 8, barH - 40, 4);
  const stripGrad = ctx.createLinearGradient(0, FOOTER_TOP_Y + 20, 0, FOOTER_TOP_Y + barH - 20);
  stripGrad.addColorStop(0, palette.gradientFrom);
  stripGrad.addColorStop(1, palette.gradientTo);
  ctx.fillStyle = stripGrad;
  ctx.fill();

  const textX = barX + 42;
  const barTextMaxW = barW - 64;
  ctx.fillStyle = '#C4B5FD';
  ctx.font = `700 22px ${FONT_STACK}`;
  ctx.fillText('Scan or visit to watch the full animated reel', textX, FOOTER_TOP_Y + 22);

  // Readable direct link (scaled down slightly if slug is very long so it fits on 1 crisp line)
  const displayLink = resolveDisplayBiteLink(bite, biteUrl);
  let linkFontSize = 23;
  ctx.font = `700 ${linkFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  while (linkFontSize > 14 && ctx.measureText(displayLink).width > barTextMaxW) {
    linkFontSize -= 1;
    ctx.font = `700 ${linkFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  }
  const fittedLink =
    ctx.measureText(displayLink).width > barTextMaxW
      ? wrapCanvasLines(displayLink, barTextMaxW, (t) => ctx.measureText(t).width)[0] || displayLink
      : displayLink;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(fittedLink, textX, FOOTER_TOP_Y + 62);

  return true;
}

/**
 * Generates a crisp, untainted 1080×1350 (4:5) PNG File + preview ObjectURL for a Knowledge Bite.
 * Returns `null` if unavailable or if the produced Blob is empty/corrupt (`<= 1000` bytes).
 */
export async function renderKnowledgeBiteCardPng(
  bite: KnowledgeBite,
  biteUrl?: string
): Promise<RenderedKnowledgeBiteCard | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof File === 'undefined') {
    return null;
  }

  const canvas = document.createElement('canvas');
  const drew = drawKnowledgeBiteCardCanvas(canvas, bite, biteUrl);
  if (!drew) return null;

  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob((result) => resolve(result), 'image/png');
    } catch {
      resolve(null);
    }
  });

  if (!blob || blob.size <= 1000) {
    return null;
  }

  const { biteSlug, filename } = buildKnowledgeBiteShareData(
    bite,
    typeof window !== 'undefined' ? window.location.origin : 'https://scholarreel.org'
  );
  const safeFileSlug = buildBiteSlug(biteSlug);
  const file = new File([blob], `${safeFileSlug}-knowledge-bite.png`, {
    type: 'image/png',
    lastModified: Date.now(),
  });
  const previewUrl = URL.createObjectURL(blob);

  return { file, blob, previewUrl, filename };
}

/**
 * Synchronous data-URL variant sharing the exact same pure Canvas 2D renderer.
 */
export function renderKnowledgeBiteCanvasDataUrl(bite: KnowledgeBite, biteUrl?: string): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  if (!drawKnowledgeBiteCardCanvas(canvas, bite, biteUrl)) return null;
  return canvas.toDataURL('image/png');
}

export const CURIOSITY_STORAGE_KEY = 'scholarreel_curiosity_v1';

export interface LocalCuriosityState {
  score: number;
  seenIds: string[];
}

/**
 * Pure Fisher-Yates shuffle returning a new array without mutating the input.
 */
export function shuffleDeck<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

/**
 * Picks a random different index from the deck for "Surprise Me".
 * - Returns -1 if deck is empty.
 * - Returns 0 if deck has only 1 item.
 * - Strongly prefers unseen bites while never returning currentIndex when length > 1.
 */
export function pickSurpriseBiteIndex(
  deck: readonly KnowledgeBite[],
  currentIndex: number,
  seenIds: ReadonlySet<string>,
  rng: () => number = Math.random
): number {
  if (deck.length === 0) return -1;
  if (deck.length === 1) return 0;

  const unseenCandidates: number[] = [];
  const otherCandidates: number[] = [];

  for (let i = 0; i < deck.length; i++) {
    if (i === currentIndex) continue;
    otherCandidates.push(i);
    if (!seenIds.has(deck[i].reelId)) {
      unseenCandidates.push(i);
    }
  }

  const pool = unseenCandidates.length > 0 ? unseenCandidates : otherCandidates;
  const pick = Math.floor(rng() * pool.length);
  return pool[Math.max(0, Math.min(pool.length - 1, pick))];
}

export function readLocalCuriosityState(): LocalCuriosityState {
  if (typeof window === 'undefined') return { score: 0, seenIds: [] };
  try {
    const raw = window.localStorage.getItem(CURIOSITY_STORAGE_KEY);
    if (!raw) return { score: 0, seenIds: [] };
    const parsed = JSON.parse(raw) as Partial<LocalCuriosityState>;
    const score = typeof parsed.score === 'number' && Number.isFinite(parsed.score) && parsed.score >= 0
      ? Math.floor(parsed.score)
      : 0;
    const seenIds = Array.isArray(parsed.seenIds)
      ? Array.from(new Set(parsed.seenIds.filter((x): x is string => typeof x === 'string' && x.length > 0))).slice(-500)
      : [];
    return { score, seenIds };
  } catch {
    return { score: 0, seenIds: [] };
  }
}

export function writeLocalCuriosityState(state: LocalCuriosityState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CURIOSITY_STORAGE_KEY,
      JSON.stringify({
        score: Math.max(0, Math.floor(state.score)),
        seenIds: Array.from(new Set(state.seenIds)).slice(-500),
      })
    );
  } catch {
    // Ignore storage quota/privacy mode failures
  }
}

export const KNOWLEDGE_BITE_BATCH_SIZE = 10;
export const KNOWLEDGE_BITE_PRELOAD_AT = 8;
export const UNSEEN_PRELOAD_THRESHOLD = 3;
export const CATALOG_REFRESH_COOLDOWN_MS = 30_000;

export interface BiteIdentityLike {
  reelId?: string | null;
  id?: string | null;
  biteSlug?: string | null;
  reelSlug?: string | null;
}

/**
 * Returns the canonical trimmed identifier for a Knowledge Bite across all shapes.
 */
export function getBiteKey(bite: BiteIdentityLike | null | undefined): string {
  if (!bite) return '';
  return String(bite.reelId || bite.id || bite.biteSlug || '').trim();
}

/**
 * Returns true if `seenSet` contains ANY trimmed identifier for the bite
 * (`reelId`, `id`, `biteSlug`, or `reelSlug`) so legacy entries never repeat.
 */
export function isBiteSeen(
  bite: BiteIdentityLike | null | undefined,
  seenSet: ReadonlySet<string>
): boolean {
  if (!bite || seenSet.size === 0) return false;
  const candidates = [bite.reelId, bite.id, bite.biteSlug, bite.reelSlug];
  for (const raw of candidates) {
    const val = String(raw || '').trim();
    if (val && seenSet.has(val)) return true;
  }
  return false;
}

/**
 * Counts how many bites in `items` are NOT matched by any key in `seenSet`.
 */
export function countUnseenBites(
  items: readonly BiteIdentityLike[],
  seenSet: ReadonlySet<string>
): number {
  let count = 0;
  for (const item of items) {
    if (getBiteKey(item) && !isBiteSeen(item, seenSet)) {
      count++;
    }
  }
  return count;
}

/**
 * Deduplicates bites by canonical `getBiteKey` while preserving first-seen order.
 */
export function dedupeBitesByReelId<T extends BiteIdentityLike>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = getBiteKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * Splices up to `batchSize` unique items from `pool` that are NOT matched by `excludeIds`.
 * Preserves order of both the taken batch and the untouched remaining pool.
 */
export function takeUnseenBatch<T extends BiteIdentityLike>(
  pool: readonly T[],
  excludeIds: ReadonlySet<string>,
  batchSize: number = KNOWLEDGE_BITE_BATCH_SIZE
): { batch: T[]; remainingPool: T[] } {
  const take = Math.max(0, batchSize);
  const batch: T[] = [];
  const pickedIds = new Set<string>();
  const remainingPool: T[] = [];

  for (const item of pool) {
    const key = getBiteKey(item);
    if (!key) continue;
    if (batch.length < take && !isBiteSeen(item, excludeIds) && !pickedIds.has(key)) {
      batch.push(item);
      pickedIds.add(key);
    } else if (!pickedIds.has(key)) {
      remainingPool.push(item);
    }
  }

  return { batch, remainingPool };
}

/**
 * Returns every unseen candidate in `deck` strictly excluding `currentKey` and any bite matching `blockedIds`.
 */
export function getUnseenCandidatesInDeck<T extends BiteIdentityLike>(
  deck: readonly T[],
  currentKey: string,
  blockedIds: ReadonlySet<string>,
  currentIndex?: number
): Array<{ bite: T; index: number }> {
  const normalizedCurrent = String(currentKey || '').trim();
  const out: Array<{ bite: T; index: number }> = [];
  for (let i = 0; i < deck.length; i++) {
    const bite = deck[i];
    const key = getBiteKey(bite);
    if (!key) continue;
    if (typeof currentIndex === 'number' && i === currentIndex) continue;
    if (normalizedCurrent && key === normalizedCurrent) continue;
    if (isBiteSeen(bite, blockedIds)) continue;
    out.push({ bite, index: i });
  }
  return out;
}

/**
 * Returns true when background preloading of the next 10 unseen bites should start:
 * - Remaining unseen bites in `activeDeck` drops to `<= 3` (after seeing 7 of 10 via any mix of swipes + Surprise Me), OR
 * - `currentIndex >= activeDeck.length - 3`.
 */
export function shouldTriggerBatchPreload(input: {
  activeDeck: readonly BiteIdentityLike[];
  currentIndex: number;
  currentReelId: string;
  blockedIds: ReadonlySet<string>;
  preloadRemainingThreshold?: number;
}): boolean {
  const {
    activeDeck,
    currentIndex,
    currentReelId,
    blockedIds,
    preloadRemainingThreshold = UNSEEN_PRELOAD_THRESHOLD,
  } = input;
  if (activeDeck.length === 0) return false;
  const remainingUnseen = getUnseenCandidatesInDeck(
    activeDeck,
    currentReelId,
    blockedIds,
    currentIndex
  ).length;
  if (remainingUnseen <= preloadRemainingThreshold) return true;
  if (currentIndex >= Math.max(0, activeDeck.length - preloadRemainingThreshold)) return true;
  return false;
}

/**
 * Picks a deterministic-safe random index from a non-empty array (`-1` if empty).
 */
export function pickRandomIndex<T>(items: readonly T[], rng: () => number = Math.random): number {
  if (items.length === 0) return -1;
  const idx = Math.floor(rng() * items.length);
  return Math.max(0, Math.min(items.length - 1, idx));
}

/**
 * Partitions items into unseen vs seen, applies Fisher-Yates shuffle to each partition,
 * and returns unseen items first so every session prioritizes fresh discoveries.
 */
export function prioritizeUnseenAndShuffle<T extends { reelId: string }>(
  items: readonly T[],
  seenIds: ReadonlySet<string>,
  rng: () => number = Math.random
): T[] {
  const unseen: T[] = [];
  const seen: T[] = [];
  for (const item of items) {
    if (seenIds.has(item.reelId)) {
      seen.push(item);
    } else {
      unseen.push(item);
    }
  }
  return [...shuffleDeck(unseen, rng), ...shuffleDeck(seen, rng)];
}

/**
 * Returns true when background preloading of the next 10-bite batch should begin.
 */
export function shouldPreloadNextBatch(
  seenInBatchCount: number,
  batchSize: number = KNOWLEDGE_BITE_BATCH_SIZE,
  preloadThreshold: number = KNOWLEDGE_BITE_PRELOAD_AT
): boolean {
  if (batchSize <= 0) return false;
  const effectiveThreshold = Math.min(batchSize, preloadThreshold);
  return seenInBatchCount >= effectiveThreshold;
}

/**
 * Takes the next batch of up to `batchSize` bites from `remainingPool`.
 * If `remainingPool` has fewer than needed (or is empty), reshuffles `fullPool`
 * (preferring items not already in `excludeIds`) for seamless endless looping.
 */
export function buildNextBatchFromPool(
  remainingPool: readonly KnowledgeBite[],
  fullPool: readonly KnowledgeBite[],
  excludeIds: ReadonlySet<string>,
  batchSize: number = KNOWLEDGE_BITE_BATCH_SIZE,
  rng: () => number = Math.random
): { batch: KnowledgeBite[]; nextRemainingPool: KnowledgeBite[]; wrappedAround: boolean } {
  if (fullPool.length === 0) {
    return { batch: [], nextRemainingPool: [], wrappedAround: false };
  }

  const take = Math.min(batchSize, fullPool.length);
  const picked: KnowledgeBite[] = [];
  const pickedIds = new Set<string>();
  const leftover: KnowledgeBite[] = [];

  for (const item of remainingPool) {
    if (picked.length < take && !excludeIds.has(item.reelId) && !pickedIds.has(item.reelId)) {
      picked.push(item);
      pickedIds.add(item.reelId);
    } else {
      leftover.push(item);
    }
  }

  if (picked.length >= take) {
    return { batch: picked, nextRemainingPool: leftover, wrappedAround: false };
  }

  // Endless loop safety: reshuffle full pool (preferring items not in current batch)
  const freshOthers = shuffleDeck(
    fullPool.filter((b) => !excludeIds.has(b.reelId) && !pickedIds.has(b.reelId)),
    rng
  );
  const freshCurrent = shuffleDeck(
    fullPool.filter((b) => excludeIds.has(b.reelId) && !pickedIds.has(b.reelId)),
    rng
  );
  const refillQueue = [...freshOthers, ...freshCurrent];
  let idx = 0;
  while (picked.length < take && idx < refillQueue.length) {
    picked.push(refillQueue[idx]);
    pickedIds.add(refillQueue[idx].reelId);
    idx++;
  }

  return {
    batch: picked,
    nextRemainingPool: refillQueue.slice(idx),
    wrappedAround: true,
  };
}

export const SWIPE_DISTANCE_PX = 55;
export const SWIPE_VELOCITY_PX_PER_MS = 0.35;
export const SWIPE_TAP_CANCEL_PX = 12;
export const SWIPE_VISUAL_THRESHOLD_PX = 6;

export type SwipeDirectionAction = 'next' | 'prev' | null;

/**
 * Returns true when total drag movement exceeds the tap-vs-swipe threshold.
 */
export function isSwipeMovement(deltaX: number, deltaY: number): boolean {
  return Math.hypot(deltaX, deltaY) > SWIPE_TAP_CANCEL_PX;
}

/**
 * Evaluates a touch/pointer drag delta + duration across horizontal and vertical axes.
 * - Next Bite: swipe Left (dx <= -55 or vx <= -0.35 px/ms) OR Up (dy <= -55 or vy <= -0.35 px/ms)
 * - Previous Bite: swipe Right (dx >= 55 or vx >= 0.35 px/ms) OR Down (dy >= 55 or vy >= 0.35 px/ms)
 * Velocity-only flicks still require exceeding SWIPE_TAP_CANCEL_PX on the dominant axis
 * so tiny micro-taps never trigger accidental navigation.
 */
export function resolveSwipeGesture(
  deltaX: number,
  deltaY: number,
  elapsedMs: number
): SwipeDirectionAction {
  const safeElapsed = Number.isFinite(elapsedMs) && elapsedMs > 0 ? Math.max(elapsedMs, 16) : 1000;
  const velocityX = deltaX / safeElapsed;
  const velocityY = deltaY / safeElapsed;
  const absX = Math.abs(deltaX);
  const absY = Math.abs(deltaY);

  if (absX >= absY) {
    if (
      deltaX <= -SWIPE_DISTANCE_PX ||
      (absX > SWIPE_TAP_CANCEL_PX && velocityX <= -SWIPE_VELOCITY_PX_PER_MS)
    ) {
      return 'next';
    }
    if (
      deltaX >= SWIPE_DISTANCE_PX ||
      (absX > SWIPE_TAP_CANCEL_PX && velocityX >= SWIPE_VELOCITY_PX_PER_MS)
    ) {
      return 'prev';
    }
  } else {
    if (
      deltaY <= -SWIPE_DISTANCE_PX ||
      (absY > SWIPE_TAP_CANCEL_PX && velocityY <= -SWIPE_VELOCITY_PX_PER_MS)
    ) {
      return 'next';
    }
    if (
      deltaY >= SWIPE_DISTANCE_PX ||
      (absY > SWIPE_TAP_CANCEL_PX && velocityY >= SWIPE_VELOCITY_PX_PER_MS)
    ) {
      return 'prev';
    }
  }

  return null;
}
