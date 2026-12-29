import type { FeedItem, Reel } from '../types/scholar.ts';

export interface ReelEngagementOverride {
  likeCount?: number;
  saveCount?: number;
  commentCount?: number;
}

export type ReelEngagementOverrideMap = Record<string, ReelEngagementOverride>;

export interface ReelIdLike {
  docId?: string;
  id?: string;
  paperId?: string;
  slug?: string;
}

export interface CommentValidationResult {
  valid: boolean;
  text: string;
  error?: string;
}

export const COMMENT_MIN_LENGTH = 1;
export const COMMENT_MAX_LENGTH = 1000;

/**
 * Resolves the canonical Firestore document ID for a reel (`reels/{docId}`).
 * Priority: explicit `docId` -> `id` -> `paperId`.
 * Avoids returning an `-explained` SEO slug when another candidate is present.
 */
export function resolveReelDocId(input: ReelIdLike | FeedItem | null | undefined): string {
  if (!input) return '';

  // Support passing a FeedItem directly
  if ('reel' in input && input.reel) {
    const reelCandidate = resolveReelDocId(input.reel);
    if (reelCandidate) return reelCandidate;
    return typeof input.paper?.id === 'string' ? input.paper.id.trim() : '';
  }

  const reel = input as ReelIdLike;
  const docId = typeof reel.docId === 'string' ? reel.docId.trim() : '';
  if (docId) return docId;

  const id = typeof reel.id === 'string' ? reel.id.trim() : '';
  const paperId = typeof reel.paperId === 'string' ? reel.paperId.trim() : '';
  const slug = typeof reel.slug === 'string' ? reel.slug.trim() : '';

  // Prefer paperId if `id` looks like an SEO slug (`-explained`) and `paperId` differs
  if (id && id.endsWith('-explained') && id === slug && paperId && !paperId.endsWith('-explained')) {
    return paperId;
  }

  if (id) return id;
  if (paperId) return paperId;
  return '';
}

/**
 * Checks if a candidate ID looks like an SEO permalink slug rather than a Firestore doc.id.
 */
export function isLikelyReelSeoSlug(id: string | null | undefined, slug?: string | null): boolean {
  const clean = typeof id === 'string' ? id.trim() : '';
  if (!clean) return false;
  if (clean.endsWith('-explained')) return true;
  if (slug && clean === slug.trim() && clean.includes('-') && !clean.includes('_')) return true;
  return false;
}

/**
 * Clamps any numeric counter safely to a non-negative integer.
 */
export function clampEngagementCount(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.round(n));
}

/**
 * Computes the next counter value after applying a +/- delta, clamped at 0.
 */
export function applyCounterDelta(current: unknown, delta: 1 | -1): number {
  return clampEngagementCount(clampEngagementCount(current) + delta);
}

/**
 * Returns live display counts combining Firestore reel fields (including legacy `likes`)
 * with the shared global `engagementOverrides` map keyed by canonical `reelDocId`.
 */
export function getDisplayEngagementCounts(
  reel: Partial<Reel> | null | undefined,
  overrides?: ReelEngagementOverrideMap,
  overrideKey?: string
): { likeCount: number; saveCount: number; commentCount: number } {
  if (!reel) return { likeCount: 0, saveCount: 0, commentCount: 0 };

  const key = overrideKey || resolveReelDocId(reel);
  const override = key && overrides ? overrides[key] : undefined;

  const baseLikes = reel.likeCount ?? reel.likes ?? 0;
  const baseSaves = reel.saveCount ?? 0;
  const baseComments = reel.commentCount ?? 0;

  return {
    likeCount: clampEngagementCount(override?.likeCount ?? baseLikes),
    saveCount: clampEngagementCount(override?.saveCount ?? baseSaves),
    commentCount: clampEngagementCount(override?.commentCount ?? baseComments),
  };
}

/**
 * Extracts a Firebase error code/message safely for logging and user-facing toasts.
 */
export function extractFirebaseErrorInfo(err: unknown): { code: string; message: string } {
  if (err && typeof err === 'object') {
    const rec = err as { code?: unknown; message?: unknown };
    return {
      code: typeof rec.code === 'string' && rec.code ? rec.code : 'unknown',
      message: typeof rec.message === 'string' && rec.message ? rec.message : String(err),
    };
  }
  return { code: 'unknown', message: String(err ?? 'Unknown error') };
}

/**
 * Validates and trims a user comment before writing to `reels/{reelDocId}/comments`.
 */
export function validateCommentText(raw: string): CommentValidationResult {
  const text = String(raw ?? '').trim();
  if (text.length < COMMENT_MIN_LENGTH) {
    return { valid: false, text: '', error: 'Please write a comment before posting.' };
  }
  if (text.length > COMMENT_MAX_LENGTH) {
    return {
      valid: false,
      text: text.slice(0, COMMENT_MAX_LENGTH),
      error: `Comments must be ${COMMENT_MAX_LENGTH} characters or fewer.`,
    };
  }
  return { valid: true, text };
}

/**
 * Reconciles the displayed comment count after fetching comments from Firestore.
 * Only raises the displayed count if more comments were fetched than currently displayed.
 */
export function reconcileFetchedCommentCount(
  fetchedCount: number,
  currentDisplayedCount: number
): number {
  const safeFetched = clampEngagementCount(fetchedCount);
  const safeCurrent = clampEngagementCount(currentDisplayedCount);
  return Math.max(safeFetched, safeCurrent);
}

/**
 * Resolves a human-friendly author display name for a newly posted comment.
 */
export function resolveCommentAuthorName(
  currentUser: { displayName?: string | null; email?: string | null } | null | undefined,
  userProfile: { displayName?: string | null; name?: string | null } | null | undefined
): string {
  const candidates = [
    currentUser?.displayName,
    userProfile?.displayName,
    userProfile?.name,
    currentUser?.email ? currentUser.email.split('@')[0] : null,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      return c.trim().slice(0, 120);
    }
  }
  return 'Researcher';
}
