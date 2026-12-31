import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocFromServer,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { DEMO_FEED_ITEMS } from '../data/demoReels';
import {
  clampEngagementCount,
  extractFirebaseErrorInfo,
  validateCommentText,
} from './engagement';
import {
  buildDefaultUserProfile,
  parseFirestoreTimestampMs,
  resolveUniquePaperSlug,
  sanitizePaperForFirestore,
  sanitizeReelForFirestore,
  sortFeedItemsNewestFirst,
  toDoiSlug,
} from './reelLogic';
import { isValidPublicAudioUrl, normalizeSceneTimings } from './reelAudio';
import {
  CLIENT_CACHE_TTL_MS,
  MISS_CACHE_TTL_MS,
  getCached,
  invalidateCache,
  setCached,
  withSingleFlight,
} from './clientCache';
import {
  DEFAULT_SAFE_TTL_MS,
  invalidateFirestoreSafeCache,
  isCircuitBreakerError,
  isQuotaExhaustedError,
  safeGetDoc,
  safeGetDocs,
} from './firestoreSafe';
import {
  COUNTS_CACHE_TTL_MS,
  PAGE_SIZE,
  buildExploreInterestsKey,
  chunkIdsForPage,
  getLocalTodayBounds,
  isMissingIndexError,
  logMissingIndexIfNeeded,
  normalizeInFilterValues,
  slicePaginationBatch,
} from './pagination';
import { OPENALEX_26_FIELDS, OPENALEX_DOMAINS } from '../data/openalexTaxonomy';
import { toFieldSlug } from './seo';
export { PAGE_SIZE };
import type {
  AgentConfig,
  CatalogReelEntry,
  ExplanationDepth,
  FeedItem,
  Paper,
  Reel,
  ReelComment,
  ReelFlag,
  UserProfile,
} from '../types/scholar';

const app = initializeApp(firebaseConfig);
export const db = getFirestoreCompat();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Persist signed-in sessions reliably across page reloads
export const authPersistenceReady: Promise<void> = setPersistence(
  auth,
  browserLocalPersistence
).catch((err) => {
  console.warn('Unable to set browserLocalPersistence:', err);
});

import { getFirestore } from 'firebase/firestore';

function getFirestoreCompat() {
  return getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Startup connection ping removed to avoid an uncached Firestore server read on every page load.

export async function signInWithGooglePopup(): Promise<User> {
  await authPersistenceReady;
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function resolveRedirectSignInResult(): Promise<User | null> {
  await authPersistenceReady;
  const result = await getRedirectResult(auth);
  return result?.user ?? null;
}

export function getFriendlyAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. Please try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/operation-not-allowed':
      return 'This sign-in provider is not enabled yet in Firebase Authentication. Please enable it in Firebase Console.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Authentication. Add this domain under Authentication → Settings → Authorized domains.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in popup was opened. Please complete the active window.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before completing.';
    case 'auth/network-request-failed':
      return 'Network error. Check your connection and try again.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

export async function signUpWithEmailPassword(
  displayName: string,
  email: string,
  password: string
): Promise<User> {
  const cleanName = displayName.trim().slice(0, 120) || 'Community Scholar';
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (cleanName) {
    try {
      await updateProfile(credential.user, { displayName: cleanName });
    } catch {
      // Non-fatal if profile displayName update fails; saved in Firestore profile below
    }
  }
  return credential.user;
}

export async function signInWithEmailPassword(email: string, password: string): Promise<User> {
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  return credential.user;
}

/**
 * Returns a fresh Firebase ID token for signed-in non-anonymous users, or null for guests.
 */
export async function getCurrentUserIdToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) return null;
  return user.getIdToken();
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

function normalizeDateString(val: unknown): string {
  if (typeof val === 'string') return val;
  const ms = parseFirestoreTimestampMs(val);
  if (ms > 0) {
    try {
      return new Date(ms).toISOString().slice(0, 10);
    } catch {
      return '';
    }
  }
  return '';
}

function normalizeReelDoc(id: string, raw: Omit<Reel, 'id'>): Reel {
  const publishedAtMs =
    parseFirestoreTimestampMs(raw.publishedAtIso) ||
    parseFirestoreTimestampMs(raw.publishedAt) ||
    parseFirestoreTimestampMs(raw.createdAt) ||
    0;
  return {
    ...raw,
    id,
    docId: id,
    publishedAt:
      normalizeDateString(raw.publishedAt) ||
      normalizeDateString(raw.publishedAtIso) ||
      normalizeDateString(raw.createdAt),
    publishedAtMs,
    createdAt: raw.createdAt,
    likeCount: clampEngagementCount(raw.likeCount ?? raw.likes ?? 0),
    saveCount: clampEngagementCount(raw.saveCount ?? 0),
    commentCount: clampEngagementCount(raw.commentCount ?? 0),
    topics: Array.isArray(raw.topics) ? raw.topics : undefined,
    ...(isValidPublicAudioUrl(raw.audioUrl) ? { audioUrl: raw.audioUrl.trim() } : {}),
    ...(typeof raw.audioDurationSec === 'number' && Number.isFinite(raw.audioDurationSec) && raw.audioDurationSec > 0
      ? { audioDurationSec: raw.audioDurationSec }
      : {}),
    ...(typeof raw.audioModel === 'string' && raw.audioModel.trim()
      ? { audioModel: raw.audioModel.trim() }
      : {}),
    ...(normalizeSceneTimings(raw.sceneTimings)
      ? { sceneTimings: normalizeSceneTimings(raw.sceneTimings) }
      : {}),
  };
}

function normalizePaperDoc(id: string, raw: Omit<Paper, 'id'>): Paper {
  return {
    ...raw,
    id,
    publishedAt: normalizeDateString(raw.publishedAt) || normalizeDateString(raw.createdAt),
    createdAt: raw.createdAt,
    authors: Array.isArray(raw.authors) ? raw.authors : [],
    topics: Array.isArray(raw.topics) ? raw.topics : [],
  };
}

function buildFallbackPaperFromReel(reel: Reel): Paper {
  const factAuthors = reel.seo?.factTable?.authors
    ? reel.seo.factTable.authors
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const authors =
    Array.isArray(reel.authors) && reel.authors.length > 0
      ? reel.authors
      : factAuthors.length > 0
        ? factAuthors
        : ['ScholarReel Contributors'];
  const parsedYear =
    typeof reel.year === 'number' && Number.isFinite(reel.year)
      ? reel.year
      : Number(reel.seo?.factTable?.year) ||
        Number((reel.publishedAt || '').slice(0, 4)) ||
        new Date().getUTCFullYear();
  return {
    id: reel.paperId || reel.id,
    doi: reel.paperId || reel.id,
    title: reel.title,
    authors,
    year: parsedYear,
    publishedAt: reel.publishedAt || new Date().toISOString().slice(0, 10),
    venue: reel.venue || reel.seo?.factTable?.venue || 'Open Access Repository',
    isPreprint: Boolean(reel.isPreprint),
    openAccessLicense: reel.openAccessLicense || 'CC-BY-4.0',
    domain: reel.domain || reel.field || 'Physical Sciences',
    field: reel.seo?.factTable?.field || reel.field || reel.domain || 'Computer Science',
    topics: Array.isArray(reel.topics) ? reel.topics : [],
    citations:
      typeof reel.citations === 'number' && Number.isFinite(reel.citations) ? reel.citations : 0,
    trendScore:
      typeof reel.trendScore === 'number' && Number.isFinite(reel.trendScore)
        ? reel.trendScore
        : reel.factCheckScore || 0,
    sourceUrl: reel.sourceUrl || '',
    pdfUrl: reel.pdfUrl || '',
    status: reel.status ?? 'published',
    createdAt: reel.createdAt,
  };
}

const feedCursorByKey = new Map<string, QueryDocumentSnapshot<DocumentData> | null>();
const COMMENTS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const COUNTS_CACHE_KEY = 'counts:published:v1';
const COUNTS_COOLDOWN_KEY = 'counts:published:cooldown:v1';
const COUNTS_ERROR_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes cooldown after failed count fetch
const ADMIN_READ_TTL_MS = 5 * 60 * 1000; // 5 minutes
const loggedErrorsOnce = new Set<string>();

let countsSingletonPromise: Promise<PublishedCountsMap | null> | null = null;

function logErrorOnce(key: string, ...args: unknown[]): void {
  if (loggedErrorsOnce.has(key)) return;
  loggedErrorsOnce.add(key);
  console.error(...args);
}

function logWarningOnce(key: string, ...args: unknown[]): void {
  if (loggedErrorsOnce.has(key)) return;
  loggedErrorsOnce.add(key);
  console.warn(...args);
}

export interface PublishedCountsMap {
  total: number;
  byDomain: Record<string, number>;
  byField: Record<string, number>;
  fetchedAt: number;
}

export interface ReelPageResult {
  items: FeedItem[];
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  error?: string;
}

export function invalidatePublicFeedCaches(options?: {
  reelIdOrSlug?: string;
  fieldSlug?: string;
  includeCounts?: boolean;
}): void {
  invalidateFirestoreSafeCache('feed:page:');
  invalidateFirestoreSafeCache('explore:page:');
  invalidateFirestoreSafeCache('field:');
  feedCursorByKey.clear();
  if (options?.includeCounts) {
    countsSingletonPromise = null;
    invalidateFirestoreSafeCache(COUNTS_CACHE_KEY);
    invalidateFirestoreSafeCache(COUNTS_COOLDOWN_KEY);
    invalidateFirestoreSafeCache('count:');
    invalidateFirestoreSafeCache('stats:global');
  }
  if (options?.reelIdOrSlug) {
    invalidateFirestoreSafeCache(`reel:${options.reelIdOrSlug.trim().toLowerCase()}`);
  }
  if (options?.fieldSlug) {
    const normalizedField = toFieldSlug(options.fieldSlug);
    invalidateFirestoreSafeCache(`field:${normalizedField}`);
    invalidateFirestoreSafeCache(`related:${normalizedField}`);
  }
}

/**
 * Adjusts the cached published counts map immediately after creating or deleting a reel
 * so UI badges stay accurate without re-running 31 aggregation queries.
 */
export function incrementCachedPublishedCount(params: {
  domain?: string;
  field?: string;
  delta?: number;
}): PublishedCountsMap | null {
  const delta = params.delta ?? 1;
  const cached = getCached<PublishedCountsMap>(COUNTS_CACHE_KEY);
  if (!cached.hit) return null;
  const next: PublishedCountsMap = {
    total: Math.max(0, cached.value.total + delta),
    byDomain: { ...cached.value.byDomain },
    byField: { ...cached.value.byField },
    fetchedAt: cached.value.fetchedAt,
  };
  if (params.domain) {
    const matchDomain = OPENALEX_DOMAINS.find(
      (d) => d.toLowerCase() === params.domain!.trim().toLowerCase()
    );
    const key = matchDomain ?? params.domain.trim();
    next.byDomain[key] = Math.max(0, (next.byDomain[key] ?? 0) + delta);
  }
  if (params.field) {
    const matchField = OPENALEX_26_FIELDS.find(
      (f) => f.toLowerCase() === params.field!.trim().toLowerCase()
    );
    const key = matchField ?? params.field.trim();
    next.byField[key] = Math.max(0, (next.byField[key] ?? 0) + delta);
  }
  setCached(COUNTS_CACHE_KEY, next, COUNTS_CACHE_TTL_MS);
  return next;
}

/**
 * Synchronously returns the cached published reel counts map from memory/sessionStorage
 * (if still within its 15-minute TTL) so Homepage and Feed can render exact totals on frame 1.
 */
export function getCachedPublishedReelCounts(): PublishedCountsMap | null {
  const cached = getCached<PublishedCountsMap>(COUNTS_CACHE_KEY);
  return cached.hit ? cached.value : null;
}

/**
 * Fetches true database-wide published reel counts AT MOST ONCE per 30-minute browser session
 * strictly from the single `stats/global` document (1 read unit).
 * Never runs aggregation count queries on `/reels`.
 * If `stats/global` does not exist yet, caches the miss for 30 minutes and returns null.
 */
export async function fetchPublishedReelCounts(options?: {
  skipCache?: boolean;
}): Promise<PublishedCountsMap | null> {
  if (!options?.skipCache) {
    const cached = getCached<PublishedCountsMap>(COUNTS_CACHE_KEY);
    if (cached.hit) return cached.value;

    const cooldown = getCached<{ failedAt: number }>(COUNTS_COOLDOWN_KEY);
    if (cooldown.hit) return null;

    if (countsSingletonPromise) {
      return countsSingletonPromise;
    }
  }

  const runPromise = (async (): Promise<PublishedCountsMap | null> => {
    try {
      const statsSnap = await safeGetDoc(doc(db, 'stats', 'global'), {
        cacheKey: 'stats:global',
        ttlMs: COUNTS_CACHE_TTL_MS,
        skipCache: Boolean(options?.skipCache),
      });
      if (!statsSnap.exists()) {
        // Cache missing stats/global for 30 minutes so reloads never hammer Firestore
        setCached(COUNTS_COOLDOWN_KEY, { failedAt: Date.now() }, COUNTS_CACHE_TTL_MS);
        return null;
      }

      const data = statsSnap.data() as Record<string, unknown>;
      const totalNum = Number(data.total ?? data.totalPublished ?? data.publishedCount);
      if (!Number.isFinite(totalNum) || totalNum < 0) {
        setCached(COUNTS_COOLDOWN_KEY, { failedAt: Date.now() }, COUNTS_CACHE_TTL_MS);
        return null;
      }

      const rawDomains = (data.domainCounts ?? data.byDomain ?? data.domains ?? {}) as Record<
        string,
        unknown
      >;
      const rawFields = (data.fieldCounts ?? data.byField ?? data.fields ?? {}) as Record<
        string,
        unknown
      >;
      const byDomain: Record<string, number> = {};
      const byField: Record<string, number> = {};
      for (const domain of OPENALEX_DOMAINS) {
        const v = Number(rawDomains[domain]);
        if (Number.isFinite(v) && v >= 0) byDomain[domain] = Math.round(v);
      }
      for (const field of OPENALEX_26_FIELDS) {
        const v = Number(rawFields[field]);
        if (Number.isFinite(v) && v >= 0) byField[field] = Math.round(v);
      }
      const result: PublishedCountsMap = {
        total: Math.round(totalNum),
        byDomain,
        byField,
        fetchedAt: Date.now(),
      };
      setCached(COUNTS_CACHE_KEY, result, COUNTS_CACHE_TTL_MS);
      return result;
    } catch (err) {
      if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) {
        logWarningOnce('counts:paused', '[FS Stats Paused]', err);
      } else {
        logErrorOnce('counts:outer', 'Unable to fetch stats/global:', err);
      }
      setCached(COUNTS_COOLDOWN_KEY, { failedAt: Date.now() }, COUNTS_ERROR_COOLDOWN_MS);
      return null;
    }
  })();

  countsSingletonPromise = runPromise;
  const resolved = await runPromise;
  if (countsSingletonPromise === runPromise && !resolved) {
    countsSingletonPromise = null;
  }
  return resolved;
}

