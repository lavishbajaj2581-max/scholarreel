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
import {
  expandDomainOrFieldMatchTerms,
  OPENALEX_26_FIELDS,
  OPENALEX_DOMAINS,
  resolveOpenAlexDomain,
  type OpenAlexDomainName,
} from '../data/openalexTaxonomy.ts';
import { sanitizeSvgCode } from './svgSanitizer.ts';

export const MAX_CUSTOM_KEYWORDS = 5;

/**
 * Normalizes any DOI or identifier into a Firestore-safe document ID
 * matching ^[a-zA-Z0-9_-]+$ with max length 128. Never falls back to a fixed colliding ID.
 */
export function toDoiSlug(rawDoi: string, fallbackSeed?: string): string {
  const cleaned = String(rawDoi || '')
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (cleaned.length > 0) {
    return cleaned.slice(0, 128);
  }
  const seed = String(fallbackSeed || '').trim();
  if (seed) {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const seedSlug = seed
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 96);
    const suffix = (hash >>> 0).toString(36);
    return `${seedSlug || 'paper'}-${suffix}`.slice(0, 128);
  }
  return `paper-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`.slice(0, 128);
}

export function resolveUniquePaperSlug(paper: Pick<Paper, 'doi' | 'id' | 'title'>): string {
  if (paper.doi && paper.doi.trim()) {
    return toDoiSlug(paper.doi, paper.title);
  }
  if (paper.id && paper.id.trim()) {
    return toDoiSlug(paper.id, paper.title);
  }
  return toDoiSlug('', paper.title);
}

/**
 * Converts a Firestore Timestamp, {seconds, nanoseconds}, Date, number, or ISO string
 * into epoch milliseconds (or 0 if missing/invalid).
 */
