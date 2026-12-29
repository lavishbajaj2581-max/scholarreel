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
  const encodedCombined = encodeURIComponent(`${payload.text}\n${payload.url}`);
  const encodedEmailBody = encodeURIComponent(`${payload.text}\n\n${payload.url}`);

  return {
    whatsapp: `https://wa.me/?text=${encodedCombined}`,
    x: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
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
