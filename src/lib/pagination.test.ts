import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  appendUniqueById,
  buildExploreInterestsKey,
  chunkIdsForPage,
  COUNTS_CACHE_TTL_MS,
  getLocalTodayBounds,
  isMissingIndexError,
  MAX_FIRESTORE_IN_VALUES,
  normalizeInFilterValues,
  PAGE_SIZE,
  slicePaginationBatch,
} from './pagination';

describe('pagination constants & helpers', () => {
  it('uses shared PAGE_SIZE of 25, 30-minute counts TTL, and 30-item Firestore IN cap', () => {
    assert.equal(PAGE_SIZE, 25);
    assert.equal(COUNTS_CACHE_TTL_MS, 30 * 60 * 1000);
    assert.equal(MAX_FIRESTORE_IN_VALUES, 30);
  });

  it('slicePaginationBatch handles < 25, exact 25, and 26 docs correctly', () => {
    const docs24 = Array.from({ length: 24 }, (_, i) => ({ id: `d${i + 1}` }));
    const res24 = slicePaginationBatch(docs24, PAGE_SIZE);
    assert.equal(res24.items.length, 24);
    assert.equal(res24.hasMore, false);
    assert.deepEqual(res24.lastItem, { id: 'd24' });

    const docs25 = Array.from({ length: 25 }, (_, i) => ({ id: `d${i + 1}` }));
    const res25 = slicePaginationBatch(docs25, PAGE_SIZE);
    assert.equal(res25.items.length, 25);
    assert.equal(res25.hasMore, false);
    assert.deepEqual(res25.lastItem, { id: 'd25' });

    const docs26 = Array.from({ length: 26 }, (_, i) => ({ id: `d${i + 1}` }));
    const res26 = slicePaginationBatch(docs26, PAGE_SIZE);
    assert.equal(res26.items.length, 25);
    assert.equal(res26.hasMore, true);
    assert.deepEqual(res26.lastItem, { id: 'd25' });
  });

  it('slicePaginationBatch handles empty arrays cleanly', () => {
    const res = slicePaginationBatch([], PAGE_SIZE);
    assert.deepEqual(res.items, []);
    assert.equal(res.hasMore, false);
    assert.equal(res.lastItem, null);
  });

  it('chunkIdsForPage slices sequentially in batches of 25 with dedupe and exact-multiple handling', () => {
    const ids = [
      ...Array.from({ length: 50 }, (_, i) => `id-${i + 1}`),
      'id-1',
      'id-25',
      '   ',
    ];
    const page1 = chunkIdsForPage(ids, 0, PAGE_SIZE);
    assert.equal(page1.totalIds, 50);
    assert.equal(page1.batchIds.length, 25);
    assert.equal(page1.batchIds[0], 'id-1');
    assert.equal(page1.batchIds[24], 'id-25');
    assert.equal(page1.nextOffset, 25);
    assert.equal(page1.hasMore, true);

    const page2 = chunkIdsForPage(ids, page1.nextOffset, PAGE_SIZE);
    assert.equal(page2.batchIds.length, 25);
    assert.equal(page2.batchIds[0], 'id-26');
    assert.equal(page2.batchIds[24], 'id-50');
    assert.equal(page2.nextOffset, 50);
    assert.equal(page2.hasMore, false);
  });

  it('chunkIdsForPage caps batch size at 30 for Firestore IN safety', () => {
    const ids = Array.from({ length: 40 }, (_, i) => `r-${i}`);
    const res = chunkIdsForPage(ids, 0, 50);
    assert.equal(res.batchIds.length, 30);
    assert.equal(res.hasMore, true);
    assert.equal(res.nextOffset, 30);
  });

  it('normalizeInFilterValues trims, deduplicates case-insensitively, and caps at 30', () => {
    const raw = [
      ' Physics ',
      'physics',
      'Medicine',
      '',
      ...Array.from({ length: 35 }, (_, i) => `Field ${i}`),
    ];
    const normalized = normalizeInFilterValues(raw);
    assert.equal(normalized.length, 30);
    assert.equal(normalized[0], 'Physics');
    assert.equal(normalized[1], 'Medicine');
    assert.equal(
      normalized.filter((v) => v.toLowerCase() === 'physics').length,
      1
    );
  });

  it('isMissingIndexError detects failed-precondition and composite index URL messages', () => {
    assert.equal(
      isMissingIndexError({ code: 'failed-precondition', message: 'needs index' }),
      true
    );
    assert.equal(
      isMissingIndexError(
        new Error('The query requires an index. You can create it here: https://console.firebase.google.com/create_composite?id=123')
      ),
      true
    );
    assert.equal(
      isMissingIndexError({ code: 'resource-exhausted', message: 'Quota exceeded' }),
      false
    );
    assert.equal(isMissingIndexError(null), false);
  });

  it('buildExploreInterestsKey is order-independent and normalizes empty/whitespace inputs', () => {
    assert.equal(buildExploreInterestsKey([]), '__none__');
    assert.equal(buildExploreInterestsKey(['  ', '']), '__none__');
    assert.equal(
      buildExploreInterestsKey(['Physics', 'Computer Science', 'physics']),
      buildExploreInterestsKey(['computer science', 'Physics'])
    );
  });

  it('appendUniqueById preserves exact sequential order while deduplicating', () => {
    const first = [
      { id: 'a', v: 1 },
      { id: 'b', v: 2 },
    ];
    const second = [
      { id: 'b', v: 99 },
      { id: 'c', v: 3 },
      { id: 'a', v: 100 },
    ];
    const merged = appendUniqueById(first, second, (x) => x.id);
    assert.deepEqual(merged, [
      { id: 'a', v: 1 },
      { id: 'b', v: 2 },
      { id: 'c', v: 3 },
    ]);
  });

  it('getLocalTodayBounds computes exact 00:00:00.000 to 23:59:59.999 bounds in local timezone', () => {
    const sample = new Date(2026, 0, 5, 14, 37, 22, 456); // Jan 5, 2026 local
    const { startOfDay, endOfDay, dateKey } = getLocalTodayBounds(sample);

    assert.equal(startOfDay.getFullYear(), 2026);
    assert.equal(startOfDay.getMonth(), 0);
    assert.equal(startOfDay.getDate(), 5);
    assert.equal(startOfDay.getHours(), 0);
    assert.equal(startOfDay.getMinutes(), 0);
    assert.equal(startOfDay.getSeconds(), 0);
    assert.equal(startOfDay.getMilliseconds(), 0);

    assert.equal(endOfDay.getFullYear(), 2026);
    assert.equal(endOfDay.getMonth(), 0);
    assert.equal(endOfDay.getDate(), 5);
    assert.equal(endOfDay.getHours(), 23);
    assert.equal(endOfDay.getMinutes(), 59);
    assert.equal(endOfDay.getSeconds(), 59);
    assert.equal(endOfDay.getMilliseconds(), 999);

    assert.equal(endOfDay.getTime() - startOfDay.getTime(), 24 * 60 * 60 * 1000 - 1);
    assert.equal(dateKey, '2026-01-05');
  });
});