/**
 * Builds FeedItems directly from self-contained fields on `reels` documents WITHOUT firing
 * a second batched query against the `papers` collection on public feed loads.
 * Deep-dive views can call `fetchPaperByIdIfNeeded()` only when a missing paper field is required.
 */
async function hydrateReelsToFeedItems(
  reelDocs: Array<{ id: string; data: () => unknown }>,
  paperCache?: Map<string, Paper>
): Promise<FeedItem[]> {
  const reels: Reel[] = reelDocs.map((d) =>
    normalizeReelDoc(d.id, d.data() as Omit<Reel, 'id'>)
  );

  return reels
    .map((reel) => {
      const pid = reel.paperId || reel.id;
      const paper = paperCache?.get(pid) ?? buildFallbackPaperFromReel(reel);
      return { paper, reel };
    })
    .filter((entry) => entry.paper.status !== 'draft' && entry.reel.status !== 'draft');
}

/**
 * Optional single-doc `papers/{paperId}` lookup for deep-dive views when a field is absent on `reels`.
 * Never called during public feed hydration.
 */
export async function fetchPaperByIdIfNeeded(paperId: string): Promise<Paper | null> {
  const cleanId = (paperId || '').trim();
  if (!cleanId) return null;
  const cached = getCached<Paper | null>(`paper:${cleanId}`);
  if (cached.hit) return cached.value;
  try {
    const snap = await safeGetDoc(doc(db, 'papers', cleanId), {
      cacheKey: `paper:doc:${cleanId}`,
      ttlMs: DEFAULT_SAFE_TTL_MS,
    });
    if (!snap.exists()) {
      setCached(`paper:${cleanId}`, null, MISS_CACHE_TTL_MS);
      return null;
    }
    const paper = normalizePaperDoc(snap.id, snap.data() as Omit<Paper, 'id'>);
    setCached(`paper:${cleanId}`, paper, DEFAULT_SAFE_TTL_MS);
    return paper;
  } catch (err) {
    if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) {
      logWarningOnce('paper:detail:paused', '[FS Paper Detail Paused]', err);
    }
    return null;
  }
}

const CATALOG_CACHE_KEY = 'stats:catalog:v1';
const CATALOG_COOLDOWN_KEY = 'stats:catalog:cooldown:v1';
const CATALOG_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const CATALOG_ERROR_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes
let catalogSingletonPromise: Promise<CatalogReelEntry[] | null> | null = null;

/**
 * Fetches the compact `stats/catalog` search index (1 single document read per 30-minute session).
 * Returns null if missing or paused by quota/circuit breaker so search degrades gracefully.
 */
export async function fetchCatalogIndex(options?: {
  skipCache?: boolean;
}): Promise<CatalogReelEntry[] | null> {
  if (!options?.skipCache) {
    const cached = getCached<CatalogReelEntry[]>(CATALOG_CACHE_KEY);
    if (cached.hit) return cached.value;

    const cooldown = getCached<{ failedAt: number }>(CATALOG_COOLDOWN_KEY);
    if (cooldown.hit) return null;

    if (catalogSingletonPromise) return catalogSingletonPromise;
  }

  const runPromise = (async (): Promise<CatalogReelEntry[] | null> => {
    try {
      const snap = await safeGetDoc(doc(db, 'stats', 'catalog'), {
        cacheKey: 'stats:catalog',
        ttlMs: CATALOG_CACHE_TTL_MS,
        skipCache: Boolean(options?.skipCache),
      });
      if (!snap.exists()) {
        setCached(CATALOG_COOLDOWN_KEY, { failedAt: Date.now() }, CATALOG_ERROR_COOLDOWN_MS);
        return null;
      }
      const data = snap.data() as Record<string, unknown>;
      const rawItems = Array.isArray(data.items)
        ? (data.items as Array<Record<string, unknown>>)
        : [];
      const items: CatalogReelEntry[] = [];
      for (const raw of rawItems) {
        const id = typeof raw.id === 'string' ? raw.id.trim() : '';
        const title = typeof raw.title === 'string' ? raw.title.trim() : '';
        if (!id || !title) continue;
        items.push({
          id,
          ...(typeof raw.slug === 'string' && raw.slug.trim() ? { slug: raw.slug.trim() } : {}),
          ...(typeof raw.fieldSlug === 'string' && raw.fieldSlug.trim()
            ? { fieldSlug: raw.fieldSlug.trim() }
            : {}),
          ...(typeof raw.field === 'string' && raw.field.trim() ? { field: raw.field.trim() } : {}),
          ...(typeof raw.domain === 'string' && raw.domain.trim()
            ? { domain: raw.domain.trim() }
            : {}),
          title,
          ...(typeof raw.hookLine === 'string' && raw.hookLine.trim()
            ? { hookLine: raw.hookLine.trim() }
            : {}),
          ...(typeof raw.year === 'number' && Number.isFinite(raw.year) ? { year: raw.year } : {}),
          ...(typeof raw.updatedAtIso === 'string' && raw.updatedAtIso.trim()
            ? { updatedAtIso: raw.updatedAtIso.trim() }
            : {}),
        });
      }
      setCached(CATALOG_CACHE_KEY, items, CATALOG_CACHE_TTL_MS);
      return items;
    } catch (err) {
      if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) {
        logWarningOnce('catalog:paused', '[FS Catalog Search Paused]', err);
      }
      setCached(CATALOG_COOLDOWN_KEY, { failedAt: Date.now() }, CATALOG_ERROR_COOLDOWN_MS);
      return null;
    }
  })();

  catalogSingletonPromise = runPromise;
  const resolved = await runPromise;
  if (catalogSingletonPromise === runPromise && !resolved) {
    catalogSingletonPromise = null;
  }
  return resolved;
}

/**
 * Fetches a strictly paginated batch of published reels (default PAGE_SIZE = 25) ordered by
 * `publishedAt` descending using `limit(PAGE_SIZE + 1)` + `startAfter(lastVisibleDoc)`.
 * Never runs silent fallback scans on missing-index or quota errors.
 */
export async function fetchPublishedReelsPage(params?: {
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  skipCache?: boolean;
}): Promise<ReelPageResult> {
  const pageSize = Math.min(50, Math.max(1, params?.pageSize ?? PAGE_SIZE));
  const queryLimit = pageSize + 1;
  const cursor = params?.cursor ?? null;
  const cursorId = cursor?.id ?? 'start';
  const cacheKey = `feed:page:initial:${pageSize}`;

  if (!cursor && !params?.skipCache) {
    const cached = getCached<{ items: FeedItem[]; hasMore: boolean }>(cacheKey);
    if (cached.hit) {
      return {
        items: cached.value.items,
        lastCursor: feedCursorByKey.get(cacheKey) ?? null,
        hasMore: cached.value.hasMore,
      };
    }
  }

  const runFetch = async (): Promise<ReelPageResult> => {
    const paperCache = new Map<string, Paper>();
    const reelsCol = collection(db, 'reels');
    const primaryQuery = cursor
      ? query(
          reelsCol,
          where('status', '==', 'published'),
          orderBy('publishedAt', 'desc'),
          startAfter(cursor),
          limit(queryLimit)
        )
      : query(
          reelsCol,
          where('status', '==', 'published'),
          orderBy('publishedAt', 'desc'),
          limit(queryLimit)
        );

    let reelSnap;
    try {
      reelSnap = await safeGetDocs(primaryQuery, {
        cacheKey: `reels:published:${pageSize}:${cursorId}`,
        ttlMs: DEFAULT_SAFE_TTL_MS,
        skipCache: Boolean(params?.skipCache),
      });
    } catch (err) {
      if (isMissingIndexError(err)) {
        logMissingIndexIfNeeded(err, 'reels where status==published orderBy publishedAt desc');
        return {
          items: [],
          lastCursor: null,
          hasMore: false,
          error: 'A Firestore composite index is required to load all reels. Check the browser console for the Firebase Console link.',
        };
      }
      const code = String((err as { code?: unknown })?.code ?? '').toLowerCase();
      if (code === 'permission-denied') {
        console.error('[Firestore Permission Denied] reels (status == published):', err);
        return {
          items: [],
          lastCursor: null,
          hasMore: false,
          error: 'Unable to read published reels due to Firestore permissions.',
        };
      }
      if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) {
        logWarningOnce('feed:published:paused', '[FS Feed Paused]', err);
        return {
          items: [],
          lastCursor: null,
          hasMore: false,
          error: 'Live reels are temporarily paused because daily Firestore read quota was reached. Please check back soon.',
        };
      }
      handleFirestoreError(err, OperationType.LIST, 'reels');
    }

    const sliced = slicePaginationBatch(reelSnap.docs, pageSize);
    const items = await hydrateReelsToFeedItems(sliced.items, paperCache);
    const lastCursor = sliced.lastItem;
    const hasMore = sliced.hasMore;

    if (!cursor) {
      feedCursorByKey.set(cacheKey, lastCursor);
      setCached(cacheKey, { items, hasMore }, DEFAULT_SAFE_TTL_MS);
    }

    return { items, lastCursor, hasMore };
  };

  if (!cursor && !params?.skipCache) {
    return withSingleFlight(cacheKey, runFetch);
  }
  return runFetch();
}

/**
 * Fetches ONLY published reels uploaded on the current calendar day (00:00:00.000 to 23:59:59.999
 * in the user's local timezone) using Firestore `Timestamp` range bounds + `orderBy('publishedAt', 'desc')`
 * + `limit(PAGE_SIZE + 1)` + sequential `startAfter(lastVisibleDoc)` pagination.
 */
