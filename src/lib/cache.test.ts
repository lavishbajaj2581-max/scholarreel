import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearClientCache,
  getCached,
  invalidateCache,
  setCached,
  withSingleFlight,
} from './clientCache.ts';
import {
  clearFirestoreRestCaches,
  fetchGlobalStatsViaRest,
  fetchLatestPublishedReelsViaRest,
  fetchRelatedReelsViaRest,
  fetchSitemapEntriesViaRest,
  getServerFirestoreTelemetry,
  MAX_SERVER_QUERIES_PER_HOUR,
  QUOTA_COOLDOWN_MS,
  REST_CACHE_TTL_MS,
  REST_PAGE_LIMIT,
  REST_SIX_HOUR_CACHE_TTL_MS,
} from './firestoreRest.ts';

test('clientCache stores and retrieves values before TTL expiration', () => {
  clearClientCache();
  assert.deepEqual(getCached('feed:page:initial:20'), { hit: false });

  setCached('feed:page:initial:20', [{ id: 'r1' }], 60_000, false);
  assert.deepEqual(getCached('feed:page:initial:20'), {
    hit: true,
    value: [{ id: 'r1' }],
  });
});

test('clientCache expires entries cleanly after TTL passes', async () => {
  clearClientCache();
  setCached('reel:expiring', { id: 'r-exp' }, 20, false);
  assert.equal(getCached('reel:expiring').hit, true);

  await new Promise((resolve) => setTimeout(resolve, 35));
  assert.deepEqual(getCached('reel:expiring'), { hit: false });
});

test('clientCache caches null misses explicitly', () => {
  clearClientCache();
  setCached('reel:missing-slug', null, 5_000, false);
  const res = getCached<null>('reel:missing-slug');
  assert.equal(res.hit, true);
  assert.equal(res.value, null);
});

test('clientCache invalidateCache removes matching keys and prefixes only', () => {
  clearClientCache();
  setCached('comments:r1', [{ id: 'c1' }], 60_000, false);
  setCached('comments:r1:extra', [{ id: 'c2' }], 60_000, false);
  setCached('comments:r2', [{ id: 'c3' }], 60_000, false);

  invalidateCache('comments:r1');
  assert.equal(getCached('comments:r1').hit, false);
  assert.equal(getCached('comments:r1:extra').hit, false);
  assert.equal(getCached('comments:r2').hit, true);
});

test('withSingleFlight deduplicates concurrent calls and releases slot on completion', async () => {
  clearClientCache();
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 25));
    return { count: calls };
  };

  const [a, b, c] = await Promise.all([
    withSingleFlight('single:key', fetcher),
    withSingleFlight('single:key', fetcher),
    withSingleFlight('single:key', fetcher),
  ]);

  assert.equal(calls, 1);
  assert.deepEqual(a, { count: 1 });
  assert.deepEqual(b, { count: 1 });
  assert.deepEqual(c, { count: 1 });

  const d = await withSingleFlight('single:key', fetcher);
  assert.equal(calls, 2);
  assert.deepEqual(d, { count: 2 });
});

