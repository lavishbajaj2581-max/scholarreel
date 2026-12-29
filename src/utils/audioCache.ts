export const AUDIO_CACHE_NAME = 'scholarreel-audio-v1';
export const MAX_CACHED_BLOB_URLS = 20;

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

interface InflightWarmEntry {
  controller: AbortController;
  promise: Promise<string | null>;
}

const blobUrlMap = new Map<string, string>();
const inflightWarmMap = new Map<string, InflightWarmEntry>();
const preconnectedOrigins = new Set<string>();

/**
 * Pure helper to determine whether background prefetching should be skipped
 * based on Data Saver mode or slow cellular networks (2G / slow-2g).
 */
export function shouldSkipAudioPrefetchForConnection(
  conn: NetworkInformationLike | null | undefined
): boolean {
  if (!conn) return false;
  if (conn.saveData === true) return true;
  const eff = typeof conn.effectiveType === 'string' ? conn.effectiveType.toLowerCase() : '';
  return eff === '2g' || eff === 'slow-2g';
}

export function shouldSkipAudioPrefetch(): boolean {
  if (typeof navigator === 'undefined') return true;
  const nav = navigator as Navigator & { connection?: NetworkInformationLike };
  return shouldSkipAudioPrefetchForConnection(nav.connection);
}

/**
 * Extracts a safe HTTP(S) origin from an audio URL, or returns null if invalid.
 */
export function extractAudioOrigin(audioUrl: string | undefined | null): string | null {
  if (typeof audioUrl !== 'string') return null;
  const trimmed = audioUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Dynamically injects `<link rel="preconnect" crossorigin>` and `<link rel="dns-prefetch">`
 * for the given audio CDN origin once per session.
 */
export function ensureAudioOriginPreconnect(audioUrl: string | undefined | null): boolean {
  if (typeof document === 'undefined' || !document.head) return false;
  const origin = extractAudioOrigin(audioUrl);
  if (!origin || preconnectedOrigins.has(origin)) return false;

  preconnectedOrigins.add(origin);
  try {
    const preconnect = document.createElement('link');
    preconnect.rel = 'preconnect';
    preconnect.href = origin;
    preconnect.crossOrigin = 'anonymous';
    document.head.appendChild(preconnect);

    const dnsPrefetch = document.createElement('link');
    dnsPrefetch.rel = 'dns-prefetch';
    dnsPrefetch.href = origin;
    document.head.appendChild(dnsPrefetch);
    return true;
  } catch {
    preconnectedOrigins.delete(origin);
    return false;
  }
}

/**
 * Pure LRU insertion/eviction helper for the in-memory Blob URL map.
 * Returns any evicted Blob URLs so the caller can revoke them via URL.revokeObjectURL.
 */
export function setLruBlobUrl(
  map: Map<string, string>,
  key: string,
  blobUrl: string,
  maxEntries = MAX_CACHED_BLOB_URLS
): string[] {
  const evicted: string[] = [];
  if (map.has(key)) {
    const existing = map.get(key)!;
    if (existing !== blobUrl) {
      evicted.push(existing);
    }
    map.delete(key);
  }
  map.set(key, blobUrl);

  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    const oldestUrl = map.get(oldestKey);
    map.delete(oldestKey);
    if (oldestUrl && oldestUrl !== blobUrl) {
      evicted.push(oldestUrl);
    }
  }
  return evicted;
}

function revokeBlobUrls(urls: string[]): void {
  if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
  for (const url of urls) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore revoke quirks
    }
  }
}

function registerBlobUrl(key: string, blob: Blob): string | null {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  const blobUrl = URL.createObjectURL(blob);
  const evicted = setLruBlobUrl(blobUrlMap, key, blobUrl, MAX_CACHED_BLOB_URLS);
  revokeBlobUrls(evicted);
  return blobUrl;
}

/**
 * Synchronous lookup for an already-warm Blob URL in memory.
 * Touches the entry to keep hot replays from being evicted.
 */
export function getWarmAudioUrlSync(audioUrl: string | undefined | null): string | null {
  if (typeof audioUrl !== 'string') return null;
  const key = audioUrl.trim();
  if (!key) return null;
  const existing = blobUrlMap.get(key);
  if (!existing) return null;
  // Refresh LRU recency
  blobUrlMap.delete(key);
  blobUrlMap.set(key, existing);
  return existing;
}

/**
 * Checks the in-memory Blob URL map and then the persistent browser Cache API.
 * Never hits the network; returns null on cache miss.
 */