export async function fetchTodayReelsPage(params?: {
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  skipCache?: boolean;
  referenceDate?: Date;
}): Promise<ReelPageResult> {
  const pageSize = Math.min(50, Math.max(1, params?.pageSize ?? PAGE_SIZE));
  const queryLimit = pageSize + 1;
  const cursor = params?.cursor ?? null;
  const { startOfDay, endOfDay, dateKey } = getLocalTodayBounds(params?.referenceDate);
  const startTs = Timestamp.fromDate(startOfDay);
  const endTs = Timestamp.fromDate(endOfDay);
  const cacheKey = `feed:page:today:${dateKey}:${pageSize}`;

  if (!cursor && !params?.skipCache) {
    const cached = getCached<{ items: FeedItem[]; hasMore: boolean }>(cacheKey);
    if (cached.hit) {
      return {
        items: cached.value.items,
        lastCursor: feedCursorByKey.get(cacheKey) ?? null,
        hasMore: cached.value.hasMore,
      };
    }
  }

  const runFetch = async (): Promise<ReelPageResult> => {
    const paperCache = new Map<string, Paper>();
    const reelsCol = collection(db, 'reels');
    const primaryQuery = cursor
      ? query(
          reelsCol,
          where('status', '==', 'published'),
          where('publishedAt', '>=', startTs),
          where('publishedAt', '<=', endTs),
          orderBy('publishedAt', 'desc'),
          startAfter(cursor),
          limit(queryLimit)
        )
      : query(
          reelsCol,
          where('status', '==', 'published'),
          where('publishedAt', '>=', startTs),
          where('publishedAt', '<=', endTs),
          orderBy('publishedAt', 'desc'),
          limit(queryLimit)
        );

    let reelSnap;
    try {
      reelSnap = await safeGetDocs(primaryQuery, {
        cacheKey: `reels:today:${dateKey}:${pageSize}:${cursor?.id ?? 'start'}`,
        ttlMs: DEFAULT_SAFE_TTL_MS,
        skipCache: Boolean(params?.skipCache),
      });
    } catch (err) {
      if (isMissingIndexError(err)) {
        logMissingIndexIfNeeded(
          err,
          'reels where status==published and publishedAt>=startOfToday and publishedAt<=endOfToday orderBy publishedAt desc'
        );
        return {
          items: [],
          lastCursor: null,
          hasMore: false,
          error: "A Firestore composite index is required for Today's Latest feed. Check the browser console for the Firebase Console link.",
        };
      }
      const code = String((err as { code?: unknown })?.code ?? '').toLowerCase();
      if (code === 'permission-denied') {
        console.error('[Firestore Permission Denied] reels?today:', err);
        return {
          items: [],
          lastCursor: null,
          hasMore: false,
          error: "Unable to read today's reels due to Firestore permissions.",
        };
      }
      if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) {
        logWarningOnce('feed:today:paused', '[FS Today Feed Paused]', err);
        return {
          items: [],
          lastCursor: null,
          hasMore: false,
          error: 'Live reels are temporarily paused because daily Firestore read quota was reached. Please check back soon.',
        };
      }
      handleFirestoreError(err, OperationType.LIST, 'reels?today');
    }

    const sliced = slicePaginationBatch(reelSnap.docs, pageSize);
    const items = await hydrateReelsToFeedItems(sliced.items, paperCache);
    const lastCursor = sliced.lastItem;
    const hasMore = sliced.hasMore;

    if (!cursor) {
      feedCursorByKey.set(cacheKey, lastCursor);
      setCached(cacheKey, { items, hasMore }, DEFAULT_SAFE_TTL_MS);
    }

    return { items, lastCursor, hasMore };
  };

  if (!cursor && !params?.skipCache) {
    return withSingleFlight(cacheKey, runFetch);
  }
  return runFetch();
}

/**
 * Fetches published reels for a specific domain, field, or fieldSlug directly from Firestore
 * using `orderBy('publishedAt', 'desc')` + `limit(PAGE_SIZE + 1)` + `startAfter(lastVisibleDoc)`.
 * Logs any missing composite index error with the Firebase Console URL and falls back cleanly.
 */
export async function fetchReelsByFieldPage(params: {
  fieldSlug?: string;
  fieldLabel?: string;
  domainLabel?: string;
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  skipCache?: boolean;
}): Promise<ReelPageResult> {
  const pageSize = Math.min(50, Math.max(1, params.pageSize ?? PAGE_SIZE));
  const queryLimit = pageSize + 1;
  const cursor = params.cursor ?? null;

  let filterField: 'domain' | 'field' | 'fieldSlug' = 'fieldSlug';
  let filterValue = '';
  if (params.domainLabel && params.domainLabel.trim()) {
    filterField = 'domain';
    filterValue = params.domainLabel.trim();
  } else if (params.fieldLabel && params.fieldLabel.trim()) {
    filterField = 'field';
    filterValue = params.fieldLabel.trim();
  } else if (params.fieldSlug && params.fieldSlug.trim()) {
    filterField = 'fieldSlug';
    filterValue = toFieldSlug(params.fieldSlug);
  }

  if (!filterValue) {
    return { items: [], lastCursor: null, hasMore: false };
  }

  const cacheKey = `field:${filterField}:${filterValue.toLowerCase()}:${pageSize}`;

  if (!cursor && !params.skipCache) {
    const cached = getCached<{ items: FeedItem[]; hasMore: boolean }>(cacheKey);
    if (cached.hit) {
      return {
        items: cached.value.items,
        lastCursor: feedCursorByKey.get(cacheKey) ?? null,
        hasMore: cached.value.hasMore,
      };
    }
  }

  const runFetch = async (): Promise<ReelPageResult> => {
    const paperCache = new Map<string, Paper>();
    const reelsCol = collection(db, 'reels');
    const primaryQuery = cursor
      ? query(
          reelsCol,
          where('status', '==', 'published'),
          where(filterField, '==', filterValue),
          orderBy('publishedAt', 'desc'),
          startAfter(cursor),
          limit(queryLimit)
        )
      : query(
          reelsCol,
          where('status', '==', 'published'),
          where(filterField, '==', filterValue),
          orderBy('publishedAt', 'desc'),
          limit(queryLimit)
        );

    let snap;
    try {
      snap = await safeGetDocs(primaryQuery, {
        cacheKey: `reels:field:${filterField}:${filterValue.toLowerCase()}:${pageSize}:${cursor?.id ?? 'start'}`,
        ttlMs: DEFAULT_SAFE_TTL_MS,
        skipCache: Boolean(params.skipCache),
      });
    } catch (err) {
      if (isMissingIndexError(err)) {
        logMissingIndexIfNeeded(
          err,
          `reels where status==published and ${filterField}==${filterValue} orderBy publishedAt desc`
        );
        return {
          items: [],
          lastCursor: null,
          hasMore: false,
          error: `A Firestore composite index is required for ${filterValue} reels. Check the browser console for the Firebase Console link.`,
        };
      }
      const code = String((err as { code?: unknown })?.code ?? '').toLowerCase();
      if (code === 'permission-denied') {
        console.error(`[Firestore Permission Denied] reels?${filterField}=${filterValue}:`, err);
        return {
          items: [],
          lastCursor: null,
          hasMore: false,
          error: `Unable to read ${filterValue} reels due to Firestore permissions.`,
        };
      }
      if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) {
        logWarningOnce('feed:field:paused', '[FS Field Feed Paused]', err);
        return {
          items: [],
          lastCursor: null,
          hasMore: false,
          error: 'Live reels are temporarily paused because daily Firestore read quota was reached. Please check back soon.',
        };
      }
      handleFirestoreError(err, OperationType.LIST, `reels?${filterField}=${filterValue}`);
    }

    const sliced = slicePaginationBatch(snap.docs, pageSize);
    const publishedDocs = sliced.items.filter(
      (d) => (d.data() as Partial<Reel>).status !== 'draft'
    );
    const items = await hydrateReelsToFeedItems(publishedDocs, paperCache);
    const lastCursor = sliced.lastItem;
    const hasMore = sliced.hasMore;

    if (!cursor) {
      feedCursorByKey.set(cacheKey, lastCursor);
      setCached(cacheKey, { items, hasMore }, DEFAULT_SAFE_TTL_MS);
    }

    return { items, lastCursor, hasMore };
  };

  if (!cursor && !params.skipCache) {
    return withSingleFlight(cacheKey, runFetch);
  }
  return runFetch();
}

/**
 * Fetches Explore reels using `where('field', 'in', interests.slice(0, 30))` + `orderBy('publishedAt', 'desc')`
 * + `limit(PAGE_SIZE + 1)` + `startAfter(lastVisibleDoc)` when interests are provided,
 * or standard latest published reels pagination for visitors without selected interests.
 */
export async function fetchExploreReelsPage(params: {
  interests: readonly string[];
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  skipCache?: boolean;
}): Promise<ReelPageResult> {
  const pageSize = Math.min(50, Math.max(1, params.pageSize ?? PAGE_SIZE));
  const queryLimit = pageSize + 1;
  const cursor = params.cursor ?? null;
  const normalizedInterests = normalizeInFilterValues(params.interests, 30);

  if (normalizedInterests.length === 0) {
    return fetchPublishedReelsPage({ pageSize, cursor, skipCache: params.skipCache });
  }

  const interestsKey = buildExploreInterestsKey(normalizedInterests);
  const cacheKey = `explore:page:${interestsKey}:${pageSize}`;

  if (!cursor && !params.skipCache) {
    const cached = getCached<{ items: FeedItem[]; hasMore: boolean }>(cacheKey);
    if (cached.hit) {
      return {
        items: cached.value.items,
        lastCursor: feedCursorByKey.get(cacheKey) ?? null,
        hasMore: cached.value.hasMore,
      };
    }
  }

  const runFetch = async (): Promise<ReelPageResult> => {
    const paperCache = new Map<string, Paper>();
    const reelsCol = collection(db, 'reels');
    const primaryQuery = cursor
      ? query(
          reelsCol,
          where('status', '==', 'published'),
          where('field', 'in', normalizedInterests),
          orderBy('publishedAt', 'desc'),
          startAfter(cursor),
          limit(queryLimit)
        )
      : query(
          reelsCol,
          where('status', '==', 'published'),
          where('field', 'in', normalizedInterests),
          orderBy('publishedAt', 'desc'),
          limit(queryLimit)
        );

    let snap;
    try {
      snap = await safeGetDocs(primaryQuery, {
        cacheKey: `reels:explore:${interestsKey}:${pageSize}:${cursor?.id ?? 'start'}`,
        ttlMs: DEFAULT_SAFE_TTL_MS,
        skipCache: Boolean(params.skipCache),
      });
    } catch (err) {
      if (isMissingIndexError(err)) {
        logMissingIndexIfNeeded(
          err,
          'reels where status==published and field in [...] orderBy publishedAt desc'
        );
        return { items: [], lastCursor: null, hasMore: false };
      }
      if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) {
        logWarningOnce('feed:explore:paused', '[FS Explore Feed Paused]', err);
        return { items: [], lastCursor: null, hasMore: false };
      }
      handleFirestoreError(err, OperationType.LIST, 'reels?exploreInterests');
    }

    const sliced = slicePaginationBatch(snap.docs, pageSize);
    const publishedDocs = sliced.items.filter(
      (d) => (d.data() as Partial<Reel>).status !== 'draft'
    );
    const items = await hydrateReelsToFeedItems(publishedDocs, paperCache);
    const lastCursor = sliced.lastItem;
    const hasMore = sliced.hasMore;

    if (!cursor) {
      feedCursorByKey.set(cacheKey, lastCursor);
      setCached(cacheKey, { items, hasMore }, DEFAULT_SAFE_TTL_MS);
    }

    return { items, lastCursor, hasMore };
  };

  if (!cursor && !params.skipCache) {
    return withSingleFlight(cacheKey, runFetch);
  }
  return runFetch();
}

/**
 * Fetches Library reels sequentially in chunks of PAGE_SIZE (25) using `where(documentId(), 'in', batchIds)`.
 * Preserves exact input order and serves already-cached reel docs from `clientCache`.
 */
