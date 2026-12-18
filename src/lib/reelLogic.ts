import type {
  AppRoute,
  ExplanationDepth,
  FeedItem,
  Paper,
  Reel,
  ReelChapter,
  ReelScene,
  UserProfile,
} from '../types/scholar.ts';
import { sanitizeSvgCode } from './svgSanitizer.ts';

export const MAX_CUSTOM_KEYWORDS = 5;

/**
 * Normalizes any DOI or identifier into a Firestore-safe document ID
 * matching ^[a-zA-Z0-9_-]+$ with max length 128.
 */
export function toDoiSlug(rawDoi: string): string {
  const cleaned = rawDoi
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const fallback = cleaned.length > 0 ? cleaned : 'paper-item';
  return fallback.slice(0, 128);
}

/**
 * Formats seconds as M:SS with zero-padded seconds.
 */
export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export interface TimelineState {
  sceneIndex: number;
  scene: ReelScene;
  sceneElapsedSec: number;
  sceneProgressPct: number;
  chapterIndex: number;
  chapter: ReelChapter | null;
  totalDurationSec: number;
}

/**
 * Maps an elapsed playback time (in seconds) to the active scene and chapter.
 */
export function resolveTimelineAtSecond(
  reel: Pick<Reel, 'scenes' | 'chapters' | 'totalDurationSec'>,
  elapsedSec: number
): TimelineState {
  const scenes = reel.scenes;
  const computedTotal = scenes.reduce((sum, s) => sum + Math.max(1, s.durationSec), 0);
  const totalDurationSec = computedTotal > 0 ? computedTotal : Math.max(1, reel.totalDurationSec);
  const clamped = Math.max(0, Math.min(elapsedSec, totalDurationSec));

  let cursor = 0;
  let sceneIndex = scenes.length - 1;
  let sceneElapsedSec = 0;

  for (let i = 0; i < scenes.length; i++) {
    const dur = Math.max(1, scenes[i].durationSec);
    if (clamped < cursor + dur || i === scenes.length - 1) {
      sceneIndex = i;
      sceneElapsedSec = Math.min(dur, Math.max(0, clamped - cursor));
      break;
    }
    cursor += dur;
  }

  const activeScene = scenes[sceneIndex];
  const sceneDur = Math.max(1, activeScene.durationSec);
  const sceneProgressPct = Math.min(100, Math.max(0, (sceneElapsedSec / sceneDur) * 100));

  let chapterIndex = 0;
  let activeChapter: ReelChapter | null = reel.chapters[0] ?? null;
  for (let c = 0; c < reel.chapters.length; c++) {
    const ch = reel.chapters[c];
    if (clamped >= ch.startSec && (clamped < ch.endSec || c === reel.chapters.length - 1)) {
      chapterIndex = c;
      activeChapter = ch;
      break;
    }
  }

  return {
    sceneIndex,
    scene: activeScene,
    sceneElapsedSec,
    sceneProgressPct,
    chapterIndex,
    chapter: activeChapter,
    totalDurationSec,
  };
}

/**
 * Returns the starting timestamp in seconds for scene at `index`.
 */
export function getSceneStartSecond(scenes: ReelScene[], index: number): number {
  const bounded = Math.max(0, Math.min(index, scenes.length - 1));
  let total = 0;
  for (let i = 0; i < bounded; i++) {
    total += Math.max(1, scenes[i].durationSec);
  }
  return total;
}

export interface FeedFilterOptions {
  tab: 'for_you' | 'explore' | 'saved';
  domainFilter: string;
  searchQuery: string;
  preprintFilter: 'all' | 'peer_reviewed' | 'preprint';
  interests: string[];
  savedIds: string[];
  watchedIds?: string[];
}

export const TOPIC_GEN_COOLDOWN_MS = 60 * 60 * 1000;

/**
 * Checks the 1-reel-per-hour per-user topic generation rate limit.
 */