export async function getCachedAudioBlobUrl(audioUrl: string | undefined | null): Promise<string | null> {
  if (typeof audioUrl !== 'string') return null;
  const key = audioUrl.trim();
  if (!key) return null;

  const warm = getWarmAudioUrlSync(key);
  if (warm) return warm;

  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const cachedResp = await cache.match(key);
    if (!cachedResp) return null;
    const blob = await cachedResp.blob();
    if (!blob || blob.size === 0) return null;
    return registerBlobUrl(key, blob);
  } catch {
    return null;
  }
}

/**
 * Stores an already-decoded MP3 Blob (for example from a live POST /api/reel-audio synthesis)
 * straight into both the Cache API and the in-memory LRU Blob URL map.
 */
export async function putAudioBlobInCache(audioUrl: string, blob: Blob): Promise<string | null> {
  const key = audioUrl.trim();
  if (!key || !blob || blob.size === 0) return null;

  const blobUrl = registerBlobUrl(key, blob);

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(AUDIO_CACHE_NAME);
      const response = new Response(blob, {
        status: 200,
        headers: {
          'Content-Type': blob.type || 'audio/mpeg',
          'Cache-Control': 'public, max-age=31536000',
        },
      });
      await cache.put(key, response);
    } catch {
      // Ignore quota or storage restriction errors — in-memory Blob URL still works!
    }
  }

  return blobUrl;
}

/**
 * Aborts an in-flight prefetch for the specified URL.
 */
export function cancelWarmAudio(audioUrl: string | undefined | null): void {
  if (typeof audioUrl !== 'string') return;
  const key = audioUrl.trim();
  if (!key) return;
  const entry = inflightWarmMap.get(key);
  if (entry) {
    inflightWarmMap.delete(key);
    try {
      entry.controller.abort();
    } catch {
      // Ignore abort errors
    }
  }
}

/**
 * Aborts all in-flight prefetches except the optional URL to preserve.
 */
export function cancelOtherWarmAudio(keepUrl?: string | null): void {
  const keepKey = typeof keepUrl === 'string' ? keepUrl.trim() : '';
  for (const [key, entry] of inflightWarmMap.entries()) {
    if (key === keepKey) continue;
    inflightWarmMap.delete(key);
    try {
      entry.controller.abort();
    } catch {
      // Ignore abort errors
    }
  }
}

/**
 * Warms a single reel MP3 URL into Cache API + LRU Blob URL map.
 * - Deduplicates concurrent prefetches by URL.
 * - Respects Data Saver / 2G / slow-2g unless `force: true` (e.g. active pointerdown/tap intent).
 * - Never throws; returns Blob URL when ready or null on skip/failure.
 */
export async function warmAudio(
  audioUrl: string | undefined | null,
  options?: { force?: boolean }
): Promise<string | null> {
  if (typeof window === 'undefined' || typeof audioUrl !== 'string') return null;
  const key = audioUrl.trim();
  if (!extractAudioOrigin(key)) return null;

  ensureAudioOriginPreconnect(key);

  const memHit = getWarmAudioUrlSync(key);
  if (memHit) return memHit;

  const existing = inflightWarmMap.get(key);
  if (existing) return existing.promise;

  if (!options?.force && shouldSkipAudioPrefetch()) {
    return null;
  }

  const controller = new AbortController();
  const promise = (async (): Promise<string | null> => {
    try {
      // Check Cache API first — zero Supabase egress bytes on replay
      if (typeof caches !== 'undefined') {
        try {
          const cache = await caches.open(AUDIO_CACHE_NAME);
          const cachedResp = await cache.match(key);
          if (cachedResp) {
            const blob = await cachedResp.blob();
            if (blob && blob.size > 0) {
              return registerBlobUrl(key, blob);
            }
          }
        } catch {
          // Proceed to network fetch if Cache API is blocked
        }
      }

      if (controller.signal.aborted) return null;

      const resp = await fetch(key, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        signal: controller.signal,
      });

      if (!resp.ok || controller.signal.aborted) return null;

      if (typeof caches !== 'undefined') {
        try {
          const cache = await caches.open(AUDIO_CACHE_NAME);
          void cache.put(key, resp.clone()).catch(() => {});
        } catch {
          // Ignore Cache API write failure
        }
      }

      const blob = await resp.blob();
      if (!blob || blob.size === 0 || controller.signal.aborted) return null;
      return registerBlobUrl(key, blob);
    } catch {
      return null;
    } finally {
      if (inflightWarmMap.get(key)?.controller === controller) {
        inflightWarmMap.delete(key);
      }
    }
  })();

  inflightWarmMap.set(key, { controller, promise });
  return promise;
}
