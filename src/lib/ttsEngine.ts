import type { ReelScene, ReelSceneTiming } from '../types/scholar';
import { isValidPublicAudioUrl, normalizeSceneTimings, sanitizeAudioSlug } from './reelAudio';
import { ensureAudioOriginPreconnect, putAudioBlobInCache } from '../utils/audioCache';

// 1-sample silent PCM WAV (used solely to unlock iOS/Android HTMLAudioElement inside a user tap gesture)
const SILENT_WAV_DATA_URL =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export interface ResolvedReelAudio {
  audioUrl: string;
  playbackUrl?: string;
  audioDurationSec?: number;
  audioModel?: string;
  sceneTimings?: ReelSceneTiming[];
  cached?: boolean;
  isLiveSynthesized?: boolean;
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
let sharedAudioUnlocked = false;
let sharedAudioLoadedUrl: string | null = null;
let sharedAudioOwnerId: string | null = null;
let pendingCanPlayHandler: (() => void) | null = null;

function clearPendingCanPlay(el: HTMLAudioElement | null): void {
  if (el && pendingCanPlayHandler) {
    el.removeEventListener('canplay', pendingCanPlayHandler);
  }
  pendingCanPlayHandler = null;
}

function decodeBase64ToAudioBlob(base64: string, mimeType = 'audio/mpeg'): Blob | null {
  try {
    if (typeof atob !== 'function') return null;
    const binary = atob(base64);
    const len = binary.length;
    if (len === 0) return null;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType || 'audio/mpeg' });
  } catch {
    return null;
  }
}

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

/**
 * Returns the persistent app-root singleton HTMLAudioElement.
 * Reusing ONE element across all reel opens and swipes preserves mobile gesture unlock
 * and eliminates audio hardware re-instantiation latency.
 */
export function getSharedAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudioEl) {
    const el = new Audio();
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    (el as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
    sharedAudioEl = el;
  }
  return sharedAudioEl;
}

export function getSharedAudioState(): {
  element: HTMLAudioElement | null;
  loadedUrl: string | null;
  ownerId: string | null;
  unlocked: boolean;
} {
  return {
    element: sharedAudioEl,
    loadedUrl: sharedAudioLoadedUrl,
    ownerId: sharedAudioOwnerId,
    unlocked: sharedAudioUnlocked,
  };
}

export function setSharedAudioOwnership(ownerId: string | null, loadedUrl: string | null): void {
  sharedAudioOwnerId = ownerId;
  sharedAudioLoadedUrl = loadedUrl;
}

/**
 * Unlocks browser/mobile audio playback synchronously inside a user tap/pointer gesture
 * without producing audible sound (safe even when the tap turns out to be a double-tap Like).
 */