export function canGenerateTopicNow(
  lastGeneratedAtMs: number | null | undefined,
  nowMs = Date.now()
): { allowed: boolean; remainingMinutes: number } {
  if (!lastGeneratedAtMs || !Number.isFinite(lastGeneratedAtMs)) {
    return { allowed: true, remainingMinutes: 0 };
  }
  const elapsed = nowMs - lastGeneratedAtMs;
  if (elapsed >= TOPIC_GEN_COOLDOWN_MS) {
    return { allowed: true, remainingMinutes: 0 };
  }
  return {
    allowed: false,
    remainingMinutes: Math.max(1, Math.ceil((TOPIC_GEN_COOLDOWN_MS - elapsed) / 60_000)),
  };
}

/**
 * Scores a feed item for personalized discovery using weighted criteria:
 * 60% interest/domain/topic match + 25% trendScore + 15% unwatched serendipity.
 */
export function scoreInterestMatch(
  item: FeedItem,
  interests: string[],
  watchedIds: string[] = []
): number {
  const lowered = interests.map((s) => s.toLowerCase().trim()).filter(Boolean);
  let interestPoints = 0;

  if (lowered.length > 0) {
    const domainLower = item.paper.domain.toLowerCase();
    const fieldLower = item.paper.field.toLowerCase();
    const topicsLower = item.paper.topics.map((t) => t.toLowerCase());
    const haystack = [
      domainLower,
      fieldLower,
      item.paper.title,
      ...item.paper.topics,
      item.reel.hookLine,
    ]
      .join(' ')
      .toLowerCase();

    for (const term of lowered) {
      if (domainLower === term || fieldLower === term) {
        interestPoints += 100;
      } else if (topicsLower.some((t) => t.includes(term) || term.includes(t))) {
        interestPoints += 85;
      } else if (haystack.includes(term)) {
        interestPoints += 75;
      }
    }
    interestPoints = Math.min(100, interestPoints);
  } else {
    interestPoints = 50;
  }

  const trendComponent = Math.min(100, Math.max(0, Number(item.paper.trendScore) || 0));
  const isUnwatched = !watchedIds.includes(item.paper.id);
  // Give unwatched items full serendipity score + slight deterministic diversity tie-break
  const hashBias =
    (item.paper.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % 7) * 0.5;
  const serendipityComponent = isUnwatched ? 100 - hashBias : 15;

  return Number(
    (0.6 * interestPoints + 0.25 * trendComponent + 0.15 * serendipityComponent).toFixed(2)
  );
}

/**
 * Filters and sorts feed items deterministically based on tab, filters, and interests.
 */
export function filterAndRankFeed(items: FeedItem[], opts: FeedFilterOptions): FeedItem[] {
  const q = opts.searchQuery.trim().toLowerCase();
  const watchedIds = opts.watchedIds ?? [];

  const filtered = items.filter((item) => {
    if (opts.tab === 'saved' && !opts.savedIds.includes(item.paper.id)) {
      return false;
    }
    if (opts.domainFilter !== 'All' && item.paper.domain !== opts.domainFilter) {
      return false;
    }
    if (opts.preprintFilter === 'peer_reviewed' && item.paper.isPreprint) {
      return false;
    }
    if (opts.preprintFilter === 'preprint' && !item.paper.isPreprint) {
      return false;
    }
    if (q) {
      const searchable = [
        item.paper.title,
        item.paper.venue,
        item.paper.domain,
        item.paper.doi,
        item.paper.authors.join(' '),
        item.paper.topics.join(' '),
        item.reel.hookLine,
      ]
        .join(' ')
        .toLowerCase();
      if (!searchable.includes(q)) return false;
    }
    return true;
  });

  if (opts.tab === 'for_you') {
    return [...filtered].sort(
      (a, b) =>
        scoreInterestMatch(b, opts.interests, watchedIds) -
        scoreInterestMatch(a, opts.interests, watchedIds)
    );
  }

  return [...filtered].sort((a, b) => b.paper.trendScore - a.paper.trendScore);
}