export function parseFirestoreTimestampMs(val: unknown): number {
  if (val == null) return 0;
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val <= 0) return 0;
    return val < 1e11 ? val * 1000 : val;
  }
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof val === 'object') {
    const obj = val as {
      toMillis?: () => number;
      toDate?: () => Date;
      seconds?: number;
      nanoseconds?: number;
    };
    if (typeof obj.toMillis === 'function') {
      try {
        const ms = obj.toMillis();
        return Number.isFinite(ms) ? ms : 0;
      } catch {
        // Fallback to seconds if toMillis throws
      }
    }
    if (typeof obj.toDate === 'function') {
      try {
        const ms = obj.toDate().getTime();
        return Number.isFinite(ms) ? ms : 0;
      } catch {
        // Fallback to seconds
      }
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      const nanoMs =
        typeof obj.nanoseconds === 'number' && Number.isFinite(obj.nanoseconds)
          ? Math.floor(obj.nanoseconds / 1_000_000)
          : 0;
      return obj.seconds * 1000 + nanoMs;
    }
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return 0;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

export function getFeedItemPublishedMs(item: FeedItem): number {
  if (typeof item.reel.publishedAtMs === 'number' && Number.isFinite(item.reel.publishedAtMs) && item.reel.publishedAtMs > 0) {
    return item.reel.publishedAtMs;
  }
  return (
    parseFirestoreTimestampMs(item.reel.publishedAt) ||
    parseFirestoreTimestampMs(item.reel.createdAt) ||
    parseFirestoreTimestampMs(item.paper.createdAt) ||
    parseFirestoreTimestampMs(item.paper.publishedAt) ||
    0
  );
}

export function sortFeedItemsNewestFirst(items: FeedItem[]): FeedItem[] {
  return [...items].sort((a, b) => {
    const diff = getFeedItemPublishedMs(b) - getFeedItemPublishedMs(a);
    if (diff !== 0) return diff;
    const trendDiff = (Number(b.paper.trendScore) || 0) - (Number(a.paper.trendScore) || 0);
    if (trendDiff !== 0) return trendDiff;
    return a.paper.id.localeCompare(b.paper.id);
  });
}

export function mergeFeedCatalog(params: {
  firestoreItems: FeedItem[];
  sessionItems?: FeedItem[];
  starterItems?: FeedItem[];
  deletedIds?: Iterable<string>;
}): FeedItem[] {
  const deleted = new Set(params.deletedIds ?? []);
  const bySlug = new Map<string, FeedItem>();

  const insertAll = (list: FeedItem[] | undefined) => {
    if (!list) return;
    for (const item of list) {
      const slug = resolveUniquePaperSlug(item.paper);
      if (deleted.has(slug) || deleted.has(item.paper.id)) continue;
      bySlug.set(slug, item);
    }
  };

  // Starter items go first so session & Firestore items override same-DOI docs without losing anything else
  insertAll(params.starterItems);
  insertAll(params.sessionItems);
  insertAll(params.firestoreItems);

  return sortFeedItemsNewestFirst(Array.from(bySlug.values()));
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
  sortBy?: 'newest' | 'for_you' | 'trend';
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
      const expanded = expandDomainOrFieldMatchTerms(term);
      if (domainLower === term || fieldLower === term) {
        interestPoints += 100;
      } else if (
        expanded.some((alias) => domainLower === alias || fieldLower === alias) ||
        (OPENALEX_DOMAINS.some((d) => d.toLowerCase() === term) &&
          (resolveOpenAlexDomain(item.paper.domain).toLowerCase() === term ||
            resolveOpenAlexDomain(item.paper.field).toLowerCase() === term))
      ) {
        interestPoints += 95;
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

export interface DynamicFieldChip {
  label: string;
  kind: 'domain' | 'field' | 'topic';
  parentDomain: OpenAlexDomainName;
  count: number;
  fromFirestore: boolean;
}

export function doesFeedItemMatchFilter(item: FeedItem, filterValue: string): boolean {
  const clean = filterValue.trim();
  if (!clean || clean === 'All') return true;
  const lower = clean.toLowerCase();

  const itemDomainsAndFields = [
    item.paper.domain,
    item.paper.field,
    item.reel.domain ?? '',
    item.reel.field ?? '',
  ]
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);

  const itemTopics = Array.from(
    new Set([...(item.paper.topics ?? []), ...(item.reel.topics ?? [])])
  )
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  if (itemDomainsAndFields.includes(lower) || itemTopics.includes(lower)) {
    return true;
  }

  const expanded = expandDomainOrFieldMatchTerms(clean);
  if (
    expanded.some(
      (alias) => itemDomainsAndFields.includes(alias) || itemTopics.includes(alias)
    )
  ) {
    return true;
  }

  const matchingDomain = OPENALEX_DOMAINS.find((d) => d.toLowerCase() === lower);
  if (matchingDomain) {
    return (
      resolveOpenAlexDomain(item.paper.domain) === matchingDomain ||
      resolveOpenAlexDomain(item.paper.field) === matchingDomain ||
      (item.reel.domain ? resolveOpenAlexDomain(item.reel.domain) === matchingDomain : false) ||
      (item.reel.field ? resolveOpenAlexDomain(item.reel.field) === matchingDomain : false)
    );
  }

  return false;
}

/**
 * Dynamically builds filter chips from:
 * 1) The official 4 OpenAlex Domains and 26 OpenAlex Fields, AND
 * 2) Every distinct `field`, `domain`, and `topics` value present in published Firestore `reels`.
 */
export function buildDynamicFieldFilters(items: FeedItem[]): {
  domainCounts: Record<OpenAlexDomainName, number>;
  chips: DynamicFieldChip[];
} {
  const domainCounts: Record<OpenAlexDomainName, number> = {
    'Life Sciences': 0,
    'Social Sciences': 0,
    'Physical Sciences': 0,
    'Health Sciences': 0,
  };

  const firestoreLabels = new Map<string, { label: string; kind: 'domain' | 'field' | 'topic' }>();

  for (const item of items) {
    const resolvedDom = resolveOpenAlexDomain(
      item.reel.domain || item.paper.domain || item.reel.field || item.paper.field
    );
    domainCounts[resolvedDom] += 1;

    const domVal = (item.reel.domain || item.paper.domain || '').trim();
    const fieldVal = (item.reel.field || item.paper.field || '').trim();
    const topicVals =
      item.reel.topics && item.reel.topics.length > 0 ? item.reel.topics : item.paper.topics;

    if (domVal && !firestoreLabels.has(domVal.toLowerCase())) {
      firestoreLabels.set(domVal.toLowerCase(), { label: domVal, kind: 'domain' });
    }
    if (fieldVal && !firestoreLabels.has(fieldVal.toLowerCase())) {
      firestoreLabels.set(fieldVal.toLowerCase(), { label: fieldVal, kind: 'field' });
    }
    for (const topic of topicVals ?? []) {
      const clean = topic.trim();
      if (clean && !firestoreLabels.has(clean.toLowerCase())) {
        firestoreLabels.set(clean.toLowerCase(), { label: clean, kind: 'topic' });
      }
    }
  }

  const seen = new Set<string>();
  const chips: DynamicFieldChip[] = [];

  const pushChip = (
    label: string,
    kind: 'domain' | 'field' | 'topic',
    fromFirestore: boolean
  ) => {
    const key = label.trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    const count = items.filter((item) => doesFeedItemMatchFilter(item, label)).length;
    chips.push({
      label: label.trim(),
      kind,
      parentDomain: resolveOpenAlexDomain(label),
      count,
      fromFirestore,
    });
  };

  // 1. Official 26 OpenAlex fields
  for (const field of OPENALEX_26_FIELDS) {
    const fsHit = firestoreLabels.has(field.toLowerCase());
    pushChip(field, 'field', fsHit);
  }

  // 2. Distinct domain / field / topics present in published Firestore reels
  for (const entry of firestoreLabels.values()) {
    // Skip top-level 4 domain names here since they are rendered in the dedicated 4-domain bar
    if (OPENALEX_DOMAINS.some((d) => d.toLowerCase() === entry.label.toLowerCase())) {
      continue;
    }
    pushChip(entry.label, entry.kind, true);
  }

  // Order chips with active Firestore matches first, then alphabetical/official 26 order
  chips.sort((a, b) => {
    if ((b.count > 0 ? 1 : 0) !== (a.count > 0 ? 1 : 0)) {
      return (b.count > 0 ? 1 : 0) - (a.count > 0 ? 1 : 0);
    }
    if (a.count !== b.count) return b.count - a.count;
    return 0;
  });

  return { domainCounts, chips };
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
    if (opts.domainFilter !== 'All' && !doesFeedItemMatchFilter(item, opts.domainFilter)) {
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
        item.paper.field,
        item.reel.domain ?? '',
        item.reel.field ?? '',
        item.paper.doi,
        item.paper.authors.join(' '),
        item.paper.topics.join(' '),
        (item.reel.topics ?? []).join(' '),
        item.reel.hookLine,
      ]
        .join(' ')
        .toLowerCase();
      if (!searchable.includes(q)) return false;
    }
    return true;
  });

  const effectiveSort =
    opts.sortBy ?? (opts.tab === 'for_you' ? 'for_you' : 'trend');

  if (effectiveSort === 'newest') {
    return sortFeedItemsNewestFirst(filtered);
  }

  if (effectiveSort === 'for_you') {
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
const ALLOWED_CREATED_SOURCES = new Set(['user', 'admin', 'bot', 'agent', 'seed']);

export function sanitizePaperForFirestore(paper: Paper): Omit<Paper, 'id'> {
  const safePublishedAt =
    typeof paper.publishedAt === 'string'
      ? paper.publishedAt.slice(0, 64)
      : paper.publishedAt && typeof paper.publishedAt === 'object'
        ? paper.publishedAt
        : new Date().toISOString().slice(0, 10);

  const createdByUid = (paper.createdByUid ?? '').trim().slice(0, 128);
  const createdByName = (paper.createdByName ?? '').trim().slice(0, 120);
  const createdSource =
    paper.createdSource && ALLOWED_CREATED_SOURCES.has(paper.createdSource)
      ? paper.createdSource
      : undefined;

  return {
    doi: paper.doi.slice(0, 160),
    title: paper.title.slice(0, 400),
    authors: paper.authors.slice(0, 40).map((a) => a.slice(0, 120)),
    year: Math.min(2100, Math.max(1900, Math.round(paper.year))),
    publishedAt: safePublishedAt as string,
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
    ...(createdByUid ? { createdByUid } : {}),
    ...(createdByName ? { createdByName } : {}),
    ...(createdSource ? { createdSource } : {}),
  };
}

export function sanitizeReelForFirestore(
  reel: Reel,
  paperMeta?: Pick<
    Paper,
    'status' | 'domain' | 'field' | 'topics' | 'createdByUid' | 'createdByName' | 'createdSource'
  >
): Omit<Reel, 'id' | 'publishedAtMs'> {
  const status = (reel.status ?? paperMeta?.status) === 'draft' ? 'draft' : 'published';
  const domain = (reel.domain ?? paperMeta?.domain ?? '').trim().slice(0, 100);
  const field = (reel.field ?? paperMeta?.field ?? '').trim().slice(0, 100);
  const topics = (reel.topics ?? paperMeta?.topics ?? [])
    .map((t) => t.trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 25);

  const createdByUid = (reel.createdByUid ?? paperMeta?.createdByUid ?? '').trim().slice(0, 128);
  const createdByName = (reel.createdByName ?? paperMeta?.createdByName ?? '').trim().slice(0, 120);
  const rawSource = reel.createdSource ?? paperMeta?.createdSource;
  const createdSource =
    rawSource && ALLOWED_CREATED_SOURCES.has(rawSource) ? rawSource : undefined;

  const safePublishedAt =
    typeof reel.publishedAt === 'string'
      ? reel.publishedAt.trim().slice(0, 64) || new Date().toISOString()
      : reel.publishedAt && typeof reel.publishedAt === 'object'
        ? reel.publishedAt
        : new Date().toISOString();

  const safeAudioUrl =
    typeof reel.audioUrl === 'string' && /^https?:\/\//i.test(reel.audioUrl.trim())
      ? reel.audioUrl.trim().slice(0, 2048)
      : '';
  const safeAudioDurationSec =
    typeof reel.audioDurationSec === 'number' &&
    Number.isFinite(reel.audioDurationSec) &&
    reel.audioDurationSec > 0
      ? Number(Math.min(1800, reel.audioDurationSec).toFixed(2))
      : undefined;
  const safeAudioModel =
    typeof reel.audioModel === 'string' && reel.audioModel.trim()
      ? reel.audioModel.trim().slice(0, 80)
      : '';
  const safeSceneTimings = Array.isArray(reel.sceneTimings)
    ? reel.sceneTimings
        .slice(0, 40)
        .filter(
          (t) =>
            t &&
            typeof t.sceneId === 'string' &&
            t.sceneId.trim().length > 0 &&
            Number.isFinite(t.startSec) &&
            Number.isFinite(t.endSec) &&
            t.startSec >= 0 &&
            t.endSec >= t.startSec
        )
        .map((t) => ({
          sceneId: t.sceneId.trim().slice(0, 80),
          startSec: Number(t.startSec.toFixed(2)),
          endSec: Number(t.endSec.toFixed(2)),
        }))
    : [];

  return {
    paperId: toDoiSlug(reel.paperId, reel.title),
    title: reel.title.slice(0, 400),
    hookLine: reel.hookLine.slice(0, 300),
    totalDurationSec: Math.min(600, Math.max(30, Math.round(reel.totalDurationSec))),
    chapters: reel.chapters.slice(0, 20),
    scenes: reel.scenes.slice(0, 30).map((scene) => ({
      ...scene,
      svgCode: sanitizeSvgCode(scene.svgCode || ''),
    })),
    ...(safeAudioUrl ? { audioUrl: safeAudioUrl } : {}),
    ...(safeAudioDurationSec !== undefined ? { audioDurationSec: safeAudioDurationSec } : {}),
    ...(safeAudioModel ? { audioModel: safeAudioModel } : {}),
    ...(safeSceneTimings.length > 0 ? { sceneTimings: safeSceneTimings } : {}),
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
    likeCount: Math.max(0, Math.round(Number(reel.likeCount) || 0)),
    saveCount: Math.max(0, Math.round(Number(reel.saveCount) || 0)),
    commentCount: Math.max(0, Math.round(Number(reel.commentCount) || 0)),
    publishedAt: safePublishedAt as string,
    ...(reel.createdAt !== undefined ? { createdAt: reel.createdAt } : {}),
    status,
    ...(domain ? { domain } : {}),
    ...(field ? { field } : {}),
    ...(topics.length > 0 ? { topics } : {}),
    ...(createdByUid ? { createdByUid } : {}),
    ...(createdByName ? { createdByName } : {}),
    ...(createdSource ? { createdSource } : {}),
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
    interests: [],
    defaultDepth: 'practitioner',
    savedIds: [],
    likedIds: [],
    watchedIds: [],
    generatedIds: [],
    isAdmin: false,
  };
}

/**
 * Parses browser pathname into a strongly-typed AppRoute.
 */
export function parseAppRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/') {
    return { view: 'home' };
  }
  if (clean === '/knowledge-box' || clean === '/bites') {
    return { view: 'knowledge-box' };
  }
  if (clean.startsWith('/knowledge-box/')) {
    const rawSlug = clean.slice('/knowledge-box/'.length).trim();
    if (rawSlug) {
      try {
        return { view: 'knowledge-box', biteSlug: decodeURIComponent(rawSlug) };
      } catch {
        return { view: 'knowledge-box', biteSlug: rawSlug };
      }
    }
    return { view: 'knowledge-box' };
  }
  if (clean.startsWith('/bites/')) {
    const rawSlug = clean.slice('/bites/'.length).trim();
    if (rawSlug) {
      try {
        return { view: 'knowledge-box', biteSlug: decodeURIComponent(rawSlug) };
      } catch {
        return { view: 'knowledge-box', biteSlug: rawSlug };
      }
    }
    return { view: 'knowledge-box' };
  }
  if (clean === '/how-it-works') {
    return { view: 'how-it-works' };
  }
  if (clean === '/feed') {
    return { view: 'feed' };
  }
  if (clean === '/explore' || clean === '/interests' || clean.startsWith('/interests/')) {
    return { view: 'explore' };
  }
  if (clean === '/library' || clean === '/saved') {
    return { view: 'library' };
  }
  if (clean === '/radar' || clean === '/settings' || clean.startsWith('/settings/')) {
    return { view: 'radar' };
  }
  if (clean === '/admin') {
    return { view: 'admin' };
  }
  if (clean.startsWith('/field/')) {
    const rawFieldSlug = clean.slice('/field/'.length).trim();
    if (rawFieldSlug) {
      return { view: 'field', fieldSlug: decodeURIComponent(rawFieldSlug) };
    }
  }
  if (clean.startsWith('/reel/')) {
    const rawId = clean.slice('/reel/'.length).trim();
    if (rawId) {
      return { view: 'reel', paperId: decodeURIComponent(rawId) };
    }
  }
  return { view: 'home' };
}