export async function fetchReelsByIdsBatch(params: {
  ids: readonly string[];
  offset?: number;
  pageSize?: number;
}): Promise<{
  items: FeedItem[];
  nextOffset: number;
  hasMore: boolean;
  totalIds: number;
}> {
  const chunk = chunkIdsForPage(params.ids, params.offset ?? 0, params.pageSize ?? PAGE_SIZE);
  if (chunk.batchIds.length === 0) {
    return {
      items: [],
      nextOffset: chunk.nextOffset,
      hasMore: chunk.hasMore,
      totalIds: chunk.totalIds,
    };
  }

  const byId = new Map<string, FeedItem>();
  const uncachedIds: string[] = [];

  for (const id of chunk.batchIds) {
    const cached = getCached<FeedItem | null>(`reel:${id.toLowerCase()}`);
    if (cached.hit && cached.value) {
      byId.set(id, cached.value);
    } else {
      uncachedIds.push(id);
    }
  }

  if (uncachedIds.length > 0) {
    const paperCache = new Map<string, Paper>();
    let snap;
    try {
      snap = await safeGetDocs(
        query(collection(db, 'reels'), where(documentId(), 'in', uncachedIds)),
        {
          cacheKey: `reels:batch:${[...uncachedIds].sort().join(',')}`,
          ttlMs: DEFAULT_SAFE_TTL_MS,
        }
      );
    } catch (err) {
      if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) {
        logWarningOnce('reels:batch:paused', '[FS Library Batch Paused]', err);
        return {
          items: chunk.batchIds.map((id) => byId.get(id)).filter((x): x is FeedItem => Boolean(x)),
          nextOffset: chunk.nextOffset,
          hasMore: chunk.hasMore,
          totalIds: chunk.totalIds,
        };
      }
      handleFirestoreError(err, OperationType.LIST, 'reels?documentId_in');
    }

    const hydrated = await hydrateReelsToFeedItems(snap.docs, paperCache);
    for (const item of hydrated) {
      byId.set(item.reel.id, item);
      setCached(`reel:${item.reel.id.toLowerCase()}`, item, CLIENT_CACHE_TTL_MS);
      if (item.reel.slug) {
        setCached(`reel:${item.reel.slug.trim().toLowerCase()}`, item, CLIENT_CACHE_TTL_MS);
      }
    }
  }

  const orderedItems: FeedItem[] = [];
  for (const id of chunk.batchIds) {
    const item = byId.get(id);
    if (item) orderedItems.push(item);
  }

  return {
    items: orderedItems,
    nextOffset: chunk.nextOffset,
    hasMore: chunk.hasMore,
    totalIds: chunk.totalIds,
  };
}

/**
 * Fetches up to `maxItems` (default 4) related reels in the same field with strict `limit()`,
 * avoiding full-catalog scans on `/reel/:slug` pages.
 */
export async function fetchRelatedReelsByField(
  fieldSlug: string,
  excludeReelId: string,
  maxItems = 4
): Promise<FeedItem[]> {
  const normalizedSlug = toFieldSlug(fieldSlug);
  if (!normalizedSlug) return [];
  const fetchLimit = Math.min(6, Math.max(2, maxItems + 1));
  const cacheKey = `related:${normalizedSlug}`;

  const cached = getCached<FeedItem[]>(cacheKey);
  if (cached.hit) {
    return cached.value.filter((entry) => entry.reel.id !== excludeReelId).slice(0, maxItems);
  }

  const all = await withSingleFlight(cacheKey, async () => {
    const paperCache = new Map<string, Paper>();
    const snap = await safeGetDocs(
      query(collection(db, 'reels'), where('fieldSlug', '==', normalizedSlug), limit(fetchLimit)),
      {
        cacheKey: `related:snap:${normalizedSlug}:${fetchLimit}`,
        ttlMs: DEFAULT_SAFE_TTL_MS,
      }
    );
    const publishedDocs = snap.docs.filter((d) => (d.data() as Partial<Reel>).status !== 'draft');
    const items = sortFeedItemsNewestFirst(
      await hydrateReelsToFeedItems(publishedDocs, paperCache)
    );
    setCached(cacheKey, items, DEFAULT_SAFE_TTL_MS);
    return items;
  }).catch(() => [] as FeedItem[]);

  return all.filter((entry) => entry.reel.id !== excludeReelId).slice(0, maxItems);
}

/**
 * Fetches a bounded page of published reels from Firestore (default PAGE_SIZE = 25).
 */
export async function fetchPublishedFeed(maxItems = PAGE_SIZE): Promise<FeedItem[]> {
  const page = await fetchPublishedReelsPage({ pageSize: Math.min(50, Math.max(1, maxItems)) });
  return page.items;
}

export interface PublishedReelsSubscriptionPayload {
  items: FeedItem[];
  hasMore: boolean;
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
}

/**
 * One-time cached fetch wrapper replacing legacy live `onSnapshot` listeners on the public
 * `reels` collection so idle tabs and crawlers never trigger continuous repeat reads.
 */
export function subscribeToPublishedReels(
  onUpdate: (payload: PublishedReelsSubscriptionPayload) => void,
  onError?: (err: unknown) => void,
  pageSize = PAGE_SIZE
): () => void {
  let disposed = false;
  const effectivePageSize = Math.min(50, Math.max(1, pageSize));

  void fetchPublishedReelsPage({ pageSize: effectivePageSize })
    .then((page) => {
      if (!disposed) {
        onUpdate({
          items: page.items,
          hasMore: page.hasMore,
          lastCursor: page.lastCursor,
        });
      }
    })
    .catch((err) => {
      if (!disposed) {
        if (onError) onError(err);
        else onUpdate({ items: [], hasMore: false, lastCursor: null });
      }
    });

  return () => {
    disposed = true;
  };
}

/**
 * Fetches a single published reel + matching paper by Firestore `slug` field first,
 * falling back to document ID (legacy `doiSlug` links) for /reel/:slug deep links.
 * Cached for 12 minutes (2 minutes for misses) with single-flight deduplication.
 */
export async function fetchFeedItemById(idOrSlug: string): Promise<FeedItem | null> {
  let decoded = idOrSlug;
  try {
    decoded = decodeURIComponent(idOrSlug);
  } catch {
    decoded = idOrSlug;
  }
  const rawTarget = decoded.trim();
  if (!rawTarget) return null;

  const cacheKey = `reel:${rawTarget.toLowerCase()}`;
  const cached = getCached<FeedItem | null>(cacheKey);
  if (cached.hit) {
    return cached.value;
  }

  return withSingleFlight(cacheKey, async () => {
    try {
      let reelSnap: { id: string; data: () => DocumentData } | null = null;

      // 1. Lookup against explicit Firestore `slug` field first
      try {
        const slugQuery = query(
          collection(db, 'reels'),
          where('slug', '==', rawTarget),
          limit(1)
        );
        const slugResults = await safeGetDocs(slugQuery, {
          cacheKey: `reel:slug:${rawTarget.toLowerCase()}`,
          ttlMs: DEFAULT_SAFE_TTL_MS,
        });
        if (!slugResults.empty) {
          const hit = slugResults.docs[0];
          const hitData = hit.data() as Partial<Reel>;
          if (hitData.status === 'published') {
            reelSnap = { id: hit.id, data: () => hit.data() };
          }
        }
      } catch (err) {
        if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) {
          return null;
        }
        // Fall through cleanly to document ID lookup if query index fails
      }

      // 2. Fallback: lookup by raw document ID
      if (!reelSnap) {
        const rawReelDoc = await safeGetDoc(doc(db, 'reels', rawTarget), {
          cacheKey: `reel:doc:${rawTarget.toLowerCase()}`,
          ttlMs: DEFAULT_SAFE_TTL_MS,
        });
        if (rawReelDoc.exists()) {
          const rawData = rawReelDoc.data() as Partial<Reel>;
          if (rawData.status === 'published') {
            reelSnap = { id: rawReelDoc.id, data: () => rawReelDoc.data() };
          }
        }
      }

      // 3. Fallback: lookup by normalized doiSlug document ID
      if (!reelSnap) {
        const doiSlug = toDoiSlug(rawTarget);
        if (doiSlug && doiSlug !== rawTarget) {
          const slugReelDoc = await safeGetDoc(doc(db, 'reels', doiSlug), {
            cacheKey: `reel:doc:${doiSlug.toLowerCase()}`,
            ttlMs: DEFAULT_SAFE_TTL_MS,
          });
          if (slugReelDoc.exists()) {
            const slugData = slugReelDoc.data() as Partial<Reel>;
            if (slugData.status === 'published') {
              reelSnap = { id: slugReelDoc.id, data: () => slugReelDoc.data() };
            }
          }
        }
      }

      if (!reelSnap) {
        setCached(cacheKey, null, MISS_CACHE_TTL_MS);
        return null;
      }
      const reelData = reelSnap.data() as Omit<Reel, 'id'>;
      const normalizedReel = normalizeReelDoc(reelSnap.id, reelData);

      const paperLookupId = normalizedReel.paperId || reelSnap.id;
      const hasSelfContainedMeta =
        (Array.isArray(normalizedReel.authors) && normalizedReel.authors.length > 0) ||
        Boolean(normalizedReel.seo?.factTable?.authors);
      const cachedPaper = getCached<Paper | null>(`paper:${paperLookupId}`);
      let paper: Paper;
      if (hasSelfContainedMeta) {
        paper = buildFallbackPaperFromReel(normalizedReel);
      } else if (cachedPaper.hit && cachedPaper.value) {
        if (cachedPaper.value.status === 'draft') return null;
        paper = cachedPaper.value;
      } else {
        const paperSnap = await safeGetDoc(doc(db, 'papers', paperLookupId), {
          cacheKey: `paper:doc:${paperLookupId}`,
          ttlMs: DEFAULT_SAFE_TTL_MS,
        });
        if (paperSnap.exists()) {
          const paperData = paperSnap.data() as Omit<Paper, 'id'>;
          if (paperData.status === 'draft') return null;
          paper = normalizePaperDoc(paperSnap.id, paperData);
          setCached(`paper:${paperLookupId}`, paper, DEFAULT_SAFE_TTL_MS);
        } else {
          setCached(`paper:${paperLookupId}`, null, MISS_CACHE_TTL_MS);
          paper = buildFallbackPaperFromReel(normalizedReel);
        }
      }

      const item: FeedItem = { paper, reel: normalizedReel };
      setCached(cacheKey, item, CLIENT_CACHE_TTL_MS);
      if (normalizedReel.slug) {
        setCached(`reel:${normalizedReel.slug.trim().toLowerCase()}`, item, CLIENT_CACHE_TTL_MS);
      }
      return item;
    } catch {
      return null;
    }
  });
}

function normalizeStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return Array.from(new Set(val.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)));
}

function normalizeUserProfileDoc(
  uid: string,
  data: Record<string, unknown>,
  fallbackUser?: Pick<User, 'email' | 'displayName'>
): UserProfile {
  return {
    uid,
    email: typeof data.email === 'string' && data.email ? data.email : (fallbackUser?.email ?? ''),
    displayName:
      typeof data.displayName === 'string' && data.displayName
        ? data.displayName
        : (fallbackUser?.displayName ?? fallbackUser?.email ?? 'Scholar'),
    interests: normalizeStringArray(data.interests),
    defaultDepth:
      data.defaultDepth === 'eli5' || data.defaultDepth === 'scholarly' || data.defaultDepth === 'practitioner'
        ? data.defaultDepth
        : 'practitioner',
    savedIds: normalizeStringArray(data.savedIds),
    likedIds: normalizeStringArray(data.likedIds),
    watchedIds: normalizeStringArray(data.watchedIds),
    generatedIds: normalizeStringArray(data.generatedIds),
    curiosityScore:
      typeof data.curiosityScore === 'number' && Number.isFinite(data.curiosityScore)
        ? Math.max(0, Math.floor(data.curiosityScore))
        : undefined,
    bitesReadIds: normalizeStringArray(data.bitesReadIds),
    seenBiteIds: normalizeStringArray(data.seenBiteIds),
    isAdmin: data.isAdmin === true || data.role === 'admin',
  };
}

/**
 * Loads or creates the signed-in user's profile in users/{uid} safely using merge:true
 * and never touches isAdmin or role on existing user documents.
 */
