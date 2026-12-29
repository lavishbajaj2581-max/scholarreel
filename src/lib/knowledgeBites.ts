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

/**
 * Generates a clean 1080x1080 PNG share card for a Knowledge Bite using Canvas 2D
 * so visitors can save and share bite-sized insights anywhere.
 */
export function renderKnowledgeBiteCanvasDataUrl(bite: KnowledgeBite): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const palette = BITE_THEME_PALETTES[bite.accentTheme] || BITE_THEME_PALETTES['electric-violet'];

  // Background
  ctx.fillStyle = '#12152E';
  ctx.fillRect(0, 0, 1080, 1080);

  // Subtle crystalline corner glow
  const glow = ctx.createRadialGradient(920, 160, 40, 920, 160, 620);
  glow.addColorStop(0, palette.gradientFrom + '55');
  glow.addColorStop(0.5, palette.gradientTo + '22');
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 1080);

  const glow2 = ctx.createRadialGradient(140, 960, 20, 140, 960, 520);
  glow2.addColorStop(0, '#F59E0B30');
  glow2.addColorStop(1, 'transparent');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, 1080, 1080);

  // Border frame
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.strokeRect(56, 56, 968, 968);

  // Brand top row
  ctx.fillStyle = '#A5B4FC';
  ctx.font = '700 28px system-ui, -apple-system, sans-serif';
  ctx.fillText('SCHOLARREEL · KNOWLEDGE BOX', 100, 134);

  // Kicker metadata
  ctx.fillStyle = palette.gradientTo;
  ctx.font = '700 26px system-ui, -apple-system, sans-serif';
  const metaLine = [bite.badgeLabel, bite.field, bite.year ? String(bite.year) : '']
    .filter(Boolean)
    .join('  ·  ');
  ctx.fillText(metaLine, 100, 232);

  // Word-wrap helper
  const drawWrapped = (
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    lineHeight: number,
    maxLines: number
  ): number => {
    const words = text.split(/\s+/).filter(Boolean);
    let line = '';
    let curY = y;
    let lines = 0;
    for (let i = 0; i < words.length; i++) {
      const test = line ? `${line} ${words[i]}` : words[i];
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, curY);
        lines++;
        if (lines >= maxLines) return curY + lineHeight;
        line = words[i];
        curY += lineHeight;
      } else {
        line = test;
      }
    }
    if (line && lines < maxLines) {
      ctx.fillText(line, x, curY);
      curY += lineHeight;
    }
    return curY;
  };

  // Headline
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 58px system-ui, -apple-system, sans-serif';
  let cursorY = drawWrapped(bite.headline, 100, 320, 880, 72, 4);

  // Optional stat highlight
  if (bite.statHighlight) {
    cursorY += 24;
    ctx.fillStyle = '#FCD34D';
    ctx.font = '800 44px system-ui, -apple-system, sans-serif';
    ctx.fillText(bite.statHighlight, 100, cursorY);
    cursorY += 54;
  } else {
    cursorY += 20;
  }

  // Body
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = '400 32px system-ui, -apple-system, sans-serif';
  drawWrapped(bite.body, 100, cursorY + 24, 880, 48, 6);

  // Footer source paper
  ctx.fillStyle = 'rgba(255,255,255,0.48)';
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  const sourceTitle = bite.paperTitle ? `Source: ${bite.paperTitle}` : 'scholarreel.org';
  drawWrapped(sourceTitle, 100, 916, 880, 30, 2);

  ctx.fillStyle = '#A5B4FC';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(bite.curiosityPrompt, 100, 990);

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