export function buildRoutePath(route: AppRoute): string {
  switch (route.view) {
    case 'home':
      return '/';
    case 'knowledge-box':
      return route.biteSlug
        ? `/knowledge-box/${encodeURIComponent(route.biteSlug)}`
        : '/knowledge-box';
    case 'how-it-works':
      return '/how-it-works';
    case 'feed':
      return '/feed';
    case 'explore':
      return '/explore';
    case 'library':
      return '/library';
    case 'radar':
      return '/radar';
    case 'admin':
      return '/admin';
    case 'field':
      return `/field/${encodeURIComponent(route.fieldSlug)}`;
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

/**
 * Computes comfortable muted reading duration (at 145 WPM, minimum 4 seconds).
 */
export function computeMutedReadingDurationSec(narration: string): number {
  const wordCount = narration.trim() ? narration.trim().split(/\s+/).length : 0;
  return Math.max(4, Math.ceil((wordCount / 145) * 60));
}

/**
 * Derives a single uppercase avatar initial safely from displayName or email.
 */
export function getAvatarInitial(
  displayName?: string | null,
  email?: string | null
): string {
  return (displayName?.trim()?.[0] || email?.trim()?.[0] || 'U').toUpperCase();
}

/**
 * Case-insensitive search across all loaded published reels matching title, hookLine,
 * field, domain, topics[], authors[], summaries (eli5/practitioner/scholarly), and doi.
 */
export function searchReelsAcrossFields(
  items: FeedItem[],
  rawQuery: string
): FeedItem[] {
  const q = String(rawQuery ?? '').trim().toLowerCase();
  if (!q) return [];
  return items.filter((entry) => {
    const { paper, reel } = entry;
    if (reel.status === 'draft' || paper.status === 'draft') return false;
    const fields: string[] = [
      paper.title,
      reel.title,
      reel.hookLine,
      paper.field,
      reel.field ?? '',
      paper.domain,
      reel.domain ?? '',
      ...(Array.isArray(paper.topics) ? paper.topics : []),
      ...(Array.isArray(reel.topics) ? reel.topics : []),
      ...(Array.isArray(paper.authors) ? paper.authors : []),
      reel.summaries?.eli5 ?? '',
      reel.summaries?.practitioner ?? '',
      reel.summaries?.scholarly ?? '',
      paper.doi ?? '',
    ];
    return fields.some((val) => val && String(val).toLowerCase().includes(q));
  });
}

/**
 * Splits loaded reels into Saved Reels and My Generated Reels, ordered newest first.
 */
export function buildLibraryPartitions(params: {
  items: FeedItem[];
  savedIds: string[];
  generatedIds: string[];
  currentUid: string | null;
}): { savedItems: FeedItem[]; generatedItems: FeedItem[] } {
  const savedSet = new Set(params.savedIds);
  const generatedSet = new Set(params.generatedIds);
  const uid = params.currentUid;

  const sorted = sortFeedItemsNewestFirst(params.items);
  const savedItems = sorted.filter((entry) => {
    const ids = [entry.paper.id, entry.reel.id, entry.reel.paperId];
    return ids.some((id) => id && savedSet.has(id));
  });
  const generatedItems = sorted.filter((entry) => {
    const ids = [entry.paper.id, entry.reel.id, entry.reel.paperId];
    const inList = ids.some((id) => id && generatedSet.has(id));
    const byUid =
      Boolean(uid) &&
      (entry.reel.createdByUid === uid || entry.paper.createdByUid === uid);
    return inList || byUid;
  });

  return { savedItems, generatedItems };
}

/**
 * Extracts all 26 OpenAlex research fields plus distinct live topics from published reels.
 */
export function extractExploreTopicsAndFields(items: FeedItem[]): {
  fields: string[];
  topics: string[];
} {
  const fields = [...OPENALEX_26_FIELDS];
  const fieldLowerSet = new Set(fields.map((f) => f.toLowerCase()));
  const topicMap = new Map<string, string>();

  for (const entry of items) {
    if (entry.reel.status === 'draft' || entry.paper.status === 'draft') continue;
    const candidates = [
      ...(Array.isArray(entry.reel.topics) ? entry.reel.topics : []),
      ...(Array.isArray(entry.paper.topics) ? entry.paper.topics : []),
    ];
    for (const raw of candidates) {
      const cleaned = typeof raw === 'string' ? raw.trim() : '';
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      if (fieldLowerSet.has(lower)) continue;
      const existing = topicMap.get(lower);
      if (!existing) {
        topicMap.set(lower, cleaned);
      } else if (existing === lower && cleaned !== lower) {
        topicMap.set(lower, cleaned);
      }
    }
  }

  const topics = Array.from(topicMap.values()).sort((a, b) => a.localeCompare(b));
  return { fields, topics };
}

/**
 * Strict case-insensitive match of a published reel against a user's saved interests.
 * Checks reel.field, paper.field, reel.domain, paper.domain, reel.topics[], paper.topics[],
 * reel.title, paper.title, and reel.hookLine (plus OpenAlex alias expansion).
 */
export function matchesSavedInterests(
  entry: FeedItem,
  savedInterests: string[]
): boolean {
  if (!Array.isArray(savedInterests) || savedInterests.length === 0) return false;
  if (entry.reel.status === 'draft' || entry.paper.status === 'draft') return false;

  const { paper, reel } = entry;
  const primaryLabels = [
    reel.field ?? '',
    paper.field ?? '',
    reel.domain ?? '',
    paper.domain ?? '',
    ...(Array.isArray(reel.topics) ? reel.topics : []),
    ...(Array.isArray(paper.topics) ? paper.topics : []),
  ]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);

  const searchableText = [
    ...primaryLabels,
    reel.title ?? '',
    paper.title ?? '',
    reel.hookLine ?? '',
  ]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean)
    .join(' ');

  return savedInterests.some((rawInterest) => {
    const clean = String(rawInterest || '').trim().toLowerCase();
    if (!clean) return false;
    const expanded = expandDomainOrFieldMatchTerms(clean);
    const terms = expanded.length > 0 ? expanded : [clean];
    return terms.some(
      (term) =>
        primaryLabels.some((label) => label === term || label.includes(term)) ||
        searchableText.includes(term)
    );
  });
}

/**
 * Formats a Unix epoch timestamp (ms) into a concise human-readable relative label.
 */
export function formatRelativeTime(createdAtMs: number, nowMs = Date.now()): string {
  if (!createdAtMs || !Number.isFinite(createdAtMs)) return 'Just now';
  const diffSec = Math.max(0, Math.floor((nowMs - createdAtMs) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths}mo ago`;
  return `${Math.floor(diffMonths / 12)}y ago`;
}