export async function getOrCreateUserProfile(
  user: User
): Promise<{ profile: UserProfile; isNewUser: boolean }> {
  const path = `users/${user.uid}`;
  let snap;
  try {
    snap = await safeGetDoc(doc(db, 'users', user.uid), {
      cacheKey: `user:profile:${user.uid}`,
      ttlMs: 30_000,
      skipCache: true,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (snap.exists()) {
    const data = snap.data() as Record<string, unknown>;
    return {
      profile: normalizeUserProfileDoc(user.uid, data, user),
      isNewUser: false,
    };
  }

  const defaults = buildDefaultUserProfile({
    uid: user.uid,
    email: user.email ?? '',
    displayName: user.displayName ?? user.email ?? 'Scholar',
  });

  try {
    await setDoc(
      doc(db, 'users', user.uid),
      {
        email: defaults.email,
        displayName: defaults.displayName,
        interests: [],
        savedIds: [],
        likedIds: [],
        generatedIds: [],
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  return {
    profile: { ...defaults, uid: user.uid, interests: [], generatedIds: [] },
    isNewUser: true,
  };
}

/**
 * Ensures users/{uid} exists with minimal safe fields (never touching isAdmin/role)
 * and does not overwrite existing arrays.
 */
export async function ensureUserProfileDocExists(user: User): Promise<void> {
  const userRef = doc(db, 'users', user.uid);
  const snap = await safeGetDoc(userRef, {
    cacheKey: `user:exists:${user.uid}`,
    ttlMs: DEFAULT_SAFE_TTL_MS,
  });
  if (snap.exists()) return;
  await setDoc(
    userRef,
    {
      email: user.email || '',
      displayName: user.displayName || '',
      interests: [],
      savedIds: [],
      likedIds: [],
      generatedIds: [],
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

/**
 * Attaches a real-time onSnapshot listener on users/{uid} so savedIds, likedIds,
 * watchedIds, interests, and generatedIds stay permanently synced across logins and devices.
 */
export function subscribeToUserProfile(
  user: Pick<User, 'uid' | 'email' | 'displayName'>,
  onUpdate: (profile: UserProfile) => void,
  onError?: (err: unknown) => void
): () => void {
  return onSnapshot(
    doc(db, 'users', user.uid),
    (snap) => {
      if (!snap.exists()) return;
      onUpdate(normalizeUserProfileDoc(user.uid, snap.data() as Record<string, unknown>, user));
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * Saves ONLY the user's selected research interests without touching isAdmin or role.
 */
export async function saveUserInterests(
  uid: string,
  interests: string[]
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        interests: Array.from(new Set(interests.map((x) => x.trim()).filter(Boolean))).slice(0, 60),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Updates user onboarding / preference fields.
 */
export async function saveUserPreferences(
  uid: string,
  updates: { interests: string[]; defaultDepth: ExplanationDepth }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        interests: updates.interests.slice(0, 60),
        defaultDepth: updates.defaultDepth,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Permanently toggles a reel ID inside users/{uid}.savedIds using arrayUnion/arrayRemove.
 */
export async function toggleUserSavedReel(
  uid: string,
  reelId: string,
  isCurrentlySaved: boolean
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        savedIds: isCurrentlySaved ? arrayRemove(reelId) : arrayUnion(reelId),
      },
      { merge: true }
    );
  } catch (err) {
    const info = extractFirebaseErrorInfo(err);
    console.error('Engagement update failed:', info.code, info.message);
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Permanently toggles a reel ID inside users/{uid}.likedIds using arrayUnion/arrayRemove.
 */
export async function toggleUserLikedReel(
  uid: string,
  reelId: string,
  isCurrentlyLiked: boolean
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        likedIds: isCurrentlyLiked ? arrayRemove(reelId) : arrayUnion(reelId),
      },
      { merge: true }
    );
  } catch (err) {
    const info = extractFirebaseErrorInfo(err);
    console.error('Engagement update failed:', info.code, info.message);
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Permanently records a watched/viewed reel ID into users/{uid}.watchedIds using arrayUnion
 * without touching isAdmin or role.
 */
export async function recordUserWatchedReel(uid: string, reelId: string): Promise<void> {
  if (!uid || !reelId) return;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        watchedIds: arrayUnion(reelId),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('Unable to record watched reel:', err);
  }
}

/**
 * Atomically increments or decrements reels/{reelDocId}.likeCount.
 * Sends strictly ONLY `likeCount` to match firestore.rules `hasOnly([...])` and re-throws on failure.
 */
export async function incrementReelLikeCount(reelDocId: string, delta: 1 | -1): Promise<void> {
  if (!reelDocId) throw new Error('Missing reel document ID.');
  try {
    await updateDoc(doc(db, 'reels', reelDocId), {
      likeCount: increment(delta),
    });
  } catch (err) {
    const info = extractFirebaseErrorInfo(err);
    console.error('Engagement update failed:', info.code, info.message);
    throw err;
  }
}

/**
 * Atomically increments or decrements reels/{reelDocId}.saveCount.
 * Sends strictly ONLY `saveCount` to match firestore.rules `hasOnly([...])` and re-throws on failure.
 */
export async function incrementReelSaveCount(reelDocId: string, delta: 1 | -1): Promise<void> {
  if (!reelDocId) throw new Error('Missing reel document ID.');
  try {
    await updateDoc(doc(db, 'reels', reelDocId), {
      saveCount: increment(delta),
    });
  } catch (err) {
    const info = extractFirebaseErrorInfo(err);
    console.error('Engagement update failed:', info.code, info.message);
    throw err;
  }
}

/**
 * Publicly readable fetch of comments on `reels/{reelDocId}/comments` ordered newest first (limit 50).
 */
export async function fetchReelComments(
  reelDocId: string,
  maxItems = 50,
  skipCache = true
): Promise<ReelComment[]> {
  if (!reelDocId) return [];
  const effectiveLimit = Math.min(50, Math.max(1, maxItems));
  const cacheKey = `comments:${reelDocId}`;

  if (!skipCache) {
    const cached = getCached<ReelComment[]>(cacheKey);
    if (cached.hit) return cached.value;
  }

  return withSingleFlight(cacheKey, async () => {
    const commentsQuery = query(
      collection(db, 'reels', reelDocId, 'comments'),
      orderBy('createdAt', 'desc'),
      limit(effectiveLimit)
    );
    const snap = await safeGetDocs(commentsQuery, {
      cacheKey: `comments:snap:${reelDocId}:${effectiveLimit}`,
      ttlMs: COMMENTS_CACHE_TTL_MS,
      skipCache,
    });
    const comments: ReelComment[] = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        reelId: typeof data.reelId === 'string' && data.reelId.trim() ? data.reelId.trim() : reelDocId,
        uid: typeof data.uid === 'string' ? data.uid : '',
        authorName:
          typeof data.authorName === 'string' && data.authorName.trim()
            ? data.authorName.trim()
            : 'Researcher',
        authorPhotoURL: typeof data.authorPhotoURL === 'string' ? data.authorPhotoURL : '',
        text: typeof data.text === 'string' ? data.text : '',
        createdAtMs: parseFirestoreTimestampMs(data.createdAt) || Date.now(),
      };
    });
    setCached(cacheKey, comments, COMMENTS_CACHE_TTL_MS);
    return comments;
  });
}

/**
 * Compatibility wrapper replacing live `onSnapshot` listeners on public comments with a
 * single one-time `getDocs` call (limit 50).
 */
export function subscribeToReelComments(
  reelDocId: string,
  onUpdate: (comments: ReelComment[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!reelDocId) {
    onUpdate([]);
    return () => {};
  }
  let disposed = false;
  void fetchReelComments(reelDocId, 50, true)
    .then((comments) => {
      if (!disposed) onUpdate(comments);
    })
    .catch((err) => {
      if (!disposed) {
        if (onError) onError(err);
        else console.warn('Unable to load reel comments:', err);
      }
    });
  return () => {
    disposed = true;
  };
}

/**
 * Writes a new comment to `reels/{reelDocId}/comments`, invalidates cache,
 * and atomically increments ONLY `reels/{reelDocId}.commentCount`.
 */
export async function addReelComment(params: {
  reelId: string;
  uid: string;
  authorName: string;
  authorPhotoURL?: string;
  text: string;
}): Promise<ReelComment> {
  const reelDocId = params.reelId.trim();
  const validation = validateCommentText(params.text);
  if (!reelDocId || !params.uid) {
    throw new Error('Could not post comment. Please try again.');
  }
  if (!validation.valid) {
    throw new Error(validation.error || 'Could not post comment. Please try again.');
  }
  const authorName = (params.authorName || 'Researcher').trim().slice(0, 120);
  const authorPhotoURL = typeof params.authorPhotoURL === 'string' ? params.authorPhotoURL : '';
  const path = `reels/${reelDocId}/comments`;
  let createdId = '';
  try {
    const docRef = await addDoc(collection(db, 'reels', reelDocId, 'comments'), {
      reelId: reelDocId,
      uid: params.uid,
      authorName,
      authorPhotoURL,
      text: validation.text,
      createdAt: serverTimestamp(),
    });
    createdId = docRef.id;
  } catch (err) {
    const info = extractFirebaseErrorInfo(err);
    console.error('Comment write failed:', info.code, info.message);
    handleFirestoreError(err, OperationType.CREATE, path);
    throw err;
  }

  invalidateFirestoreSafeCache(`comments:${reelDocId}`);
  invalidateFirestoreSafeCache(`comments:snap:${reelDocId}`);

  try {
    await updateDoc(doc(db, 'reels', reelDocId), {
      commentCount: increment(1),
    });
  } catch (err) {
    const info = extractFirebaseErrorInfo(err);
    console.error('Engagement update failed:', info.code, info.message);
  }

  return {
    id: createdId,
    reelId: reelDocId,
    uid: params.uid,
    authorName,
    authorPhotoURL,
    text: validation.text,
    createdAtMs: Date.now(),
  };
}

/**
 * Deletes a comment from `reels/{reelDocId}/comments/{commentId}` (owner or admin),
 * invalidates comment cache, and decrements ONLY `reels/{reelDocId}.commentCount`.
 */
export async function deleteReelComment(reelDocId: string, commentId: string): Promise<void> {
  const cleanReelId = reelDocId.trim();
  const cleanCommentId = commentId.trim();
  if (!cleanReelId || !cleanCommentId) return;

  try {
    await deleteDoc(doc(db, 'reels', cleanReelId, 'comments', cleanCommentId));
  } catch (err) {
    const info = extractFirebaseErrorInfo(err);
    console.error('Comment delete failed:', info.code, info.message);
    throw err;
  }

  invalidateFirestoreSafeCache(`comments:${cleanReelId}`);
  invalidateFirestoreSafeCache(`comments:snap:${cleanReelId}`);

  try {
    await updateDoc(doc(db, 'reels', cleanReelId), {
      commentCount: increment(-1),
    });
  } catch (err) {
    const info = extractFirebaseErrorInfo(err);
    console.error('Engagement update failed:', info.code, info.message);
  }
}

/**
 * Permanently links a newly generated reel doiSlug to users/{uid} (both generatedIds and savedIds)
 * using setDoc(..., { merge: true }) without touching isAdmin or role.
 */
export async function linkGeneratedReelToUser(
  uid: string,
  doiSlug: string,
  meta: { email?: string | null; displayName?: string | null }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        generatedIds: arrayUnion(doiSlug),
        savedIds: arrayUnion(doiSlug),
        email: meta.email || '',
        displayName: meta.displayName || '',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Updates user savedIds / likedIds / watchedIds in users/{uid} safely with merge:true.
 */
export async function updateUserReelLists(
  uid: string,
  updates: Partial<Pick<UserProfile, 'savedIds' | 'likedIds' | 'watchedIds' | 'generatedIds'>>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        ...updates,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Checks whether the First-Admin Bootstrap sentinel (agent_config/admin_claim) exists.
 */
export async function checkAdminClaimStatus(): Promise<{ claimed: boolean; adminUid: string | null }> {
  const path = 'agent_config/admin_claim';
  try {
    const snap = await safeGetDoc(doc(db, 'agent_config', 'admin_claim'), {
      cacheKey: 'agent_config:admin_claim',
      ttlMs: DEFAULT_SAFE_TTL_MS,
    });
    if (!snap.exists()) {
      return { claimed: false, adminUid: null };
    }
    const data = snap.data() as { adminUid?: string };
    return { claimed: true, adminUid: data.adminUid ?? null };
  } catch (err) {
    if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) {
      return { claimed: false, adminUid: null };
    }
    handleFirestoreError(err, OperationType.GET, path);
  }
}

/**
 * Atomically claims First-Admin status if agent_config/admin_claim does not exist yet.
 */
export async function claimFirstAdmin(uid: string): Promise<void> {
  const path = 'agent_config/admin_claim';
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'agent_config', 'admin_claim'), {
      adminUid: uid,
      claimedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', uid), {
      isAdmin: true,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Seeds the 5 rich multi-scene demo reels (plus corresponding papers) into Firestore once
 * without overwriting any existing documents, using status: "published" and serverTimestamp().
 */
export async function seedDemoReelsToFirestore(): Promise<number> {
  const path = 'papers & reels (demo seed)';
  try {
    const existingChecks = await Promise.all(
      DEMO_FEED_ITEMS.map(async (item) => {
        const slug = resolveUniquePaperSlug(item.paper);
        const [pSnap, rSnap] = await Promise.all([
          safeGetDoc(doc(db, 'papers', slug), {
            cacheKey: `seed:paper:${slug}`,
            skipCache: true,
          }).catch(() => null),
          safeGetDoc(doc(db, 'reels', slug), {
            cacheKey: `seed:reel:${slug}`,
            skipCache: true,
          }).catch(() => null),
        ]);
        return {
          item,
          slug,
          paperExists: Boolean(pSnap?.exists()),
          reelExists: Boolean(rSnap?.exists()),
        };
      })
    );

    const toInsert = existingChecks.filter((entry) => !entry.paperExists || !entry.reelExists);
    if (toInsert.length === 0) {
      return 0;
    }

    const batch = writeBatch(db);
    for (const { item, slug, paperExists, reelExists } of toInsert) {
      if (!paperExists) {
        const paperPayload = sanitizePaperForFirestore({
          ...item.paper,
          status: 'published',
          createdAt: serverTimestamp(),
        });
        batch.set(doc(db, 'papers', slug), paperPayload);
      }
      if (!reelExists) {
        const reelPayload = sanitizeReelForFirestore(
          {
            ...item.reel,
            paperId: slug,
            status: 'published',
            publishedAt: serverTimestamp() as unknown as string,
            createdAt: serverTimestamp(),
          },
          { ...item.paper, status: 'published' }
        );
        batch.set(doc(db, 'reels', slug), reelPayload);
      }
    }
    await batch.commit();
    return toInsert.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export interface ReelCreatorInfo {
  uid: string;
  name: string;
  source: 'user' | 'admin' | 'bot' | 'agent' | 'seed';
}

/**
 * Checks whether a reel already exists in Firestore at reels/{doiSlug}.
 * If present, returns the hydrated FeedItem so callers open it instead of overwriting.
 */
export async function checkExistingReelInFirestore(paperOrSlug: string): Promise<FeedItem | null> {
  const slug = toDoiSlug(paperOrSlug);
  const reelSnap = await safeGetDoc(doc(db, 'reels', slug), {
    cacheKey: `check:reel:${slug}`,
    skipCache: true,
  });
  if (!reelSnap.exists()) return null;
  const reel = normalizeReelDoc(reelSnap.id, reelSnap.data() as Omit<Reel, 'id'>);
  const paperSnap = await safeGetDoc(doc(db, 'papers', slug), {
    cacheKey: `check:paper:${slug}`,
    skipCache: true,
  }).catch(() => null);
  const paper =
    paperSnap && paperSnap.exists()
      ? normalizePaperDoc(paperSnap.id, paperSnap.data() as Omit<Paper, 'id'>)
      : buildFallbackPaperFromReel(reel);
  return { paper, reel };
}

/**
 * Permanently publishes a brand-new user-generated paper + reel to Firestore without ever overwriting
 * existing reels. Checks reels/{doiSlug} first; if it already exists, returns { alreadyExisted: true, existingItem }.
 */
export async function publishNewPaperAndReelToFirestore(
  item: FeedItem,
  creator: ReelCreatorInfo
): Promise<{ slug: string; alreadyExisted: boolean; existingItem?: FeedItem }> {
  const slug = resolveUniquePaperSlug(item.paper);
  const path = `papers/${slug}`;
  try {
    const existingReelSnap = await safeGetDoc(doc(db, 'reels', slug), {
      cacheKey: `publish:reel:${slug}`,
      skipCache: true,
    });
    if (existingReelSnap.exists()) {
      const reel = normalizeReelDoc(
        existingReelSnap.id,
        existingReelSnap.data() as Omit<Reel, 'id'>
      );
      const existingPaperSnap = await safeGetDoc(doc(db, 'papers', slug), {
        cacheKey: `publish:paper:${slug}`,
        skipCache: true,
      }).catch(() => null);
      const paper =
        existingPaperSnap && existingPaperSnap.exists()
          ? normalizePaperDoc(existingPaperSnap.id, existingPaperSnap.data() as Omit<Paper, 'id'>)
          : buildFallbackPaperFromReel(reel);
      return {
        slug,
        alreadyExisted: true,
        existingItem: { paper, reel },
      };
    }

    const existingPaperSnap = await safeGetDoc(doc(db, 'papers', slug), {
      cacheKey: `publish:paper:${slug}`,
      skipCache: true,
    });
    const creatorName = (creator.name || 'Community Scholar').trim().slice(0, 120);
    const creatorUid = creator.uid.trim().slice(0, 128);

    const batch = writeBatch(db);
    if (!existingPaperSnap.exists()) {
      batch.set(
        doc(db, 'papers', slug),
        sanitizePaperForFirestore({
          ...item.paper,
          status: 'published',
          createdAt: serverTimestamp(),
          createdByUid: creatorUid,
          createdByName: creatorName,
          createdSource: creator.source,
        })
      );
    }

    batch.set(
      doc(db, 'reels', slug),
      sanitizeReelForFirestore(
        {
          ...item.reel,
          paperId: slug,
          status: 'published',
          likeCount: 0,
          saveCount: 0,
          commentCount: 0,
          publishedAt: serverTimestamp() as unknown as string,
          createdAt: serverTimestamp(),
          createdByUid: creatorUid,
          createdByName: creatorName,
          createdSource: creator.source,
        },
        {
          ...item.paper,
          status: 'published',
          createdByUid: creatorUid,
          createdByName: creatorName,
          createdSource: creator.source,
        }
      )
    );

    await batch.commit();
    return { slug, alreadyExisted: false };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

/**
 * Saves a newly synthesized paper + reel to Firestore (admin only when updating existing docs)
 * keyed by its unique doiSlug. Uses serverTimestamp() for reel.publishedAt & createdAt so newly
 * added reels sort to the top.
 */
export async function publishPaperAndReelToFirestore(
  item: FeedItem,
  creator?: ReelCreatorInfo
): Promise<string> {
  const slug = resolveUniquePaperSlug(item.paper);
  const path = `papers/${slug}`;
  try {
    const [existingPaperSnap, existingReelSnap] = await Promise.all([
      safeGetDoc(doc(db, 'papers', slug), {
        cacheKey: `adminPublish:paper:${slug}`,
        skipCache: true,
      }).catch(() => null),
      safeGetDoc(doc(db, 'reels', slug), {
        cacheKey: `adminPublish:reel:${slug}`,
        skipCache: true,
      }).catch(() => null),
    ]);

    const paperCreatedAt =
      existingPaperSnap && existingPaperSnap.exists()
        ? (existingPaperSnap.data()?.createdAt ?? serverTimestamp())
        : serverTimestamp();
    const reelCreatedAt =
      existingReelSnap && existingReelSnap.exists()
        ? existingReelSnap.data()?.createdAt
        : serverTimestamp();

    const creatorMeta = creator
      ? {
          createdByUid: creator.uid.trim().slice(0, 128),
          createdByName: (creator.name || 'Community Scholar').trim().slice(0, 120),
          createdSource: creator.source,
        }
      : {};

    const batch = writeBatch(db);
    batch.set(
      doc(db, 'papers', slug),
      sanitizePaperForFirestore({
        ...item.paper,
        createdAt: paperCreatedAt,
        ...creatorMeta,
      })
    );
    batch.set(
      doc(db, 'reels', slug),
      sanitizeReelForFirestore(
        {
          ...item.reel,
          paperId: slug,
          publishedAt: serverTimestamp() as unknown as string,
          ...(reelCreatedAt !== undefined ? { createdAt: reelCreatedAt } : {}),
          ...creatorMeta,
        },
        {
          ...item.paper,
          ...creatorMeta,
        }
      )
    );
    await batch.commit();
    return slug;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function incrementReelView(reelId: string): Promise<void> {
  const slug = toDoiSlug(reelId);
  try {
    await updateDoc(doc(db, 'reels', slug), {
      viewCount: increment(1),
    });
  } catch {
    // View counter updates are restricted to admins in production rules; ignore silently for readers.
  }
}

/**
 * Silently persists newly synthesized single-track audio metadata onto Firestore reels/{doiSlug}
 * when an authenticated (non-anonymous) user triggers lazy upgrade for an older reel.
 * Wrapped in try/catch so playback is never blocked (e.g. if firestore.rules restricts non-admin updates).
 */
export async function persistReelAudioMetadata(
  reelId: string,
  payload: {
    audioUrl: string;
    audioDurationSec?: number;
    audioModel?: string;
    sceneTimings?: Array<{ sceneId: string; startSec: number; endSec: number }>;
  }
): Promise<boolean> {
  const activeUser = auth.currentUser;
  if (!activeUser || activeUser.isAnonymous) return false;
  if (!isValidPublicAudioUrl(payload.audioUrl)) return false;

  const slug = toDoiSlug(reelId);
  if (!slug) return false;

  const updateFields: Record<string, unknown> = {
    audioUrl: payload.audioUrl.trim(),
  };
  if (
    typeof payload.audioDurationSec === 'number' &&
    Number.isFinite(payload.audioDurationSec) &&
    payload.audioDurationSec > 0
  ) {
    updateFields.audioDurationSec = Number(payload.audioDurationSec.toFixed(2));
  }
  const normalizedTimings = normalizeSceneTimings(payload.sceneTimings);
  if (normalizedTimings) {
    updateFields.sceneTimings = normalizedTimings;
  }
  if (typeof payload.audioModel === 'string' && payload.audioModel.trim()) {
    updateFields.audioModel = payload.audioModel.trim().slice(0, 80);
  }

  try {
    await updateDoc(doc(db, 'reels', slug), updateFields);
    return true;
  } catch {
    // Silent by design: if rules restrict updateDoc for non-admins, Supabase HEAD check still serves the cached MP3.
    return false;
  }
}

export async function flagReelForFactCheck(
  reelId: string,
  reason = 'Requested editorial fact-check review'
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sign in with Google to submit a fact-check report.');
  }
  const slug = toDoiSlug(reelId);
  const path = `reels/${slug}/flags`;
  const cleanReason = reason.trim().slice(0, 500) || 'Requested editorial fact-check review';
  const safeReason = cleanReason.length < 3 ? 'Requested editorial fact-check review' : cleanReason;
  try {
    await addDoc(collection(db, 'reels', slug, 'flags'), {
      reelId: slug,
      reporterUid: uid,
      reason: safeReason,
      status: 'open',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchOpenReelFlagsForAdmin(maxItems = 50): Promise<ReelFlag[]> {
  try {
    const snap = await safeGetDocs(
      query(collectionGroup(db, 'flags'), where('status', '==', 'open'), limit(maxItems)),
      {
        cacheKey: `admin:flags:${maxItems}`,
        ttlMs: ADMIN_READ_TTL_MS,
      }
    );
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<ReelFlag, 'id'>),
      id: d.id,
    }));
  } catch {
    return [];
  }
}

export async function resolveReelFlag(reelId: string, flagId: string): Promise<void> {
  const slug = toDoiSlug(reelId);
  const path = `reels/${slug}/flags/${flagId}`;
  try {
    await updateDoc(doc(db, 'reels', slug, 'flags', flagId), {
      status: 'resolved',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export const DEFAULT_AGENT_CONFIG: AgentConfig = {
  autoRefreshHours: 6,
  papersPerBatch: 2,
  targetDomains: [
    'Computer Science',
    'Energy',
    'Biochemistry, Genetics and Molecular Biology',
    'Health Sciences',
  ],
  customKeywords: ['test-time compute', 'solid-state'],
  autoPublish: true,
  lastCrawlAt: '2026-12-17T00:00:00Z',
  activeSources: ['arXiv', 'OpenAlex'],
};

export async function loadAgentConfig(): Promise<AgentConfig | null> {
  const path = 'agent_config/global';
  try {
    const snap = await safeGetDoc(doc(db, 'agent_config', 'global'), {
      cacheKey: 'agent_config:global',
      ttlMs: ADMIN_READ_TTL_MS,
    });
    if (!snap.exists()) return null;
    return snap.data() as AgentConfig;
  } catch (err) {
    if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) return null;
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveAgentConfig(config: AgentConfig): Promise<void> {
  const path = 'agent_config/global';
  try {
    await setDoc(doc(db, 'agent_config', 'global'), {
      autoRefreshHours: Math.min(168, Math.max(1, Math.round(config.autoRefreshHours))),
      papersPerBatch: Math.min(20, Math.max(1, Math.round(config.papersPerBatch))),
      targetDomains: config.targetDomains.slice(0, 20),
      customKeywords: config.customKeywords.slice(0, 20),
      autoPublish: Boolean(config.autoPublish),
      lastCrawlAt: config.lastCrawlAt.slice(0, 64),
      activeSources: config.activeSources.slice(0, 10),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Fetches all papers (draft + published) and reels for the Admin Agent Studio queues.
 */
export async function fetchAllPapersAndReelsForAdmin(maxItems = 50): Promise<FeedItem[]> {
  let paperSnap;
  let reelSnap;
  try {
    paperSnap = await safeGetDocs(query(collection(db, 'papers'), limit(maxItems)), {
      cacheKey: `admin:papers:${maxItems}`,
      ttlMs: ADMIN_READ_TTL_MS,
    });
  } catch (err) {
    if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) return [];
    handleFirestoreError(err, OperationType.LIST, 'papers');
  }
  try {
    reelSnap = await safeGetDocs(query(collection(db, 'reels'), limit(maxItems)), {
      cacheKey: `admin:reels:${maxItems}`,
      ttlMs: ADMIN_READ_TTL_MS,
    });
  } catch (err) {
    if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) return [];
    handleFirestoreError(err, OperationType.LIST, 'reels');
  }

  const paperMap = new Map<string, Paper>();
  paperSnap.forEach((docSnap) => {
    paperMap.set(
      docSnap.id,
      normalizePaperDoc(docSnap.id, docSnap.data() as Omit<Paper, 'id'>)
    );
  });

  const items: FeedItem[] = [];
  reelSnap.forEach((docSnap) => {
    const reelData = docSnap.data() as Omit<Reel, 'id'>;
    const paper = paperMap.get(docSnap.id) ?? paperMap.get(reelData.paperId);
    if (paper) {
      items.push({
        paper,
        reel: normalizeReelDoc(docSnap.id, reelData),
      });
    }
  });

  return items;
}

/**
 * Reads existing paper document IDs (doiSlugs) from Firestore for Scout deduplication.
 */
export async function fetchExistingDoiSlugs(maxItems = 200): Promise<string[]> {
  try {
    const snap = await safeGetDocs(query(collection(db, 'papers'), limit(maxItems)), {
      cacheKey: `admin:doiSlugs:${maxItems}`,
      ttlMs: ADMIN_READ_TTL_MS,
    });
    return snap.docs.map((d) => d.id);
  } catch (err) {
    if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) return [];
    handleFirestoreError(err, OperationType.LIST, 'papers');
  }
}

/**
 * Approves a draft paper + reel and publishes it to the live public feed.
 */
export async function approveAndPublishDraftReel(paperId: string): Promise<void> {
  const slug = toDoiSlug(paperId);
  const path = `papers/${slug}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'papers', slug), {
      status: 'published',
    });
    batch.update(doc(db, 'reels', slug), {
      status: 'published',
      publishedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Deletes a paper and its matching reel document from Firestore (admin only).
 */
export async function deletePaperAndReelFromFirestore(paperId: string): Promise<void> {
  const slug = toDoiSlug(paperId);
  const path = `papers/${slug}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'papers', slug));
    batch.delete(doc(db, 'reels', slug));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

const ADMIN_FEEDBACK_CACHE_KEY = 'admin:feedback:inbox';

export async function submitUserFeedback(input: {
  category: import('../types/scholar').FeedbackCategory;
  message: string;
  email?: string;
  name?: string;
}): Promise<string> {
  const cleanMessage = input.message.trim().slice(0, 2500);
  if (cleanMessage.length < 5) {
    throw new Error('Please write at least 5 characters.');
  }
  const cleanEmail = (input.email || '').trim().slice(0, 160);
  const cleanName = (input.name || '').trim().slice(0, 80);
  const activeUser = auth.currentUser;
  const isSignedIn = Boolean(activeUser && !activeUser.isAnonymous);

  try {
    const docRef = await addDoc(collection(db, 'feedback'), {
      category: input.category,
      message: cleanMessage,
      email: cleanEmail,
      name: cleanName,
      uid: isSignedIn && activeUser ? activeUser.uid : null,
      isSignedIn,
      pagePath: typeof window !== 'undefined' ? window.location.pathname : '/',
      status: 'new',
      createdAt: serverTimestamp(),
    });
    invalidateCache(ADMIN_FEEDBACK_CACHE_KEY);
    return docRef.id;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'permission-denied') {
      throw new Error(
        'Feedback could not be saved because Firestore rules for the "feedback" collection have not been enabled yet.'
      );
    }
    throw new Error('Unable to send feedback right now. Please try again shortly.');
  }
}

export async function fetchFeedbackInboxForAdmin(
  options?: { maxItems?: number; skipCache?: boolean }
): Promise<import('../types/scholar').FeedbackEntry[]> {
  const maxItems = options?.maxItems ?? 100;
  try {
    const q = query(
      collection(db, 'feedback'),
      orderBy('createdAt', 'desc'),
      limit(maxItems)
    );
    const snap = await safeGetDocs(q, {
      cacheKey: ADMIN_FEEDBACK_CACHE_KEY,
      ttlMs: ADMIN_READ_TTL_MS,
      skipCache: options?.skipCache,
    });
    return snap.docs.map((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      return {
        id: docSnap.id,
        category:
          (data.category as import('../types/scholar').FeedbackCategory) || 'General Suggestion',
        message: typeof data.message === 'string' ? data.message : '',
        email: typeof data.email === 'string' ? data.email : '',
        name: typeof data.name === 'string' ? data.name : '',
        uid: typeof data.uid === 'string' ? data.uid : null,
        isSignedIn: Boolean(data.isSignedIn),
        pagePath: typeof data.pagePath === 'string' ? data.pagePath : '/',
        status: data.status === 'reviewed' ? 'reviewed' : 'new',
        createdAtMs: parseFirestoreTimestampMs(data.createdAt) || Date.now(),
      };
    });
  } catch (err) {
    if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) return [];
    const code = (err as { code?: string })?.code;
    if (code === 'permission-denied') {
      throw new Error(
        'Firestore rules need a "match /feedback/{feedbackId}" rule allowing admin read/update/delete.'
      );
    }
    handleFirestoreError(err, OperationType.LIST, 'feedback');
  }
}

export async function updateFeedbackStatus(
  feedbackId: string,
  status: import('../types/scholar').FeedbackStatus
): Promise<void> {
  try {
    await updateDoc(doc(db, 'feedback', feedbackId), { status });
    invalidateCache(ADMIN_FEEDBACK_CACHE_KEY);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `feedback/${feedbackId}`);
  }
}

export async function deleteFeedbackEntry(feedbackId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'feedback', feedbackId));
    invalidateCache(ADMIN_FEEDBACK_CACHE_KEY);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `feedback/${feedbackId}`);
  }
}

const PUBLIC_KNOWLEDGE_BITES_CACHE_PREFIX = 'public:knowledge_bites';

export async function fetchKnowledgeBites(
  options?: { maxItems?: number; skipCache?: boolean }
): Promise<import('../types/scholar').KnowledgeBite[]> {
  const maxItems = Math.min(200, Math.max(1, options?.maxItems ?? 60));
  const { normalizeKnowledgeBiteDoc } = await import('./knowledgeBites');
  try {
    const q = query(
      collection(db, 'knowledge_bites'),
      orderBy('createdAt', 'desc'),
      limit(maxItems)
    );
    const snap = await safeGetDocs(q, {
      cacheKey: `${PUBLIC_KNOWLEDGE_BITES_CACHE_PREFIX}:list:${maxItems}`,
      ttlMs: CLIENT_CACHE_TTL_MS,
      skipCache: options?.skipCache,
    });
    return snap.docs.map((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      return normalizeKnowledgeBiteDoc(
        docSnap.id,
        data,
        parseFirestoreTimestampMs(data.createdAt) || Date.now()
      );
    });
  } catch (err) {
    if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) return [];
    const code = (err as { code?: string })?.code;
    if (code === 'permission-denied') return [];
    // Fallback without orderBy in case createdAt index/field is absent on an older doc
    try {
      const fallbackSnap = await safeGetDocs(
        query(collection(db, 'knowledge_bites'), limit(maxItems)),
        {
          cacheKey: `${PUBLIC_KNOWLEDGE_BITES_CACHE_PREFIX}:list:unordered:${maxItems}`,
          ttlMs: CLIENT_CACHE_TTL_MS,
          skipCache: options?.skipCache,
        }
      );
      return fallbackSnap.docs
        .map((docSnap) => {
          const data = docSnap.data() as Record<string, unknown>;
          return normalizeKnowledgeBiteDoc(
            docSnap.id,
            data,
            parseFirestoreTimestampMs(data.createdAt) || 0
          );
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
    } catch {
      return [];
    }
  }
}

/**
 * Strictly READ-ONLY loader for the Knowledge Box swipe deck.
 * Reads `stats/bites_catalog` first (1 read unit). If absent or empty, falls back
 * cleanly to `fetchKnowledgeBites({ maxItems: 100 })`.
 */
export async function fetchKnowledgeBitesDeck(
  options?: { skipCache?: boolean }
): Promise<import('../types/scholar').KnowledgeBite[]> {
  const { normalizeKnowledgeBiteDoc } = await import('./knowledgeBites');
  try {
    const snap = await safeGetDoc(doc(db, 'stats', 'bites_catalog'), {
      cacheKey: 'stats:bites_catalog',
      ttlMs: CLIENT_CACHE_TTL_MS,
      skipCache: options?.skipCache,
    });
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      const rawList = Array.isArray(data.bites)
        ? data.bites
        : Array.isArray(data.entries)
          ? data.entries
          : Array.isArray(data.items)
            ? data.items
            : [];
      const normalized = rawList
        .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
        .map((entry, idx) => {
          const id = String(entry.reelId || entry.id || entry.reelSlug || `bite-${idx}`).trim();
          return normalizeKnowledgeBiteDoc(
            id,
            entry,
            parseFirestoreTimestampMs(entry.createdAt) || Number(entry.createdAtMs) || 0
          );
        })
        .filter((b) => Boolean(b.reelId && b.headline));
      if (normalized.length > 0) {
        return normalized;
      }
    }
  } catch (err) {
    if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) return [];
    // Fall through to knowledge_bites collection read
  }

  return fetchKnowledgeBites({ maxItems: 100, skipCache: options?.skipCache });
}

export interface KnowledgeBitesBatchResult {
  source: 'catalog' | 'firestore';
  items: import('../types/scholar').KnowledgeBite[];
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  orderedByCreatedAt: boolean;
  fetchedFromServer?: boolean;
}

const BITES_CATALOG_SESSION_KEY = 'scholarreel_bites_catalog_v1';
const BITES_CATALOG_SESSION_TTL_MS = 5 * 60 * 1000; // 5 minutes

let memoryBitesCatalogCache: {
  items: import('../types/scholar').KnowledgeBite[];
  expiresAt: number;
} | null = null;

function readCachedBitesCatalog(): import('../types/scholar').KnowledgeBite[] | null {
  const now = Date.now();
  if (memoryBitesCatalogCache && now < memoryBitesCatalogCache.expiresAt && memoryBitesCatalogCache.items.length > 0) {
    return memoryBitesCatalogCache.items;
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(BITES_CATALOG_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      items?: import('../types/scholar').KnowledgeBite[];
      expiresAt?: number;
    };
    if (
      Array.isArray(parsed.items) &&
      parsed.items.length > 0 &&
      typeof parsed.expiresAt === 'number' &&
      now < parsed.expiresAt
    ) {
      memoryBitesCatalogCache = { items: parsed.items, expiresAt: parsed.expiresAt };
      return parsed.items;
    }
  } catch {
    // Ignore sessionStorage parse/quota errors
  }
  return null;
}

function writeCachedBitesCatalog(items: import('../types/scholar').KnowledgeBite[]): void {
  if (items.length === 0) return;
  const expiresAt = Date.now() + BITES_CATALOG_SESSION_TTL_MS;
  memoryBitesCatalogCache = { items, expiresAt };
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      BITES_CATALOG_SESSION_KEY,
      JSON.stringify({ items, expiresAt })
    );
  } catch {
    // Ignore sessionStorage quota errors
  }
}

/**
 * Strictly READ-ONLY initial loader for the 10-bite Knowledge Box deck.
 * - Primary path: reads `stats/bites_catalog` (5-minute memory + sessionStorage cache).
 *   When `seenIds` is supplied and fewer than `minUnseen` (default `batchSize`) unseen bites
 *   exist in the cached catalog, automatically ignores the stale cache and fetches fresh
 *   via `getDocFromServer` (falling back to `getDoc` only on offline/network errors).
 * - Fallback path: queries `knowledge_bites` with strict `limit(10)` and `startAfter(lastCursor)`
 *   ONLY if `stats/bites_catalog` does not exist or is empty.
 */
export async function fetchKnowledgeBitesInitialBatch(
  batchSize = 10,
  options?: {
    skipCache?: boolean;
    forceServer?: boolean;
    seenIds?: ReadonlySet<string>;
    minUnseen?: number;
  }
): Promise<KnowledgeBitesBatchResult> {
  const safeLimit = Math.min(25, Math.max(1, batchSize));
  const minUnseen = options?.minUnseen ?? safeLimit;
  const { countUnseenBites, dedupeBitesByReelId, normalizeKnowledgeBiteDoc } = await import(
    './knowledgeBites'
  );

  let staleCacheBypassed = false;

  // 0. 5-min memory + sessionStorage cache (bypassed if forceServer/skipCache OR < minUnseen unseen bites remain)
  if (!options?.forceServer && !options?.skipCache) {
    const cachedCatalog = readCachedBitesCatalog();
    if (cachedCatalog && cachedCatalog.length > 0) {
      const hasEnoughUnseen =
        !options?.seenIds || countUnseenBites(cachedCatalog, options.seenIds) >= minUnseen;
      if (hasEnoughUnseen) {
        return {
          source: 'catalog',
          items: cachedCatalog,
          lastCursor: null,
          hasMore: cachedCatalog.length > safeLimit,
          orderedByCreatedAt: false,
          fetchedFromServer: false,
        };
      }
      staleCacheBypassed = true;
    }
  }

  const shouldForceServer = Boolean(
    options?.forceServer || options?.skipCache || staleCacheBypassed
  );

  // 1. Primary path: stats/bites_catalog (1 read unit; getDocFromServer when forcing fresh fetch)
  try {
    const catalogRef = doc(db, 'stats', 'bites_catalog');
    let snap;
    let fetchedFromServer = false;

    if (shouldForceServer) {
      try {
        snap = await getDocFromServer(catalogRef);
        fetchedFromServer = true;
      } catch (serverErr) {
        if (isCircuitBreakerError(serverErr) || isQuotaExhaustedError(serverErr)) {
          throw serverErr;
        }
        // Offline / transient network fallback only
        snap = await getDoc(catalogRef);
      }
    } else {
      snap = await safeGetDoc(catalogRef, {
        cacheKey: 'stats:bites_catalog',
        ttlMs: BITES_CATALOG_SESSION_TTL_MS,
      });
      fetchedFromServer = true;
    }

    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      const rawList = Array.isArray(data.bites)
        ? data.bites
        : Array.isArray(data.entries)
          ? data.entries
          : Array.isArray(data.items)
            ? data.items
            : [];
      const normalized = dedupeBitesByReelId(
        rawList
          .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
          .map((entry, idx) => {
            const id = String(entry.reelId || entry.id || entry.biteSlug || entry.reelSlug || `bite-${idx}`).trim();
            return normalizeKnowledgeBiteDoc(
              id,
              entry,
              parseFirestoreTimestampMs(entry.createdAt) ||
                parseFirestoreTimestampMs(entry.updatedAt) ||
                Number(entry.createdAtMs) ||
                0
            );
          })
          .filter((b) => Boolean(b.reelId && b.headline))
      );
      if (normalized.length > 0) {
        writeCachedBitesCatalog(normalized);
        invalidateCache('stats:bites_catalog');
        return {
          source: 'catalog',
          items: normalized,
          lastCursor: null,
          hasMore: normalized.length > safeLimit,
          orderedByCreatedAt: false,
          fetchedFromServer,
        };
      }
    }
  } catch (err) {
    if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) {
      return {
        source: 'firestore',
        items: [],
        lastCursor: null,
        hasMore: false,
        orderedByCreatedAt: true,
        fetchedFromServer: false,
      };
    }
    // Fall through to strict limit(10) query on knowledge_bites
  }

  // 2. Fallback path: strict limit(10) query with cursor
  try {
    const q = query(
      collection(db, 'knowledge_bites'),
      orderBy('createdAt', 'desc'),
      limit(safeLimit)
    );
    const snap = await safeGetDocs(q, {
      cacheKey: `${PUBLIC_KNOWLEDGE_BITES_CACHE_PREFIX}:batch:first:${safeLimit}`,
      ttlMs: CLIENT_CACHE_TTL_MS,
      skipCache: options?.skipCache,
    });
    const docs = snap.docs;
    const items = docs.map((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      return normalizeKnowledgeBiteDoc(
        docSnap.id,
        data,
        parseFirestoreTimestampMs(data.createdAt) || Date.now()
      );
    });
    return {
      source: 'firestore',
      items,
      lastCursor: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore: docs.length >= safeLimit,
      orderedByCreatedAt: true,
    };
  } catch (err) {
    if (isCircuitBreakerError(err) || isQuotaExhaustedError(err)) {
      return { source: 'firestore', items: [], lastCursor: null, hasMore: false, orderedByCreatedAt: true };
    }
    const code = (err as { code?: string })?.code;
    if (code === 'permission-denied') {
      return { source: 'firestore', items: [], lastCursor: null, hasMore: false, orderedByCreatedAt: true };
    }
    try {
      const fallbackSnap = await safeGetDocs(
        query(collection(db, 'knowledge_bites'), limit(safeLimit)),
        {
          cacheKey: `${PUBLIC_KNOWLEDGE_BITES_CACHE_PREFIX}:batch:unordered:${safeLimit}`,
          ttlMs: CLIENT_CACHE_TTL_MS,
          skipCache: options?.skipCache,
        }
      );
      const docs = fallbackSnap.docs;
      const items = docs.map((docSnap) => {
        const data = docSnap.data() as Record<string, unknown>;
        return normalizeKnowledgeBiteDoc(
          docSnap.id,
          data,
          parseFirestoreTimestampMs(data.createdAt) || 0
        );
      });
      return {
        source: 'firestore',
        items,
        lastCursor: docs.length > 0 ? docs[docs.length - 1] : null,
        hasMore: docs.length >= safeLimit,
        orderedByCreatedAt: false,
      };
    } catch {
      return { source: 'firestore', items: [], lastCursor: null, hasMore: false, orderedByCreatedAt: false };
    }
  }
}

/**
 * Strictly READ-ONLY cursor page loader for the next 10 Knowledge Bites.
 */
export async function fetchKnowledgeBitesNextBatchCursor(
  lastCursor: QueryDocumentSnapshot<DocumentData>,
  batchSize = 10,
  orderedByCreatedAt = true
): Promise<{
  items: import('../types/scholar').KnowledgeBite[];
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}> {
  const safeLimit = Math.min(25, Math.max(1, batchSize));
  const { normalizeKnowledgeBiteDoc } = await import('./knowledgeBites');
  try {
    const q = orderedByCreatedAt
      ? query(
          collection(db, 'knowledge_bites'),
          orderBy('createdAt', 'desc'),
          startAfter(lastCursor),
          limit(safeLimit)
        )
      : query(
          collection(db, 'knowledge_bites'),
          startAfter(lastCursor),
          limit(safeLimit)
        );
    const snap = await safeGetDocs(q, {
      cacheKey: `${PUBLIC_KNOWLEDGE_BITES_CACHE_PREFIX}:batch:after:${lastCursor.id}:${safeLimit}`,
      ttlMs: CLIENT_CACHE_TTL_MS,
    });
    const docs = snap.docs;
    const items = docs.map((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      return normalizeKnowledgeBiteDoc(
        docSnap.id,
        data,
        parseFirestoreTimestampMs(data.createdAt) || Date.now()
      );
    });
    return {
      items,
      lastCursor: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore: docs.length >= safeLimit,
    };
  } catch {
    return { items: [], lastCursor: null, hasMore: false };
  }
}

/**
 * Strictly READ-ONLY fetch of a single Knowledge Bite doc when catalog entries omit body text.
 */
export async function fetchKnowledgeBiteById(
  reelId: string
): Promise<import('../types/scholar').KnowledgeBite | null> {
  const id = (reelId || '').trim();
  if (!id) return null;
  const { normalizeKnowledgeBiteDoc } = await import('./knowledgeBites');
  try {
    const snap = await safeGetDoc(doc(db, 'knowledge_bites', id), {
      cacheKey: `${PUBLIC_KNOWLEDGE_BITES_CACHE_PREFIX}:doc:${id}`,
      ttlMs: CLIENT_CACHE_TTL_MS,
    });
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return normalizeKnowledgeBiteDoc(
      snap.id,
      data,
      parseFirestoreTimestampMs(data.createdAt) || 0
    );
  } catch {
    return null;
  }
}

/**
 * Reads the signed-in user's saved Curiosity Score & read bite IDs from users/{uid}
 * via a single `getDoc` read (never `getDocFromServer` while writes may be in flight).
 * Merges BOTH `bitesReadIds` and legacy `seenBiteIds` cleanly.
 */
export async function fetchUserCuriosityState(
  uid: string
): Promise<{ score: number; seenIds: string[] } | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    const score =
      typeof data.curiosityScore === 'number' && Number.isFinite(data.curiosityScore)
        ? Math.max(0, Math.floor(data.curiosityScore))
        : 0;
    const merged = new Set<string>();
    for (const field of [data.bitesReadIds, data.seenBiteIds]) {
      if (!Array.isArray(field)) continue;
      for (const raw of field) {
        if (typeof raw === 'string') {
          const clean = raw.trim();
          if (clean) merged.add(clean);
        }
      }
    }
    return { score, seenIds: Array.from(merged) };
  } catch {
    return null;
  }
}

/**
 * Atomically records a single newly-read Knowledge Bite key in users/{uid} using `arrayUnion`
 * so concurrent writes never overwrite `bitesReadIds` with a stale partial array.
 * Never touches isAdmin, role, knowledge_bites, or stats/*.
 */
export async function recordUserBiteSeen(
  uid: string,
  score: number,
  biteKey: string
): Promise<void> {
  const cleanKey = String(biteKey || '').trim();
  if (!uid || !cleanKey) return;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        curiosityScore: Math.max(0, Math.floor(score)),
        bitesReadIds: arrayUnion(cleanKey),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    invalidateCache(`users:${uid}:curiosity`);
  } catch {
    // Non-fatal; localStorage always retains curiosity score
  }
}

/**
 * Saves ONLY the signed-in user's own Curiosity Score and appends bite IDs via `arrayUnion`.
 * Never overwrites `bitesReadIds` with a stale array or touches isAdmin/role.
 */
export async function saveUserCuriosityState(
  uid: string,
  score: number,
  seenIds: string[]
): Promise<void> {
  if (!uid) return;
  const cleanIds = Array.from(
    new Set(seenIds.map((x) => String(x || '').trim()).filter(Boolean))
  );
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        curiosityScore: Math.max(0, Math.floor(score)),
        ...(cleanIds.length > 0 ? { bitesReadIds: arrayUnion(...cleanIds) } : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    invalidateCache(`users:${uid}:curiosity`);
  } catch {
    // Non-fatal; localStorage always retains curiosity score
  }
}

