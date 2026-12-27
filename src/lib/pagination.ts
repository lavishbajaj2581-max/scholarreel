export const PAGE_SIZE = 25;
export const COUNTS_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
export const MAX_FIRESTORE_IN_VALUES = 30;

export interface PaginatedSliceResult<T> {
  items: T[];
  hasMore: boolean;
  lastItem: T | null;
}

/**
 * Applies the strict `limit(PAGE_SIZE + 1)` rule:
 * query `pageSize + 1` documents, render only the first `pageSize`,
 * and set `hasMore = docs.length > pageSize` so "Load More Reels" never appears
 * falsely when the total count is an exact multiple of PAGE_SIZE.
 */
export function slicePaginationBatch<T>(
  docs: readonly T[],
  pageSize: number = PAGE_SIZE
): PaginatedSliceResult<T> {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const hasMore = docs.length > safeSize;
  const items = hasMore ? docs.slice(0, safeSize) : [...docs];
  const lastItem = items.length > 0 ? items[items.length - 1] : null;
  return { items, hasMore, lastItem };
}

export interface IdChunkPage {
  batchIds: string[];
  nextOffset: number;
  hasMore: boolean;
  totalIds: number;
}

/**
 * Slices a Library ID list into sequential chunks of `pageSize` (default 25)
 * for batched `where(documentId(), 'in', batchIds)` Firestore lookups.
 */
export function chunkIdsForPage(
  ids: readonly string[],
  offset: number,
  pageSize: number = PAGE_SIZE
): IdChunkPage {
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const raw of ids) {
    const id = typeof raw === 'string' ? raw.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    deduped.push(id);
  }
  const safeSize = Math.max(1, Math.min(MAX_FIRESTORE_IN_VALUES, Math.floor(pageSize)));
  const safeOffset = Math.max(0, Math.min(deduped.length, Math.floor(offset)));
  const batchIds = deduped.slice(safeOffset, safeOffset + safeSize);
  const nextOffset = safeOffset + batchIds.length;
  return {
    batchIds,
    nextOffset,
    hasMore: nextOffset < deduped.length,
    totalIds: deduped.length,
  };
}

/**
 * Normalizes and caps an array of Firestore `in` filter values to the 30-item Firestore limit.
 */
export function normalizeInFilterValues(
  values: readonly string[],
  maxValues: number = MAX_FIRESTORE_IN_VALUES
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= Math.min(MAX_FIRESTORE_IN_VALUES, maxValues)) break;
  }
  return out;
}

/**
 * Detects Firestore missing composite index errors (`failed-precondition`) and logs
 * the full error (including Firebase's one-click index creation URL) to the browser console.
 */
export function isMissingIndexError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    const msg = String(err ?? '');
    return /failed-precondition|requires an index|create_composite/i.test(msg);
  }
  const code = String((err as { code?: unknown }).code ?? '');
  const message = String((err as { message?: unknown }).message ?? '');
  return (
    code === 'failed-precondition' ||
    /failed-precondition|requires an index|create_composite/i.test(message)
  );
}

export function logMissingIndexIfNeeded(err: unknown, queryContext: string): boolean {
  if (!isMissingIndexError(err)) return false;
  console.error(
    `[Firestore Missing Index] Query "${queryContext}" requires a composite index. Create it using the link below:`,
    err
  );
  return true;
}

/**
 * Builds a stable cache key for an Explore interests array (order-independent).
 */
export function buildExploreInterestsKey(interests: readonly string[]): string {
  const normalized = Array.from(
    new Set(
      interests
        .map((s) => (typeof s === 'string' ? s.trim().toLowerCase() : ''))
        .filter(Boolean)
    )
  ).sort();
  return normalized.length > 0 ? normalized.join('|') : '__none__';
}

/**
 * Deduplicates and appends a new page of items while preserving exact sequential order.
 */
export function appendUniqueById<T>(
  existing: readonly T[],
  incoming: readonly T[],
  getId: (item: T) => string
): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const item of existing) {
    const id = getId(item);
    if (!seen.has(id)) {
      seen.add(id);
      merged.push(item);
    }
  }
  for (const item of incoming) {
    const id = getId(item);
    if (!seen.has(id)) {
      seen.add(id);
      merged.push(item);
    }
  }
  return merged;
}

export interface LocalDayBounds {
  startOfDay: Date;
  endOfDay: Date;
  dateKey: string;
}

/**
 * Returns the exact start (00:00:00.000) and end (23:59:59.999) of the current calendar day
 * in the user's local timezone, plus a stable YYYY-MM-DD cache key.
 */
export function getLocalTodayBounds(referenceDate: Date = new Date()): LocalDayBounds {
  const startOfDay = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    0,
    0,
    0,
    0
  );
  const endOfDay = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    23,
    59,
    59,
    999
  );
  const yyyy = startOfDay.getFullYear();
  const mm = String(startOfDay.getMonth() + 1).padStart(2, '0');
  const dd = String(startOfDay.getDate()).padStart(2, '0');
  return {
    startOfDay,
    endOfDay,
    dateKey: `${yyyy}-${mm}-${dd}`,
  };
}

