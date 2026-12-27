interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export const CLIENT_CACHE_TTL_MS = 12 * 60 * 1000; // 12 minutes
export const MISS_CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes for negative lookups
const STORAGE_PREFIX = 'sr_cache_v1:';
const MAX_MEMORY_ENTRIES = 150;

const memoryCache = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();

function getSessionStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Storage disabled or unavailable (private mode / SSR)
  }
  return null;
}

function pruneMemoryCacheIfNeeded(): void {
  if (memoryCache.size <= MAX_MEMORY_ENTRIES) return;
  const now = Date.now();
  for (const [k, entry] of memoryCache) {
    if (entry.expiresAt <= now) {
      memoryCache.delete(k);
    }
  }
  while (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryCache.delete(oldestKey);
  }
}

export function getCached<T>(key: string): { hit: true; value: T } | { hit: false } {
  const now = Date.now();
  const memEntry = memoryCache.get(key);
  if (memEntry) {
    if (memEntry.expiresAt > now) {
      return { hit: true, value: memEntry.value as T };
    }
    memoryCache.delete(key);
  }

  const storage = getSessionStorage();
  if (storage) {
    try {
      const raw = storage.getItem(STORAGE_PREFIX + key);
      if (raw) {
        const parsed = JSON.parse(raw) as CacheEntry<T>;
        if (parsed && typeof parsed.expiresAt === 'number' && parsed.expiresAt > now) {
          memoryCache.set(key, parsed);
          pruneMemoryCacheIfNeeded();
          return { hit: true, value: parsed.value };
        }
        storage.removeItem(STORAGE_PREFIX + key);
      }
    } catch {
      // Ignore corrupt cache entries or quota failures
    }
  }

  return { hit: false };
}

export function setCached<T>(
  key: string,
  value: T,
  ttlMs: number = CLIENT_CACHE_TTL_MS,
  persistToSession = true
): void {
  const entry: CacheEntry<T> = {
    value,
    expiresAt: Date.now() + Math.max(0, ttlMs),
  };

  // Refresh insertion order for simple bounded eviction
  if (memoryCache.has(key)) {
    memoryCache.delete(key);
  }
  memoryCache.set(key, entry);
  pruneMemoryCacheIfNeeded();

  if (persistToSession) {
    const storage = getSessionStorage();
    if (storage) {
      try {
        storage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry));
      } catch {
        // Ignore sessionStorage quota limits; memory cache still serves reads
      }
    }
  }
}

export function invalidateCache(keyOrPrefix: string): void {
  for (const key of Array.from(memoryCache.keys())) {
    if (key === keyOrPrefix || key.startsWith(keyOrPrefix)) {
      memoryCache.delete(key);
    }
  }

  const storage = getSessionStorage();
  if (storage) {
    try {
      const fullPrefix = STORAGE_PREFIX + keyOrPrefix;
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && (k === fullPrefix || k.startsWith(fullPrefix))) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        storage.removeItem(k);
      }
    } catch {
      // Non-fatal
    }
  }
}

export function clearClientCache(): void {
  memoryCache.clear();
  inFlightRequests.clear();
  const storage = getSessionStorage();
  if (storage) {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        storage.removeItem(k);
      }
    } catch {
      // Non-fatal
    }
  }
}

/**
 * Deduplicates concurrent in-flight async calls for the same key so rapid re-renders
 * or simultaneous components never issue duplicate Firestore reads.
 */
export function withSingleFlight<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key);
  if (existing) {
    return existing as Promise<T>;
  }
  const promise = Promise.resolve()
    .then(fetcher)
    .finally(() => {
      if (inFlightRequests.get(key) === promise) {
        inFlightRequests.delete(key);
      }
    });
  inFlightRequests.set(key, promise);
  return promise;
}
