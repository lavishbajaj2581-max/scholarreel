import { buildTtsCacheKey, computeMutedReadingDurationSec } from './reelLogic';

const DB_NAME = 'scholarreel_tts_cache';
const DB_VERSION = 1;
const STORE_NAME = 'audio_clips';
const MAX_CACHED_ENTRIES = 60;

// 1-sample silent PCM WAV (used to unlock iOS/Android HTMLAudioElement inside user tap gesture)
const SILENT_WAV_DATA_URL =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export interface CachedTtsRecord {
  key: string;
  audioBase64: string;
  mimeType: string;
  createdAt: number;
}

export type TtsSource = 'cache' | 'gemini' | 'fallback' | 'aborted';

export interface SceneAudioResolution {
  source: TtsSource;
  blobUrl?: string;
  mimeType?: string;
  reason?: string;
}

const memoryBlobUrlCache = new Map<string, string>();
const inflightRequests = new Map<string, Promise<SceneAudioResolution>>();

let sharedAudioEl: HTMLAudioElement | null = null;
let activeSpeechCleanup: (() => void) | null = null;
let ttsFallbackUntilMs = 0;

export function getSharedAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
    sharedAudioEl.preload = 'auto';
  }
  return sharedAudioEl;
}

/**
 * Unlocks browser/mobile audio playback synchronously inside a user tap gesture.
 */
export function unlockSharedAudio(): HTMLAudioElement | null {
  const el = getSharedAudioElement();
  if (!el) return null;
  try {
    // Only prime if nothing is currently actively playing
    if (el.paused && (!el.src || el.src === SILENT_WAV_DATA_URL)) {
      el.src = SILENT_WAV_DATA_URL;
      el.muted = true;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        void playPromise
          .then(() => {
            if (el.src === SILENT_WAV_DATA_URL) {
              el.pause();
              el.currentTime = 0;
              el.muted = false;
            }
          })
          .catch(() => {
            el.muted = false;
          });
      } else {
        el.muted = false;
      }
    }
  } catch {
    el.muted = false;
  }
  return el;
}

export function stopAllSharedAudio(): void {
  if (activeSpeechCleanup) {
    try {
      activeSpeechCleanup();
    } catch {
      // Ignore
    }
    activeSpeechCleanup = null;
  }
  if (sharedAudioEl) {
    try {
      sharedAudioEl.onended = null;
      sharedAudioEl.ontimeupdate = null;
      sharedAudioEl.onerror = null;
      sharedAudioEl.pause();
      sharedAudioEl.removeAttribute('src');
      sharedAudioEl.load();
    } catch {
      // Ignore media reset quirks
    }
  }
  cancelBrowserSpeech();
}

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
 * 2) Fetches POST /api/tts (Gemini 3.8 Flash-Lite TTS) with AbortSignal support and stores result in IndexedDB.
 * 3) On abort, returns { source: 'aborted' }. On HTTP 429 or failure, returns { source: 'fallback' }.
 */
export async function resolveSceneAudio(params: {
  reelId: string;
  sceneId: string;
  text: string;
  style?: string;
  signal?: AbortSignal;
}): Promise<SceneAudioResolution> {
  const { reelId, sceneId, text, style, signal } = params;
  if (signal?.aborted) {
    return { source: 'aborted', reason: 'aborted' };
  }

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
    if (!signal) return existingInflight;
    return new Promise<SceneAudioResolution>((resolve) => {
      const onAbort = () => resolve({ source: 'aborted', reason: 'aborted' });
      signal.addEventListener('abort', onAbort, { once: true });
      void existingInflight.then((res) => {
        signal.removeEventListener('abort', onAbort);
        resolve(signal.aborted ? { source: 'aborted', reason: 'aborted' } : res);
      });
    });
  }

  const task = (async (): Promise<SceneAudioResolution> => {
    const cached = await readCachedClip(key);
    if (signal?.aborted) {
      return { source: 'aborted', reason: 'aborted' };
    }
    if (cached?.audioBase64) {
      try {
        const blobUrl = base64ToAudioBlobUrl(cached.audioBase64, cached.mimeType);
        memoryBlobUrlCache.set(key, blobUrl);
        return { source: 'cache', blobUrl, mimeType: cached.mimeType };
      } catch {
        // Ignore corrupt entry and re-fetch
      }
    }

    if (Date.now() < ttsFallbackUntilMs) {
      return { source: 'fallback', reason: 'quota_backoff' };
    }

    try {
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          text: trimmed,
          style: style || 'Clear, lively, authoritative science narrator',
          voice: 'Kore',
        }),
      });

      if (signal?.aborted) {
        return { source: 'aborted', reason: 'aborted' };
      }
      if (response.status === 429) {
        ttsFallbackUntilMs = Date.now() + 5 * 60_000;
        return { source: 'fallback', reason: 'rate_limit' };
      }
      if (!response.ok) {
        if (response.status >= 500) {
          ttsFallbackUntilMs = Date.now() + 60_000;
        }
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
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || signal?.aborted) {
        return { source: 'aborted', reason: 'aborted' };
      }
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

