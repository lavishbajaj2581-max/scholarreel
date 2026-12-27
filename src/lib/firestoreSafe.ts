import {
  getCountFromServer,
  getDoc,
  getDocs,
  type AggregateQuerySnapshot,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Query,
  type QuerySnapshot,
} from 'firebase/firestore';
import { getCached, invalidateCache, setCached } from './clientCache';

export const DEFAULT_SAFE_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const COUNTS_SAFE_TTL_MS = 30 * 60 * 1000; // 30 minutes
export const MAX_CALLS_PER_30S = 40;
export const MAX_CALLS_PER_SESSION = 150;
export const ROLLING_WINDOW_MS = 30 * 1000;
export const QUOTA_COOLDOWN_MS = 60 * 1000;
export const DAILY_QUOTA_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes when daily free-tier quota is exhausted
const QUOTA_COOLDOWN_STORAGE_KEY = 'sr:fs:quota_cooldown_until:v1';

export class CircuitBreakerError extends Error {
  public readonly cacheKey: string;
  public readonly reason: 'rolling_window' | 'session_cap' | 'quota_cooldown';
  public readonly recentCalls: number;
  public readonly sessionQueries: number;
  public readonly sessionDocs: number;

  constructor(params: {
    cacheKey: string;
    reason: 'rolling_window' | 'session_cap' | 'quota_cooldown';
    recentCalls: number;
    sessionQueries: number;
    sessionDocs: number;
    message?: string;
  }) {
    super(
      params.message ??
        `Firestore circuit breaker tripped (${params.reason}) for "${params.cacheKey}" ` +
          `(recent30s=${params.recentCalls}, sessionQueries=${params.sessionQueries}, sessionDocs=${params.sessionDocs}).`
    );
    this.name = 'CircuitBreakerError';
    this.cacheKey = params.cacheKey;
    this.reason = params.reason;
    this.recentCalls = params.recentCalls;
    this.sessionQueries = params.sessionQueries;
    this.sessionDocs = params.sessionDocs;
  }
}

export interface SafeReadOptions {
  cacheKey: string;
  ttlMs?: number;
  skipCache?: boolean;
  /** Internal testing/injection hooks — unused in production calls. */
  executor?: () => Promise<unknown>;
  now?: () => number;
}

export interface FirestoreTelemetry {
  sessionQueries: number;
  sessionDocs: number;
  cacheHits: number;
  dedupedHits: number;
  recentCallsIn30s: number;
  breakerTripped: boolean;
  tripReason: 'rolling_window' | 'session_cap' | 'quota_cooldown' | null;
  quotaCooldownUntil: number;
}

interface SnapshotCacheEntry {
  value: unknown;
  expiresAt: number;
}

const MAX_SNAPSHOT_CACHE_ENTRIES = 200;

const snapshotMemoryCache = new Map<string, SnapshotCacheEntry>();
const inFlightByKey = new Map<string, Promise<unknown>>();
let callTimestamps: number[] = [];
let sessionQueries = 0;
let sessionDocs = 0;
let cacheHits = 0;
let dedupedHits = 0;
let breakerTripped = false;
let tripReason: 'rolling_window' | 'session_cap' | 'quota_cooldown' | null = null;
let tripLogged = false;
let quotaCooldownUntil = 0;
let quotaLogged = false;

export function isQuotaExhaustedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return /quota exceeded|resource-exhausted|resource exhausted|429/i.test(String(err ?? ''));
  }
  const code = String((err as { code?: unknown }).code ?? '').toLowerCase();
  const msg = String((err as { message?: unknown }).message ?? '');
  return (
    code === 'resource-exhausted' ||
    /quota exceeded|resource-exhausted|resource exhausted|\b429\b/i.test(msg)
  );
}

export function isDailyQuotaExhaustedError(err: unknown): boolean {
  const msg =
    err && typeof err === 'object'
      ? String((err as { message?: unknown }).message ?? '')
      : String(err ?? '');
  return /free daily .* per project|free tier database|per day/i.test(msg);
}