test('firestoreRest uses long TTL (>= 1 hour) and bounds related reels cleanly', async () => {
  clearFirestoreRestCaches();
  assert.ok(REST_CACHE_TTL_MS >= 60 * 60 * 1000, 'Server REST cache TTL must be at least 1 hour');

  const prevFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async (input) => {
    fetchCalls += 1;
    const url = String(input);
    if (url.includes(':runQuery')) {
      return new Response(
        JSON.stringify(
          Array.from({ length: 6 }, (_, i) => ({
            document: {
              name: `projects/test/databases/(default)/documents/reels/r-${i}`,
              fields: {
                title: { stringValue: `Reel ${i}` },
                fieldSlug: { stringValue: 'physics' },
                status: { stringValue: 'published' },
                publishedAtIso: { stringValue: `2026-12-0${i + 1}T00:00:00Z` },
              },
            },
          }))
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  };

  try {
    const first = await fetchRelatedReelsViaRest('physics', 'r-0', 4);
    const second = await fetchRelatedReelsViaRest('physics', 'r-1', 4);
    assert.ok(first.length <= 4);
    assert.ok(first.every((item) => item.reel.id !== 'r-0'));
    assert.ok(second.every((item) => item.reel.id !== 'r-1'));
    assert.equal(fetchCalls, 1, 'Repeated related-reels lookups must hit in-memory cache');
  } finally {
    globalThis.fetch = prevFetch;
    clearFirestoreRestCaches();
  }
});

test('fetchSitemapEntriesViaRest reads single stats/catalog doc and never scans reels', async () => {
  clearFirestoreRestCaches();
  assert.equal(REST_SIX_HOUR_CACHE_TTL_MS, 6 * 60 * 60 * 1000);
  const prevFetch = globalThis.fetch;
  const seenUrls: string[] = [];

  globalThis.fetch = async (input) => {
    const url = String(input);
    seenUrls.push(url);
    if (url.includes('/documents/stats/catalog')) {
      return new Response(
        JSON.stringify({
          name: 'projects/test/databases/(default)/documents/stats/catalog',
          fields: {
            items: {
              arrayValue: {
                values: [
                  {
                    mapValue: {
                      fields: {
                        id: { stringValue: 'r-1' },
                        slug: { stringValue: 'quantum-batteries' },
                        updatedAtIso: { stringValue: '2026-12-20T00:00:00Z' },
                      },
                    },
                  },
                ],
              },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected Firestore REST URL: ${url}`);
  };

  try {
    const entries = await fetchSitemapEntriesViaRest();
    assert.deepEqual(entries, [
      { slug: 'quantum-batteries', lastmod: '2026-12-20T00:00:00Z' },
    ]);
    assert.equal(seenUrls.length, 1);
    assert.ok(seenUrls[0].includes('/documents/stats/catalog'));

    const cachedEntries = await fetchSitemapEntriesViaRest();
    assert.equal(cachedEntries.length, 1);
    assert.equal(seenUrls.length, 1, 'Second sitemap read must hit in-memory cache');
  } finally {
    globalThis.fetch = prevFetch;
    clearFirestoreRestCaches();
  }
});

test('fetchGlobalStatsViaRest reads single stats/global doc and supports fieldCounts', async () => {
  clearFirestoreRestCaches();
  const prevFetch = globalThis.fetch;
  let calls = 0;

  globalThis.fetch = async (input) => {
    calls += 1;
    const url = String(input);
    assert.ok(url.includes('/documents/stats/global'));
    return new Response(
      JSON.stringify({
        name: 'projects/test/databases/(default)/documents/stats/global',
        fields: {
          totalPublished: { integerValue: '98' },
          fieldCounts: {
            mapValue: { fields: { Physics: { integerValue: '12' } } },
          },
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const stats = await fetchGlobalStatsViaRest();
    assert.equal(stats?.totalPublished, 98);
    assert.equal(stats?.fieldCounts.Physics, 12);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = prevFetch;
    clearFirestoreRestCaches();
  }
});

test('fetchLatestPublishedReelsViaRest reads single stats/catalog doc and clamps results to 25', async () => {
  clearFirestoreRestCaches();
  const prevFetch = globalThis.fetch;
  let calls = 0;
  let seenUrl = '';

  globalThis.fetch = async (input) => {
    calls += 1;
    seenUrl = String(input);
    const values = Array.from({ length: 30 }, (_, idx) => ({
      mapValue: {
        fields: {
          id: { stringValue: `r-latest-${idx}` },
          slug: { stringValue: `latest-test-${idx}` },
          title: { stringValue: `Latest Test ${idx}` },
          field: { stringValue: 'Computer Science' },
          domain: { stringValue: 'Physical Sciences' },
          updatedAtIso: {
            stringValue: `2026-12-${String(Math.min(28, 1 + idx)).padStart(2, '0')}T00:00:00Z`,
          },
        },
      },
    }));
    return new Response(
      JSON.stringify({
        name: 'projects/test/databases/(default)/documents/stats/catalog',
        fields: {
          updatedAtIso: { stringValue: '2026-12-27T00:00:00Z' },
          items: { arrayValue: { values } },
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const items = await fetchLatestPublishedReelsViaRest(150);
    assert.equal(calls, 1);
    assert.ok(seenUrl.includes('/documents/stats/catalog'));
    assert.equal(items.length, REST_PAGE_LIMIT);
    assert.equal(REST_PAGE_LIMIT, 25);
  } finally {
    globalThis.fetch = prevFetch;
    clearFirestoreRestCaches();
  }
});

test('server circuit breaker trips 15-minute cooldown on HTTP 429 RESOURCE_EXHAUSTED', async () => {
  clearFirestoreRestCaches();
  const prevFetch = globalThis.fetch;
  let networkCalls = 0;

  globalThis.fetch = async () => {
    networkCalls += 1;
    return new Response(
      JSON.stringify({
        error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded.' },
      }),
      { status: 429, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const first = await fetchGlobalStatsViaRest();
    assert.equal(first, null);
    assert.equal(networkCalls, 1);
    const telemetry = getServerFirestoreTelemetry();
    assert.equal(telemetry.breakerActive, true);
    assert.ok(telemetry.quotaCooldownUntil >= Date.now() + QUOTA_COOLDOWN_MS - 5000);
    assert.equal(QUOTA_COOLDOWN_MS, 15 * 60 * 1000);
    assert.equal(MAX_SERVER_QUERIES_PER_HOUR, 250);

    // Calling another uncached REST helper must be blocked by the server breaker (0 extra fetch calls)
    const second = await fetchSitemapEntriesViaRest();
    assert.deepEqual(second, []);
    assert.equal(networkCalls, 1, 'Subsequent REST calls must be blocked during 15-min cooldown');
  } finally {
    globalThis.fetch = prevFetch;
    clearFirestoreRestCaches();
  }
});