/**
 * Speaks narration via window.speechSynthesis while driving scene progress from boundary events / pacing
 * and advancing ONLY when utterance.onend fires. Returns a cleanup handle, or null if unsupported.
 */
export function speakWithMasterClockFallback(
  text: string,
  speed: number,
  callbacks: {
    onProgressPct: (pct: number) => void;
    onEnded: () => void;
  }
): (() => void) | null {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return null;
  }

  if (activeSpeechCleanup) {
    try {
      activeSpeechCleanup();
    } catch {
      // Ignore
    }
    activeSpeechCleanup = null;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = speed;
    utterance.pitch = 1.0;
    utterance.lang = 'en-US';

    const estimatedMs = Math.max(
      2500,
      (computeMutedReadingDurationSec(text) * 1000) / Math.max(0.5, speed)
    );
    const startTime = performance.now();
    let cleaned = false;
    let boundaryReached = false;
    let speechStarted = false;

    const progressTimer = window.setInterval(() => {
      if (cleaned || boundaryReached) return;
      const elapsed = performance.now() - startTime;
      const pct = Math.min(96, (elapsed / estimatedMs) * 100);
      callbacks.onProgressPct(pct);
    }, 150);

    // If a headless/broken environment never triggers speech start or boundary at all, fail safe after generous timeout
    const noVoiceWatchdog = window.setTimeout(() => {
      if (cleaned || speechStarted) return;
      // Headless environment with no TTS voices: smoothly complete along estimated word timer
      const remainingMs = Math.max(800, estimatedMs - (performance.now() - startTime));
      window.setTimeout(() => {
        if (!cleaned) {
          callbacks.onProgressPct(100);
          callbacks.onEnded();
        }
      }, remainingMs);
    }, 1800);

    utterance.onstart = () => {
      speechStarted = true;
    };

    utterance.onboundary = (event) => {
      if (cleaned) return;
      speechStarted = true;
      if (typeof event.charIndex === 'number' && text.length > 0) {
        boundaryReached = true;
        const pct = Math.min(98, Math.max(0, (event.charIndex / text.length) * 100));
        callbacks.onProgressPct(pct);
      }
    };

    utterance.onend = () => {
      if (cleaned) return;
      cleaned = true;
      window.clearInterval(progressTimer);
      window.clearTimeout(noVoiceWatchdog);
      callbacks.onProgressPct(100);
      callbacks.onEnded();
    };

    utterance.onerror = () => {
      if (cleaned) return;
      cleaned = true;
      window.clearInterval(progressTimer);
      window.clearTimeout(noVoiceWatchdog);
      callbacks.onProgressPct(100);
      callbacks.onEnded();
    };

    window.speechSynthesis.speak(utterance);

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      window.clearInterval(progressTimer);
      window.clearTimeout(noVoiceWatchdog);
      utterance.onstart = null;
      utterance.onboundary = null;
      utterance.onend = null;
      utterance.onerror = null;
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    };

    activeSpeechCleanup = cleanup;
    return cleanup;
  } catch {
    return null;
  }
}