export function isCircuitBreakerError(err: unknown): err is CircuitBreakerError {
  return err instanceof CircuitBreakerError;
}

function readPersistedQuotaCooldown(nowMs: number): number {
  if (typeof sessionStorage === 'undefined') return 0;
  try {
    const raw = sessionStorage.getItem(QUOTA_COOLDOWN_STORAGE_KEY);
    if (!raw) return 0;
    const until = Number(raw);
    if (Number.isFinite(until) && until > nowMs) return until;
    sessionStorage.removeItem(QUOTA_COOLDOWN_STORAGE_KEY);
  } catch {
    // Ignore storage access errors in restricted iframes
  }
  return 0;
}

function persistQuotaCooldown(untilMs: number): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(QUOTA_COOLDOWN_STORAGE_KEY, String(untilMs));
  } catch {
    // Ignore storage quota / privacy errors
  }
}

function clearPersistedQuotaCooldown(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(QUOTA_COOLDOWN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function pruneTimestamps(nowMs: number): void {
  const cutoff = nowMs - ROLLING_WINDOW_MS;
  while (callTimestamps.length > 0 && callTimestamps[0] <= cutoff) {
    callTimestamps.shift();
  }
}

function pruneSnapshotCache(nowMs: number): void {
  if (snapshotMemoryCache.size <= MAX_SNAPSHOT_CACHE_ENTRIES) return;
  for (const [key, entry] of snapshotMemoryCache) {
    if (entry.expiresAt <= nowMs) {
      snapshotMemoryCache.delete(key);
    }
  }
  while (snapshotMemoryCache.size > MAX_SNAPSHOT_CACHE_ENTRIES) {
    const oldestKey = snapshotMemoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    snapshotMemoryCache.delete(oldestKey);
  }
}

function setSnapshotCache(key: string, value: unknown, ttlMs: number, nowMs: number): void {
  if (ttlMs <= 0) return;
  if (snapshotMemoryCache.has(key)) {
    snapshotMemoryCache.delete(key);
  }
  snapshotMemoryCache.set(key, { value, expiresAt: nowMs + ttlMs });
  pruneSnapshotCache(nowMs);
}

function getSnapshotCache<T>(key: string, nowMs: number): { hit: true; value: T } | { hit: false } {
  const entry = snapshotMemoryCache.get(key);
  if (!entry) return { hit: false };
  if (entry.expiresAt > nowMs) {
    return { hit: true, value: entry.value as T };
  }
  snapshotMemoryCache.delete(key);
  return { hit: false };
}

function checkAndRecordCircuitBreaker(cacheKey: string, nowMs: number): void {
  pruneTimestamps(nowMs);

  if (quotaCooldownUntil <= nowMs) {
    const persisted = readPersistedQuotaCooldown(nowMs);
    if (persisted > nowMs) quotaCooldownUntil = persisted;
  }

  if (quotaCooldownUntil > nowMs) {
    throw new CircuitBreakerError({
      cacheKey,
      reason: 'quota_cooldown',
      recentCalls: callTimestamps.length,
      sessionQueries,
      sessionDocs,
      message: `Firestore reads temporarily paused after quota limit (resume in ${Math.ceil(
        (quotaCooldownUntil - nowMs) / 1000
      )}s).`,
    });
  }

  if (breakerTripped) {
    throw new CircuitBreakerError({
      cacheKey,
      reason: tripReason ?? 'rolling_window',
      recentCalls: callTimestamps.length,
      sessionQueries,
      sessionDocs,
    });
  }

  const nextRecent = callTimestamps.length + 1;
  const nextSession = sessionQueries + 1;

  if (nextRecent > MAX_CALLS_PER_30S || nextSession > MAX_CALLS_PER_SESSION) {
    breakerTripped = true;
    tripReason = nextRecent > MAX_CALLS_PER_30S ? 'rolling_window' : 'session_cap';
    if (!tripLogged) {
      tripLogged = true;
      console.error('[FS CIRCUIT BREAKER TRIPPED]', {
        cacheKey,
        recentCalls: nextRecent,
        sessionQueries: nextSession,
        sessionDocs,
        reason: tripReason,
        stack: new Error().stack,
      });
    }
    throw new CircuitBreakerError({
      cacheKey,
      reason: tripReason,
      recentCalls: nextRecent,
      sessionQueries: nextSession,
      sessionDocs,
    });
  }

  callTimestamps.push(nowMs);
  sessionQueries = nextSession;
}

function recordNetworkError(err: unknown, cacheKey: string, nowMs: number): void {
  if (isQuotaExhaustedError(err)) {
    const cooldownMs = isDailyQuotaExhaustedError(err)
      ? DAILY_QUOTA_COOLDOWN_MS
      : QUOTA_COOLDOWN_MS;
    quotaCooldownUntil = Math.max(quotaCooldownUntil, nowMs + cooldownMs);
    persistQuotaCooldown(quotaCooldownUntil);
    if (!quotaLogged) {
      quotaLogged = true;
      console.warn('[FS Quota Paused]', {
        cacheKey,
        recentCalls: callTimestamps.length,
        sessionQueries,
        sessionDocs,
        reason: 'quota_cooldown',
        cooldownSeconds: Math.round(cooldownMs / 1000),
      });
    }
  }
}

function executeGuarded<T>(params: {
  cacheKey: string;
  ttlMs: number;
  skipCache: boolean;
  persistCountToSession?: boolean;
  nowMs: number;
  getDocCount: (result: T) => number;
  fetcher: () => Promise<T>;
}): Promise<T> {
  const { cacheKey, ttlMs, skipCache, persistCountToSession, nowMs, getDocCount, fetcher } = params;

  if (!skipCache) {
    if (persistCountToSession) {
      const persisted = getCached<{ count: number }>(cacheKey);
      if (persisted.hit && typeof persisted.value?.count === 'number') {
        cacheHits += 1;
        console.log(`[FS Cache Hit] ${cacheKey}`);
        return Promise.resolve(persisted.value.count as unknown as T);
      }
    } else {
      const mem = getSnapshotCache<T>(cacheKey, nowMs);
      if (mem.hit) {
        cacheHits += 1;
        console.log(`[FS Cache Hit] ${cacheKey}`);
        return Promise.resolve(mem.value);
      }
    }
  }

  const existing = inFlightByKey.get(cacheKey);
  if (existing) {
    dedupedHits += 1;
    console.log(`[FS Cache Hit] ${cacheKey}`);
    return existing as Promise<T>;
  }

  // Enforce hard circuit breaker synchronously BEFORE launching any network call
  try {
    checkAndRecordCircuitBreaker(cacheKey, nowMs);
  } catch (err) {
    return Promise.reject(err);
  }

  const promise = Promise.resolve()
    .then(fetcher)
    .then((result) => {
      const docs = Math.max(0, getDocCount(result));
      sessionDocs += docs;
      console.log(
        `[FS Safe] ${cacheKey} | docs: ${docs} | sessionQueries: ${sessionQueries} | sessionDocs: ${sessionDocs}`
      );
      if (ttlMs > 0) {
        if (persistCountToSession) {
          setCached(cacheKey, { count: Number(result) || 0 }, ttlMs, true);
        } else {
          setSnapshotCache(cacheKey, result, ttlMs, nowMs);
        }
      }
      return result;
    })
    .catch((err) => {
      recordNetworkError(err, cacheKey, nowMs);
      throw err;
    })
    .finally(() => {
      if (inFlightByKey.get(cacheKey) === promise) {
        inFlightByKey.delete(cacheKey);
      }
    });

  inFlightByKey.set(cacheKey, promise);
  return promise;
}

export function safeGetDoc<AppModelType = DocumentData, DbModelType extends DocumentData = DocumentData>(
  reference: DocumentReference<AppModelType, DbModelType>,
  options: SafeReadOptions
): Promise<DocumentSnapshot<AppModelType, DbModelType>> {
  const nowMs = options.now ? options.now() : Date.now();
  const ttlMs = options.ttlMs ?? DEFAULT_SAFE_TTL_MS;
  return executeGuarded<DocumentSnapshot<AppModelType, DbModelType>>({
    cacheKey: options.cacheKey,
    ttlMs,
    skipCache: Boolean(options.skipCache),
    nowMs,
    getDocCount: (snap) => (snap && typeof snap.exists === 'function' && snap.exists() ? 1 : 0),
    fetcher: () =>
      options.executor
        ? (options.executor() as Promise<DocumentSnapshot<AppModelType, DbModelType>>)
        : getDoc(reference),
  });
}

export function safeGetDocs<AppModelType = DocumentData, DbModelType extends DocumentData = DocumentData>(
  q: Query<AppModelType, DbModelType>,
  options: SafeReadOptions
): Promise<QuerySnapshot<AppModelType, DbModelType>> {
  const nowMs = options.now ? options.now() : Date.now();
  const ttlMs = options.ttlMs ?? DEFAULT_SAFE_TTL_MS;
  return executeGuarded<QuerySnapshot<AppModelType, DbModelType>>({
    cacheKey: options.cacheKey,
    ttlMs,
    skipCache: Boolean(options.skipCache),
    nowMs,
    getDocCount: (snap) => {
      if (!snap) return 0;
      if (typeof snap.size === 'number') return snap.size;
      if (Array.isArray(snap.docs)) return snap.docs.length;
      return 0;
    },
    fetcher: () =>
      options.executor
        ? (options.executor() as Promise<QuerySnapshot<AppModelType, DbModelType>>)
        : getDocs(q),
  });
}

/**
 * Guarded aggregation count read (`getCountFromServer`). Persists numeric counts in both
 * memory and `sessionStorage` with a default 30-minute TTL and counts as 1 billed read unit.
 */
export async function safeGetCountFromServer<
  AppModelType = DocumentData,
  DbModelType extends DocumentData = DocumentData,
>(
  q: Query<AppModelType, DbModelType>,
  options: SafeReadOptions
): Promise<number> {
  const nowMs = options.now ? options.now() : Date.now();
  const ttlMs = options.ttlMs ?? COUNTS_SAFE_TTL_MS;
  return executeGuarded<number>({
    cacheKey: options.cacheKey,
    ttlMs,
    skipCache: Boolean(options.skipCache),
    persistCountToSession: true,
    nowMs,
    getDocCount: () => 1,
    fetcher: async () => {
      if (options.executor) {
        const res = await options.executor();
        if (typeof res === 'number') return res;
        const agg = res as AggregateQuerySnapshot<{ count: ReturnType<typeof Object> }>;
        return Number((agg as unknown as { data?: () => { count?: unknown } })?.data?.().count ?? 0);
      }
      const snap = await getCountFromServer(q);
      return Number(snap.data().count ?? 0);
    },
  });
}

export function invalidateFirestoreSafeCache(prefixOrKey: string): void {
  for (const key of Array.from(snapshotMemoryCache.keys())) {
    if (key === prefixOrKey || key.startsWith(prefixOrKey)) {
      snapshotMemoryCache.delete(key);
    }
  }
  invalidateCache(prefixOrKey);
}

export function getFirestoreTelemetry(nowMs: number = Date.now()): FirestoreTelemetry {
  pruneTimestamps(nowMs);
  return {
    sessionQueries,
    sessionDocs,
    cacheHits,
    dedupedHits,
    recentCallsIn30s: callTimestamps.length,
    breakerTripped,
    tripReason,
    quotaCooldownUntil,
  };
}

export function resetFirestoreSafeForTests(): void {
  snapshotMemoryCache.clear();
  inFlightByKey.clear();
  callTimestamps = [];
  sessionQueries = 0;
  sessionDocs = 0;
  cacheHits = 0;
  dedupedHits = 0;
  breakerTripped = false;
  tripReason = null;
  tripLogged = false;
  quotaCooldownUntil = 0;
  quotaLogged = false;
  clearPersistedQuotaCooldown();
}
