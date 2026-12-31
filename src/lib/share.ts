import type { FeedItem } from '../types/scholar';

export interface SharePayload {
  url: string;
  title: string;
  text: string;
  kind?: 'reel' | 'site' | 'bite';
  imageDataUrl?: string;
  downloadFilename?: string;
}

export interface ShareDestinationUrls {
  whatsapp: string;
  x: string;
  reddit: string;
  facebook: string;
  linkedin: string;
  email: string;
}

function resolveOrigin(explicitOrigin?: string): string {
  if (explicitOrigin && /^https?:\/\//i.test(explicitOrigin.trim())) {
    return explicitOrigin.trim().replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return 'https://scholarreel.org';
}

/**
 * Builds the canonical share payload for a research reel.
 * Uses `${origin}/reel/${reel.slug || reel.paperId || reel.id}` as requested.
 */
export function buildReelSharePayload(item: FeedItem, explicitOrigin?: string): SharePayload {
  const origin = resolveOrigin(explicitOrigin);
  const slug = String(item.reel.slug || item.reel.paperId || item.reel.id || item.paper.id || '').trim();
  const safeSlug = encodeURIComponent(slug);
  const title = String(item.reel.title || item.paper.title || 'ScholarReel Research Reel').trim();
  return {
    url: `${origin}/reel/${safeSlug}`,
    title,
    text: `"${title}" — Watch this animated research reel on ScholarReel`,
    kind: 'reel',
  };
}

/**
 * Builds the canonical share payload for the ScholarReel homepage itself.
 */
export function buildSiteSharePayload(explicitOrigin?: string): SharePayload {
  const origin = resolveOrigin(explicitOrigin);
  return {
    url: `${origin}/`,
    title: 'ScholarReel — Vertical Research Paper Discovery',
    text: 'Complex research papers turned into 3–5 minute animated reels across 26 academic fields. Explore ScholarReel:',
    kind: 'site',
  };
}

/**
 * Builds properly encoded one-tap fallback share URLs for desktop / WebViews.
 */
export function buildShareDestinationUrls(payload: SharePayload): ShareDestinationUrls {
  const encodedUrl = encodeURIComponent(payload.url);
  const encodedTitle = encodeURIComponent(payload.title);
  const encodedText = encodeURIComponent(payload.text);
  const textIncludesUrl = payload.url ? payload.text.includes(payload.url) : false;
  const combined = textIncludesUrl ? payload.text : `${payload.text}\n${payload.url}`;
  const emailBody = textIncludesUrl ? payload.text : `${payload.text}\n\n${payload.url}`;
  const encodedCombined = encodeURIComponent(combined);
  const encodedEmailBody = encodeURIComponent(emailBody);

  return {
    whatsapp: `https://wa.me/?text=${encodedCombined}`,
    x: textIncludesUrl
      ? `https://twitter.com/intent/tweet?text=${encodedText}`
      : `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
    reddit: `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodedTitle}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
    email: `mailto:?subject=${encodedTitle}&body=${encodedEmailBody}`,
  };
}

/**
 * Invokes `navigator.share({ title, text, url })` SYNCHRONOUSLY inside a user click handler
 * (no preceding `await` so mobile browsers retain user-gesture activation).
 * - Silently ignores `AbortError` (user dismissed the OS share sheet).
 * - Calls `onFallback(payload)` when native share is unavailable or throws a non-Abort error.
 */
export function triggerNativeShareSync(
  payload: SharePayload,
  onFallback: (payload: SharePayload) => void
): void {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    onFallback(payload);
    return;
  }

  try {
    const sharePromise = navigator.share({
      title: payload.title,
      text: payload.text,
      url: payload.url,
    });
    if (sharePromise && typeof sharePromise.catch === 'function') {
      sharePromise.catch((err: unknown) => {
        const name = (err as { name?: string })?.name;
        if (name === 'AbortError') return;
        onFallback(payload);
      });
    }
  } catch (err: unknown) {
    const name = (err as { name?: string })?.name;
    if (name === 'AbortError') return;
    onFallback(payload);
  }
}

export interface BiteSharePayload extends SharePayload {
  kind: 'bite';
  biteSlug: string;
  downloadFilename: string;
  imageFile?: File;
  imageBlob?: Blob;
  imagePreviewUrl?: string;
  forceOpenModal?: boolean;
  /** True when opened before background PNG pre-render finished. */
  promptFreshGesture?: boolean;
}

export type BiteNativeShareResult =
  | 'shared-image-and-link'
  | 'shared-image-only'
  | 'fallback-modal';

/**
 * Checks whether the current browser supports sharing image + caption together
 * (omitting separate `url` so mobile targets like WhatsApp keep both file and link).
 */
export function canShareImageAndLink(payload: Pick<BiteSharePayload, 'imageFile' | 'title' | 'text'>): boolean {
  if (!payload.imageFile) return false;
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return navigator.canShare({
      files: [payload.imageFile],
      title: payload.title,
      text: payload.text,
    });
  } catch {
    return false;
  }
}

/**
 * Checks whether the current browser supports sharing an image file alone (iOS Safari quirk).
 */
export function canShareImageOnly(imageFile?: File): boolean {
  if (!imageFile) return false;
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return navigator.canShare({ files: [imageFile] });
  } catch {
    return false;
  }
}

/**
 * Synchronous native share flow strictly for Knowledge Bites.
 * Attempt 1: `{ files: [file], title, text }` (NO separate `url` field!).
 * Attempt 2 / unsupported / error: opens `<ShareBiteModal />` via `onFallback` —
 * NEVER falls back silently to link-only `navigator.share({ url })`.
 */
export function triggerKnowledgeBiteNativeShareSync(
  payload: BiteSharePayload,
  onFallback: (payload: BiteSharePayload) => void
): BiteNativeShareResult {
  if (payload.forceOpenModal || !payload.imageFile) {
    onFallback(payload);
    return 'fallback-modal';
  }

  if (canShareImageAndLink(payload)) {
    try {
      const sharePromise = navigator.share({
        files: [payload.imageFile],
        title: payload.title,
        text: payload.text,
      });
      if (sharePromise && typeof sharePromise.catch === 'function') {
        sharePromise.catch((err: unknown) => {
          const name = (err as { name?: string })?.name;
          if (name === 'AbortError') return;
          onFallback(payload);
        });
      }
      return 'shared-image-and-link';
    } catch (err: unknown) {
      const name = (err as { name?: string })?.name;
      if (name === 'AbortError') return 'shared-image-and-link';
      onFallback(payload);
      return 'fallback-modal';
    }
  }

  // Attempt 2 (iOS Safari quirk) & Desktop: show <ShareBiteModal /> with PNG preview + explicit share controls
  onFallback(payload);
  return 'fallback-modal';
}
