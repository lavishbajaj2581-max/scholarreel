import type { ReelScene, ReelSceneTiming } from '../types/scholar';
import { isValidPublicAudioUrl, normalizeSceneTimings, sanitizeAudioSlug } from './reelAudio';

// 1-sample silent PCM WAV (used solely to unlock iOS/Android HTMLAudioElement inside a user tap gesture)
const SILENT_WAV_DATA_URL =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export interface ResolvedReelAudio {
  audioUrl: string;
  audioDurationSec?: number;
  audioModel?: string;
  sceneTimings?: ReelSceneTiming[];
  cached?: boolean;
}

export type ReelAudioFetchResult =
  | { status: 'ready'; data: ResolvedReelAudio }
  | { status: 'aborted' }
  | { status: 'rate_limited'; error: string }
  | { status: 'error'; error: string };

const resolvedReelAudioCache = new Map<string, ResolvedReelAudio>();
const inflightReelAudioRequests = new Map<string, Promise<ReelAudioFetchResult>>();
const activeAbortControllers = new Set<AbortController>();
const registeredAudioElements = new Set<HTMLAudioElement>();

let sharedAudioEl: HTMLAudioElement | null = null;

export function registerAudioElement(el: HTMLAudioElement | null): () => void {
  if (!el) return () => {};
  registeredAudioElements.add(el);
  return () => {
    registeredAudioElements.delete(el);
  };
}

export function registerAudioAbortController(controller: AbortController): () => void {
  activeAbortControllers.add(controller);
  return () => {
    activeAbortControllers.delete(controller);
  };
}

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

/**
 * Immediately pauses every registered HTMLAudioElement, resets playback to 0,
 * and aborts any pending /api/reel-audio requests.
 */
export function stopAllSharedAudio(): void {
  for (const controller of activeAbortControllers) {
    try {
      controller.abort();
    } catch {
      // Ignore
    }
  }
  activeAbortControllers.clear();

  const elementsToStop = new Set<HTMLAudioElement>(registeredAudioElements);
  if (sharedAudioEl) {
    elementsToStop.add(sharedAudioEl);
  }
  for (const el of elementsToStop) {
    try {
      el.pause();
      if (el.currentTime > 0) {
        el.currentTime = 0;
      }
    } catch {
      // Ignore media reset quirks
    }
  }
}

export function getCachedReelAudio(doiSlug: string): ResolvedReelAudio | null {
  const safeSlug = sanitizeAudioSlug(doiSlug);
  if (!safeSlug) return null;
  return resolvedReelAudioCache.get(safeSlug) ?? null;
}

export function setCachedReelAudio(doiSlug: string, data: ResolvedReelAudio): void {
  const safeSlug = sanitizeAudioSlug(doiSlug);
  if (!safeSlug || !isValidPublicAudioUrl(data.audioUrl)) return;
  resolvedReelAudioCache.set(safeSlug, {
    ...data,
    audioUrl: data.audioUrl.trim(),
  });
}

/**
 * Requests or retrieves the single full-reel MP3 URL from POST /api/reel-audio.
 * Deduplicates concurrent requests per doiSlug and caches resolved URLs in memory for the session.
 */
export async function fetchFullReelAudio(params: {
  doiSlug: string;
  scenes: ReadonlyArray<Pick<ReelScene, 'id' | 'narration'>>;
  signal?: AbortSignal;
}): Promise<ReelAudioFetchResult> {
  const { doiSlug, scenes, signal } = params;
  if (signal?.aborted) {
    return { status: 'aborted' };
  }

  const safeSlug = sanitizeAudioSlug(doiSlug);
  if (!safeSlug || scenes.length === 0) {
    return { status: 'error', error: 'Invalid reel identifier or empty scenes.' };
  }

  const cached = resolvedReelAudioCache.get(safeSlug);
  if (cached) {
    return { status: 'ready', data: cached };
  }

  const existing = inflightReelAudioRequests.get(safeSlug);
  if (existing) {
    if (!signal) return existing;
    return new Promise<ReelAudioFetchResult>((resolve) => {
      const onAbort = () => resolve({ status: 'aborted' });
      signal.addEventListener('abort', onAbort, { once: true });
      void existing.then((result) => {
        signal.removeEventListener('abort', onAbort);
        resolve(signal.aborted ? { status: 'aborted' } : result);
      });
    });
  }

  const requestTask = (async (): Promise<ReelAudioFetchResult> => {
    try {
      const response = await fetch('/api/reel-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          doiSlug: safeSlug,
          scenes: scenes.map((s) => ({
            id: s.id,
            narration: s.narration,
          })),
        }),
      });

      if (signal?.aborted) {
        return { status: 'aborted' };
      }

      const payload = (await response.json().catch(() => ({}))) as {
        audioUrl?: string;
        audioDurationSec?: number;
        audioModel?: string;
        sceneTimings?: unknown;
        cached?: boolean;
        error?: string;
      };

      if (response.status === 429) {
        return {
          status: 'rate_limited',
          error: payload.error || 'Studio audio is temporarily rate-limited. Please try again in a moment.',
        };
      }

      if (!response.ok || !isValidPublicAudioUrl(payload.audioUrl)) {
        return {
          status: 'error',
          error: payload.error || 'Studio audio could not be prepared right now.',
        };
      }

      const resolved: ResolvedReelAudio = {
        audioUrl: payload.audioUrl.trim(),
        ...(typeof payload.audioDurationSec === 'number' &&
        Number.isFinite(payload.audioDurationSec) &&
        payload.audioDurationSec > 0
          ? { audioDurationSec: payload.audioDurationSec }
          : {}),
        ...(typeof payload.audioModel === 'string' && payload.audioModel.trim()
          ? { audioModel: payload.audioModel.trim() }
          : {}),
        ...(normalizeSceneTimings(payload.sceneTimings)
          ? { sceneTimings: normalizeSceneTimings(payload.sceneTimings) }
          : {}),
        cached: Boolean(payload.cached),
      };

      resolvedReelAudioCache.set(safeSlug, resolved);
      return { status: 'ready', data: resolved };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || signal?.aborted) {
        return { status: 'aborted' };
      }
      return {
        status: 'error',
        error: 'Network error while preparing studio audio.',
      };
    }
  })();

  inflightReelAudioRequests.set(safeSlug, requestTask);
  try {
    return await requestTask;
  } finally {
    inflightReelAudioRequests.delete(safeSlug);
  }
}
