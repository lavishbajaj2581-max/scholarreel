import test from 'node:test';
import assert from 'node:assert/strict';
import type { DocumentData, DocumentReference, Query } from 'firebase/firestore';
import {
  CircuitBreakerError,
  DAILY_QUOTA_COOLDOWN_MS,
  DEFAULT_SAFE_TTL_MS,
  MAX_CALLS_PER_30S,
  MAX_CALLS_PER_SESSION,
  ROLLING_WINDOW_MS,
  getFirestoreTelemetry,
  resetFirestoreSafeForTests,
  safeGetCountFromServer,
  safeGetDoc,
  safeGetDocs,
} from './firestoreSafe';

function mockDocSnap(id: string, exists: boolean, data: Record<string, unknown> = {}) {
  return {
    id,
    exists: () => exists,
    data: () => data,
  };
}

function mockQuerySnap(ids: string[]) {
  const docs = ids.map((id) => mockDocSnap(id, true, { id }));
  return {
    docs,
    size: docs.length,
    empty: docs.length === 0,
  };
}

const dummyRef = {} as DocumentReference<DocumentData, DocumentData>;
const dummyQuery = {} as Query<DocumentData, DocumentData>;

test('safeGetDocs deduplicates 5 concurrent in-flight calls with the same cacheKey', async () => {
  resetFirestoreSafeForTests();
  let calls = 0;
  const executor = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return mockQuerySnap(['a', 'b', 'c']);
  };

  const results = await Promise.all(
    Array.from({ length: 5 }, () =>
      safeGetDocs(dummyQuery, { cacheKey: 'test:dedupe', executor })
    )
  );

  assert.equal(calls, 1);
  assert.equal(results.length, 5);
  assert.equal(results[0].size, 3);
  const telemetry = getFirestoreTelemetry();
  assert.equal(telemetry.sessionQueries, 1);
  assert.equal(telemetry.sessionDocs, 3);
  assert.equal(telemetry.dedupedHits, 4);
});

test('safeGetDoc serves cached snapshots within TTL and refetches after expiry', async () => {
  resetFirestoreSafeForTests();
  let nowMs = 1_000_000;
  let calls = 0;
  const executor = async () => {
    calls += 1;
    return mockDocSnap('stats', true, { total: 42 });
  };

  const first = await safeGetDoc(dummyRef, {
    cacheKey: 'test:doc:ttl',
    ttlMs: DEFAULT_SAFE_TTL_MS,
    executor,
    now: () => nowMs,
  });
  assert.equal(first.exists(), true);
  assert.equal(calls, 1);

  // Inside 15-min TTL -> cache hit, zero extra calls
  nowMs += DEFAULT_SAFE_TTL_MS - 1_000;
  const second = await safeGetDoc(dummyRef, {
    cacheKey: 'test:doc:ttl',
    ttlMs: DEFAULT_SAFE_TTL_MS,
    executor,
    now: () => nowMs,
  });
  assert.equal(second.exists(), true);
  assert.equal(calls, 1);
  assert.equal(getFirestoreTelemetry(nowMs).cacheHits, 1);

  // After TTL expires -> refetches
  nowMs += 2_000;
  await safeGetDoc(dummyRef, {
    cacheKey: 'test:doc:ttl',
    ttlMs: DEFAULT_SAFE_TTL_MS,
    executor,
    now: () => nowMs,
  });
  assert.equal(calls, 2);
});

test('safeGetCountFromServer counts 1 billed unit and caches numeric counts', async () => {
  resetFirestoreSafeForTests();
  let calls = 0;
  const executor = async () => {
    calls += 1;
    return 87;
  };

  const c1 = await safeGetCountFromServer(dummyQuery, {
    cacheKey: 'test:count:total',
    executor,
  });
  const c2 = await safeGetCountFromServer(dummyQuery, {
    cacheKey: 'test:count:total',
    executor,
  });

  assert.equal(c1, 87);
  assert.equal(c2, 87);
  assert.equal(calls, 1);
  const telemetry = getFirestoreTelemetry();
  assert.equal(telemetry.sessionQueries, 1);
  assert.equal(telemetry.sessionDocs, 1);
  assert.equal(telemetry.cacheHits, 1);
});