/**
 * Validates onboarding / preference inputs and returns sanitized values or an error message.
 */
export function validatePreferencesInput(params: {
  selectedFields: string[];
  customKeywords: string[];
  defaultDepth: ExplanationDepth;
}): { ok: true; interests: string[]; defaultDepth: ExplanationDepth } | { ok: false; error: string } {
  const fields = Array.from(new Set(params.selectedFields.map((s) => s.trim()).filter(Boolean)));
  const keywords = Array.from(
    new Set(params.customKeywords.map((s) => s.trim().slice(0, 40)).filter(Boolean))
  );

  if (fields.length === 0) {
    return { ok: false, error: 'Select at least one research field to personalize your feed.' };
  }
  if (keywords.length > MAX_CUSTOM_KEYWORDS) {
    return { ok: false, error: `You can add at most ${MAX_CUSTOM_KEYWORDS} custom keywords.` };
  }
  const interests = [...fields, ...keywords].slice(0, 30);
  return { ok: true, interests, defaultDepth: params.defaultDepth };
}

/**
 * Splits a user's stored `interests` array back into standard fields and custom keywords.
 */
export function splitInterests(
  interests: string[],
  knownFields: readonly string[]
): { fields: string[]; keywords: string[] } {
  const knownSet = new Set(knownFields);
  const fields: string[] = [];
  const keywords: string[] = [];
  for (const item of interests) {
    if (knownSet.has(item)) {
      fields.push(item);
    } else if (keywords.length < MAX_CUSTOM_KEYWORDS && item.trim()) {
      keywords.push(item.trim());
    }
  }
  return { fields, keywords };
}

/**
 * Sanitizes Paper & Reel payloads to enforce firebase-blueprint.json boundary limits
 * before writing to Firestore.
 */
export function sanitizePaperForFirestore(paper: Paper): Omit<Paper, 'id'> {
  return {
    doi: paper.doi.slice(0, 160),
    title: paper.title.slice(0, 400),
    authors: paper.authors.slice(0, 40).map((a) => a.slice(0, 120)),
    year: Math.min(2100, Math.max(1900, Math.round(paper.year))),
    publishedAt: paper.publishedAt.slice(0, 64),
    venue: paper.venue.slice(0, 200),
    isPreprint: Boolean(paper.isPreprint),
    openAccessLicense: paper.openAccessLicense.slice(0, 64),
    domain: paper.domain.slice(0, 100),
    field: paper.field.slice(0, 100),
    topics: paper.topics.slice(0, 25).map((t) => t.slice(0, 80)),
    citations: Math.max(0, Math.round(paper.citations)),
    trendScore: Math.max(0, Number(paper.trendScore) || 0),
    sourceUrl: paper.sourceUrl.slice(0, 500),
    pdfUrl: paper.pdfUrl.slice(0, 500),
    status: paper.status === 'draft' ? 'draft' : 'published',
    createdAt: paper.createdAt,
  };
}

export function sanitizeReelForFirestore(reel: Reel): Omit<Reel, 'id'> {
  return {
    paperId: toDoiSlug(reel.paperId),
    title: reel.title.slice(0, 400),
    hookLine: reel.hookLine.slice(0, 300),
    totalDurationSec: Math.min(600, Math.max(30, Math.round(reel.totalDurationSec))),
    chapters: reel.chapters.slice(0, 20),
    scenes: reel.scenes.slice(0, 30).map((scene) => ({
      ...scene,
      svgCode: sanitizeSvgCode(scene.svgCode || ''),
    })),
    summaries: {
      eli5: reel.summaries.eli5.slice(0, 4000),
      practitioner: reel.summaries.practitioner.slice(0, 4000),
      scholarly: reel.summaries.scholarly.slice(0, 4000),
    },
    glossary: reel.glossary.slice(0, 40),
    bibtex: reel.bibtex.slice(0, 4000),
    factCheckScore: Math.min(100, Math.max(0, Number(reel.factCheckScore) || 0)),
    flaggedCount: Math.max(0, Math.round(reel.flaggedCount)),
    viewCount: Math.max(0, Math.round(reel.viewCount)),
    publishedAt: reel.publishedAt.slice(0, 64),
  };
}

