import { buildTtsCacheKey } from './reelLogic';

const DB_NAME = 'scholarreel_tts_cache';
const DB_VERSION = 1;
const STORE_NAME = 'audio_clips';
const MAX_CACHED_ENTRIES = 60;

export interface CachedTtsRecord {
  key: string;
  audioBase64: string;
  mimeType: string;
  createdAt: number;
}

export type TtsSource = 'cache' | 'gemini' | 'fallback';

export interface SceneAudioResolution {
  source: TtsSource;
  blobUrl?: string;
  mimeType?: string;
  reason?: string;
}

const memoryBlobUrlCache = new Map<string, string>();
const inflightRequests = new Map<string, Promise<SceneAudioResolution>>();

function openTtsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readCachedClip(key: string): Promise<CachedTtsRecord | null> {
  const db = await openTtsDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as CachedTtsRecord | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeCachedClip(record: CachedTtsRecord): Promise<void> {
  const db = await openTtsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      // Trim oldest clips if cache grows beyond MAX_CACHED_ENTRIES
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const items = (getAllReq.result as CachedTtsRecord[]) ?? [];
        if (items.length > MAX_CACHED_ENTRIES) {
          items.sort((a, b) => a.createdAt - b.createdAt);
          const toDelete = items.slice(0, items.length - MAX_CACHED_ENTRIES);
          for (const old of toDelete) {
            store.delete(old.key);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function base64ToAudioBlobUrl(audioBase64: string, mimeType = 'audio/wav'): string {
  const binary = atob(audioBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

/**
 * Resolves audio for a reel scene:
 * 1) Checks memory + IndexedDB cache keyed by reelId + sceneId (0 API calls on replay).
 * 2) Fetches POST /api/tts (Gemini 3.8 Flash-Lite TTS) and stores result in IndexedDB.
 * 3) On HTTP 429 or failure, returns { source: 'fallback' } so caller uses window.speechSynthesis.
 */
export async function resolveSceneAudio(params: {
  reelId: string;
  sceneId: string;
  text: string;
  style?: string;
}): Promise<SceneAudioResolution> {
  const { reelId, sceneId, text, style } = params;
  const trimmed = text.trim();
  if (!trimmed) {
    return { source: 'fallback', reason: 'empty_text' };
  }

  const key = buildTtsCacheKey(reelId, sceneId);

  const memUrl = memoryBlobUrlCache.get(key);
  if (memUrl) {
    return { source: 'cache', blobUrl: memUrl, mimeType: 'audio/wav' };
  }

  const existingInflight = inflightRequests.get(key);
  if (existingInflight) {
    return existingInflight;
  }

  const task = (async (): Promise<SceneAudioResolution> => {
    // Step 1: IndexedDB Lookup
    const cached = await readCachedClip(key);
    if (cached?.audioBase64) {
      try {
        const blobUrl = base64ToAudioBlobUrl(cached.audioBase64, cached.mimeType);
        memoryBlobUrlCache.set(key, blobUrl);
        return { source: 'cache', blobUrl, mimeType: cached.mimeType };
      } catch {
        // Ignore corrupt entry and re-fetch
      }
    }

    // Step 2: Gemini 3.8 Flash-Lite TTS via server proxy
    try {
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: trimmed,
          style: style || 'Clear, lively, authoritative science narrator',
          voice: 'Kore',
        }),
      });

      if (response.status === 429) {
        return { source: 'fallback', reason: 'rate_limit' };
      }
      if (!response.ok) {
        return { source: 'fallback', reason: `http_${response.status}` };
      }

      const data = (await response.json()) as {
        audioBase64?: string;
        mimeType?: string;
      };
      if (!data.audioBase64) {
        return { source: 'fallback', reason: 'empty_audio' };
      }

      const mimeType = data.mimeType || 'audio/wav';
      await writeCachedClip({
        key,
        audioBase64: data.audioBase64,
        mimeType,
        createdAt: Date.now(),
      });

      const blobUrl = base64ToAudioBlobUrl(data.audioBase64, mimeType);
      memoryBlobUrlCache.set(key, blobUrl);
      return { source: 'gemini', blobUrl, mimeType };
    } catch {
      return { source: 'fallback', reason: 'network_error' };
    }
  })();

  inflightRequests.set(key, task);
  try {
    return await task;
  } finally {
    inflightRequests.delete(key);
  }
}

export function prefetchSceneAudio(params: {
  reelId: string;
  sceneId: string;
  text: string;
  style?: string;
}): void {
  void resolveSceneAudio(params).catch(() => {});
}

export function cancelBrowserSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser quirks
    }
  }
}

export function speakWithBrowserFallback(text: string, speed: number): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = speed;
    utterance.pitch = 1.0;
    utterance.lang = 'en-US';
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}