test('circuit breaker trips on 41st call inside rolling 30s window', async () => {
  resetFirestoreSafeForTests();
  const fixedNow = 2_000_000;

  for (let i = 0; i < MAX_CALLS_PER_30S; i += 1) {
    await safeGetDoc(dummyRef, {
      cacheKey: `test:window:${i}`,
      skipCache: true,
      executor: async () => mockDocSnap(`d-${i}`, true),
      now: () => fixedNow + i * 10,
    });
  }

  await assert.rejects(
    () =>
      safeGetDoc(dummyRef, {
        cacheKey: 'test:window:overflow',
        skipCache: true,
        executor: async () => mockDocSnap('overflow', true),
        now: () => fixedNow + 500,
      }),
    (err: unknown) => {
      assert.ok(err instanceof CircuitBreakerError);
      assert.equal(err.reason, 'rolling_window');
      return true;
    }
  );
  assert.equal(getFirestoreTelemetry(fixedNow + 500).breakerTripped, true);
});

test('circuit breaker trips on 151st call across separate 30s windows', async () => {
  resetFirestoreSafeForTests();
  let nowMs = 3_000_000;

  for (let i = 0; i < MAX_CALLS_PER_SESSION; i += 1) {
    if (i > 0 && i % MAX_CALLS_PER_30S === 0) {
      nowMs += ROLLING_WINDOW_MS + 1_000;
    }
    await safeGetDoc(dummyRef, {
      cacheKey: `test:session:${i}`,
      skipCache: true,
      executor: async () => mockDocSnap(`s-${i}`, true),
      now: () => nowMs + (i % MAX_CALLS_PER_30S),
    });
  }

  nowMs += ROLLING_WINDOW_MS + 1_000;
  await assert.rejects(
    () =>
      safeGetDoc(dummyRef, {
        cacheKey: 'test:session:overflow',
        skipCache: true,
        executor: async () => mockDocSnap('overflow', true),
        now: () => nowMs,
      }),
    (err: unknown) => {
      assert.ok(err instanceof CircuitBreakerError);
      assert.equal(err.reason, 'session_cap');
      return true;
    }
  );
});

test('resource-exhausted error triggers global quota cooldown', async () => {
  resetFirestoreSafeForTests();
  const nowMs = 4_000_000;
  const quotaErr = Object.assign(new Error('Quota exceeded.'), {
    code: 'resource-exhausted',
  });

  await assert.rejects(() =>
    safeGetDoc(dummyRef, {
      cacheKey: 'test:quota:first',
      skipCache: true,
      executor: async () => {
        throw quotaErr;
      },
      now: () => nowMs,
    })
  );

  await assert.rejects(
    () =>
      safeGetDoc(dummyRef, {
        cacheKey: 'test:quota:second',
        skipCache: true,
        executor: async () => mockDocSnap('ok', true),
        now: () => nowMs + 1_000,
      }),
    (err: unknown) => {
      assert.ok(err instanceof CircuitBreakerError);
      assert.equal(err.reason, 'quota_cooldown');
      return true;
    }
  );
});

test('daily free-tier quota error applies extended 5-minute cooldown', async () => {
  resetFirestoreSafeForTests();
  const nowMs = 5_000_000;
  const dailyErr = Object.assign(
    new Error(
      "Quota exceeded for quota metric 'Free daily read units per project (free tier database)' and limit 'Free daily read units per project (free tier database) per day'."
    ),
    { code: 'resource-exhausted' }
  );

  await assert.rejects(() =>
    safeGetDocs(dummyQuery, {
      cacheKey: 'test:daily:first',
      skipCache: true,
      executor: async () => {
        throw dailyErr;
      },
      now: () => nowMs,
    })
  );

  assert.equal(getFirestoreTelemetry(nowMs).quotaCooldownUntil, nowMs + DAILY_QUOTA_COOLDOWN_MS);
});