export function buildDefaultUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
}): Omit<UserProfile, 'uid'> {
  return {
    email: params.email.slice(0, 254),
    displayName: (params.displayName || 'Researcher').slice(0, 120),
    interests: ['AI & ML', 'Clean Energy & Batteries'],
    defaultDepth: 'practitioner',
    savedIds: [],
    likedIds: [],
    watchedIds: [],
    isAdmin: false,
  };
}

/**
 * Parses browser pathname into a strongly-typed AppRoute.
 */
export function parseAppRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/feed') {
    return { view: 'feed' };
  }
  if (clean === '/explore') {
    return { view: 'explore' };
  }
  if (clean === '/library' || clean === '/saved') {
    return { view: 'library' };
  }
  if (clean === '/admin') {
    return { view: 'admin' };
  }
  if (clean.startsWith('/reel/')) {
    const rawId = clean.slice('/reel/'.length).trim();
    if (rawId) {
      return { view: 'reel', paperId: decodeURIComponent(rawId) };
    }
  }
  return { view: 'feed' };
}

export function buildRoutePath(route: AppRoute): string {
  switch (route.view) {
    case 'feed':
      return '/feed';
    case 'explore':
      return '/explore';
    case 'library':
      return '/library';
    case 'admin':
      return '/admin';
    case 'reel':
      return `/reel/${encodeURIComponent(route.paperId)}`;
  }
}

/**
 * Splits a scene narration into rhythmic subtitle phrases for synced highlighting.
 */
export function splitNarrationPhrases(narration: string): string[] {
  const trimmed = narration.trim();
  if (!trimmed) return [];

  const sentences = trimmed
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const phrases: string[] = [];
  for (const sentence of sentences) {
    const words = sentence.split(/\s+/);
    if (words.length <= 14) {
      phrases.push(sentence);
      continue;
    }
    // Split long sentences at natural comma/semicolon/em-dash pauses, or mid-point
    const clauses = sentence
      .split(/(?<=[,;—])\s+/)
      .map((c) => c.trim())
      .filter(Boolean);
    if (clauses.length > 1) {
      for (const clause of clauses) {
        phrases.push(clause);
      }
    } else {
      const mid = Math.ceil(words.length / 2);
      phrases.push(words.slice(0, mid).join(' '));
      phrases.push(words.slice(mid).join(' '));
    }
  }

  return phrases.length > 0 ? phrases : [trimmed];
}

export function resolveSubtitleState(
  narration: string,
  sceneProgressPct: number
): { phrases: string[]; activeIndex: number } {
  const phrases = splitNarrationPhrases(narration);
  if (phrases.length === 0) return { phrases: [], activeIndex: 0 };
  const clamped = Math.min(99.99, Math.max(0, sceneProgressPct));
  const activeIndex = Math.min(
    phrases.length - 1,
    Math.floor((clamped / 100) * phrases.length)
  );
  return { phrases, activeIndex };
}

/**
 * Formats an APA 7th-edition citation string from Paper metadata.
 */
export function formatApaCitation(paper: Paper): string {
  const authors = paper.authors.length
    ? paper.authors.slice(0, 5).join(', ')
    : 'ScholarReel Contributors';
  const doiPart = paper.doi.startsWith('http')
    ? paper.doi
    : `https://doi.org/${paper.doi}`;
  return `${authors} (${paper.year}). ${paper.title}. ${paper.venue}. ${doiPart}`;
}

/**
 * Deterministic IndexedDB cache key for a scene's TTS audio clip.
 */
export function buildTtsCacheKey(reelId: string, sceneId: string): string {
  return `${reelId}::${sceneId}`;
}