export function unlockSharedAudio(): HTMLAudioElement | null {
  const el = getSharedAudioElement();
  if (!el) return null;
  if (sharedAudioUnlocked) return el;
  try {
    // Only run the silent unlock blip if no real reel audio is already loaded/playing
    if (el.paused && (!el.src || el.src === SILENT_WAV_DATA_URL)) {
      el.src = SILENT_WAV_DATA_URL;
      el.muted = true;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        void playPromise
          .then(() => {
            sharedAudioUnlocked = true;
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
        sharedAudioUnlocked = true;
        el.muted = false;
      }
    } else if (!el.paused) {
      sharedAudioUnlocked = true;
    }
  } catch {
    el.muted = false;
  }
  return el;
}

/**
 * Synchronously sets src on the singleton HTMLAudioElement and starts playback immediately
 * (progressive HTTP streaming via `canplay`, never waiting for `canplaythrough` or modal mount).
 */
export function primeAndPlaySharedAudio(params: {
  ownerId: string;
  src: string;
  canonicalUrl: string;
  playbackRate?: number;
  startAtSec?: number;
  onPlaybackBlocked?: () => void;
}): HTMLAudioElement | null {
  const { ownerId, src, canonicalUrl, playbackRate = 1, startAtSec = 0, onPlaybackBlocked } = params;
  const el = getSharedAudioElement();
  if (!el || !src) return null;

  ensureAudioOriginPreconnect(canonicalUrl);
  clearPendingCanPlay(el);

  const isSameCanonical = sharedAudioLoadedUrl === canonicalUrl && Boolean(el.src);
  sharedAudioOwnerId = ownerId;
  sharedAudioLoadedUrl = canonicalUrl;

  if (!isSameCanonical) {
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    el.src = src;
    try {
      if (startAtSec > 0.25) {
        el.currentTime = startAtSec;
      }
    } catch {
      // Wait for metadata before seeking
    }
  }

  el.muted = false;
  el.playbackRate = playbackRate;

  const attemptPlay = () => {
    // Only proceed if this call still owns the singleton track
    if (sharedAudioLoadedUrl !== canonicalUrl) return;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.then === 'function') {
      void playPromise
        .then(() => {
          sharedAudioUnlocked = true;
        })
        .catch((err: unknown) => {
          const name = (err as { name?: string })?.name;
          if (name === 'AbortError') return;
          // If still buffering, wait for `canplay` (never `canplaythrough`) and retry once
          if (el.readyState < 3 && sharedAudioLoadedUrl === canonicalUrl) {
            clearPendingCanPlay(el);
            const onCanPlay = () => {
              clearPendingCanPlay(el);
              if (sharedAudioLoadedUrl !== canonicalUrl) return;
              void el.play().then(
                () => {
                  sharedAudioUnlocked = true;
                },
                () => {
                  onPlaybackBlocked?.();
                }
              );
            };
            pendingCanPlayHandler = onCanPlay;
            el.addEventListener('canplay', onCanPlay, { once: true });
          } else {
            onPlaybackBlocked?.();
          }
        });
    } else {
      sharedAudioUnlocked = true;
    }
  };

  attemptPlay();
  return el;
}

/**
 * Pauses/resets the singleton HTMLAudioElement only if `ownerId` still owns it.
 * Prevents background cards from accidentally halting the fullscreen modal's audio.
 */
export function stopSharedAudioIfOwner(ownerId: string, resetTime = true): void {
  if (!sharedAudioEl || sharedAudioOwnerId !== ownerId) return;
  clearPendingCanPlay(sharedAudioEl);
  try {
    sharedAudioEl.pause();
    if (resetTime && sharedAudioEl.currentTime > 0) {
      sharedAudioEl.currentTime = 0;
    }
  } catch {
    // Ignore media reset quirks
  }
  if (resetTime) {
    sharedAudioOwnerId = null;
  }
}

/**
 * Immediately pauses every registered HTMLAudioElement and the singleton, resets playback to 0,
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

  clearPendingCanPlay(sharedAudioEl);
  sharedAudioOwnerId = null;
  sharedAudioLoadedUrl = null;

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
  const trimmed = data.audioUrl.trim();
  ensureAudioOriginPreconnect(trimmed);
  resolvedReelAudioCache.set(safeSlug, {
    ...data,
    audioUrl: trimmed,
  });
}

/**
 * Requests or retrieves the single full-reel MP3 URL from POST /api/reel-audio.
 * If the server had to synthesize live audio, decodes the returned base64 MP3 directly
 * into a local Blob URL + Cache API entry so playback starts immediately without waiting
 * for server-to-Supabase upload and browser re-download.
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
        audioBase64?: string;
        audioMimeType?: string;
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

      const canonicalUrl = payload.audioUrl.trim();
      ensureAudioOriginPreconnect(canonicalUrl);

      let playbackUrl = canonicalUrl;
      let isLiveSynthesized = false;
      if (typeof payload.audioBase64 === 'string' && payload.audioBase64.length > 0) {
        const blob = decodeBase64ToAudioBlob(payload.audioBase64, payload.audioMimeType || 'audio/mpeg');
        if (blob) {
          const cachedBlobUrl = await putAudioBlobInCache(canonicalUrl, blob);
          if (cachedBlobUrl) {
            playbackUrl = cachedBlobUrl;
            isLiveSynthesized = true;
          }
        }
      }

      const resolved: ResolvedReelAudio = {
        audioUrl: canonicalUrl,
        playbackUrl,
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
        isLiveSynthesized,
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
