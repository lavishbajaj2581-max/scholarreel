import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildKnowledgeBiteShareText,
  buildNextBatchFromPool,
  computeKnowledgeBiteCanvasLayout,
  filterKnowledgeBites,
  KNOWLEDGE_BITE_BATCH_SIZE,
  normalizeKnowledgeBiteDoc,
  pickAccentThemeForField,
  pickSurpriseBiteIndex,
  prioritizeUnseenAndShuffle,
  shouldPreloadNextBatch,
  shuffleDeck,
  wrapCanvasLines,
} from './knowledgeBites.ts';

test('normalizeKnowledgeBiteDoc enforces 1:1 reelId and sane defaults', () => {
  const bite = normalizeKnowledgeBiteDoc(
    'doi_abc_123',
    {
      headline: 'Dogs tolerate starch far better than wolves',
      body: 'Researchers tracked AMY2B gene copies across breeds.',
      biteType: 'invalid-type',
      accentTheme: 'not-a-theme',
      field: 'Computer Science',
      year: '2025',
    },
    1700000000000
  );
  assert.equal(bite.reelId, 'doi_abc_123');
  assert.equal(bite.reelSlug, 'doi_abc_123');
  assert.equal(bite.biteType, 'mind-blown-fact');
  assert.equal(bite.accentTheme, 'cyber-cyan');
  assert.equal(bite.year, 2025);
  assert.equal(bite.badgeLabel, 'Mind-Blown Fact');
});

test('pickAccentThemeForField maps fields to cohesive palettes', () => {
  assert.equal(pickAccentThemeForField('Energy', 'mind-blown-fact'), 'solar-amber');
  assert.equal(pickAccentThemeForField('Medicine', 'mind-blown-fact'), 'crimson-spark');
  assert.equal(pickAccentThemeForField('Neuroscience', 'mind-blown-fact'), 'emerald-pulse');
  assert.equal(pickAccentThemeForField('Physics and Astronomy', 'mind-blown-fact'), 'cyber-cyan');
});

test('filterKnowledgeBites filters by biteType, field, and search query', () => {
  const bites = [
    normalizeKnowledgeBiteDoc(
      'r1',
      {
        reelId: 'r1',
        reelSlug: 'r1-slug',
        biteType: 'mind-blown-fact',
        badgeLabel: 'Wild Fact',
        headline: 'Perovskite cells beat silicon efficiency',
        body: 'Stacked layers absorb more spectrum.',
        statHighlight: '33.7%',
        field: 'Energy',
      },
      10
    ),
    normalizeKnowledgeBiteDoc(
      'r2',
      {
        reelId: 'r2',
        reelSlug: 'r2-slug',
        biteType: 'wild-question',
        badgeLabel: 'Ask Yourself',
        headline: 'Can sleep wipe traumatic memories?',
        body: 'REM phases reshape emotional traces.',
        field: 'Neuroscience',
      },
      20
    ),
  ];

  assert.equal(filterKnowledgeBites(bites, { biteType: 'wild-question' }).length, 1);
  assert.equal(filterKnowledgeBites(bites, { field: 'Energy' }).length, 1);
  assert.equal(filterKnowledgeBites(bites, { search: '33.7%' }).length, 1);
  assert.equal(filterKnowledgeBites(bites, { search: 'nonexistent' }).length, 0);
});

test('buildKnowledgeBiteShareText generates canonical reel URL and formatted text', () => {
  const bite = normalizeKnowledgeBiteDoc(
    'r1',
    {
      reelId: 'r1',
      reelSlug: 'perovskite-explained',
      badgeLabel: 'Plot Twist',
      headline: 'Solar glass got 4x thinner',
      body: 'New halide coating slashes material usage.',
      statHighlight: '4x thinner',
    },
    10
  );
  const payload = buildKnowledgeBiteShareText(bite, 'https://scholarreel.example/');
  assert.equal(payload.url, 'https://scholarreel.example/reel/perovskite-explained');
  assert.equal(payload.title, 'Solar glass got 4x thinner');
  assert.match(payload.text, /4x thinner/);
});

test('shuffleDeck performs non-mutating Fisher-Yates shuffle preserving all items', () => {
  const original = [1, 2, 3, 4, 5];
  const shuffled = shuffleDeck(original, () => 0.1);
  assert.deepEqual(original, [1, 2, 3, 4, 5]);
  assert.notEqual(shuffled, original);
  assert.deepEqual([...shuffled].sort((a, b) => a - b), original);
});

test('pickSurpriseBiteIndex prefers unseen bites and never lands on currentIndex when length > 1', () => {
  const deck = ['b0', 'b1', 'b2', 'b3'].map((id, i) =>
    normalizeKnowledgeBiteDoc(id, { reelId: id, headline: `Bite ${i}`, body: 'Test' }, i)
  );
  assert.equal(pickSurpriseBiteIndex([], 0, new Set()), -1);
  assert.equal(pickSurpriseBiteIndex([deck[0]], 0, new Set(['b0'])), 0);

  // Only b2 is unseen -> must pick index 2 regardless of rng
  const seen = new Set(['b0', 'b1', 'b3']);
  assert.equal(pickSurpriseBiteIndex(deck, 0, seen, () => 0), 2);
  assert.equal(pickSurpriseBiteIndex(deck, 0, seen, () => 0.99), 2);

  // When all seen, must still pick an index != currentIndex
  const allSeen = new Set(['b0', 'b1', 'b2', 'b3']);
  for (let current = 0; current < deck.length; current++) {
    const picked = pickSurpriseBiteIndex(deck, current, allSeen, () => 0);
    assert.notEqual(picked, current);
    assert.ok(picked >= 0 && picked < deck.length);
  }
});

test('prioritizeUnseenAndShuffle places all unseen items before seen items', () => {
  const items = ['a', 'b', 'c', 'd', 'e'].map((id, i) =>
    normalizeKnowledgeBiteDoc(id, { reelId: id, headline: `H${i}`, body: 'B' }, i)
  );
  const seen = new Set(['a', 'c']);
  const ordered = prioritizeUnseenAndShuffle(items, seen, () => 0.5);
  assert.equal(ordered.length, 5);
  const firstThree = new Set(ordered.slice(0, 3).map((x) => x.reelId));
  const lastTwo = new Set(ordered.slice(3).map((x) => x.reelId));
  assert.deepEqual(firstThree, new Set(['b', 'd', 'e']));
  assert.deepEqual(lastTwo, new Set(['a', 'c']));
});

test('shouldPreloadNextBatch triggers at bite 8 of 10 or batch completion', () => {
  assert.equal(shouldPreloadNextBatch(7, 10, 8), false);
  assert.equal(shouldPreloadNextBatch(8, 10, 8), true);
  assert.equal(shouldPreloadNextBatch(10, 10, 8), true);
  assert.equal(shouldPreloadNextBatch(4, 5, 8), false);
  assert.equal(shouldPreloadNextBatch(5, 5, 8), true);
  assert.equal(shouldPreloadNextBatch(0, 0, 8), false);
});

test('buildNextBatchFromPool takes 10 unseen bites and wraps around cleanly when exhausted', () => {
  const pool = Array.from({ length: 15 }, (_, i) =>
    normalizeKnowledgeBiteDoc(`b${i}`, { reelId: `b${i}`, headline: `B${i}`, body: 'Body' }, i)
  );
  const firstBatch = pool.slice(0, KNOWLEDGE_BITE_BATCH_SIZE);
  const firstIds = new Set(firstBatch.map((b) => b.reelId));
  const remaining = pool.slice(KNOWLEDGE_BITE_BATCH_SIZE);

  // Only 5 left in remaining -> wraps around to fill a full 10-bite batch
  const next = buildNextBatchFromPool(remaining, pool, firstIds, KNOWLEDGE_BITE_BATCH_SIZE, () => 0.25);
  assert.equal(next.batch.length, 10);
  assert.equal(next.wrappedAround, true);
  assert.equal(new Set(next.batch.map((b) => b.reelId)).size, 10);

  // Empty remaining wraps cleanly and still returns a full 10-bite batch
  const wrapped = buildNextBatchFromPool([], pool, firstIds, KNOWLEDGE_BITE_BATCH_SIZE, () => 0.7);
  assert.equal(wrapped.batch.length, 10);
  assert.equal(wrapped.wrappedAround, true);
});

import {
  buildBiteSeoDescription,
  buildBiteSeoTitle,
  buildBiteSlug,
  deriveBiteKeywords,
  formatBiteTypeAnnouncement,
  resolveBiteBySlug,
} from './knowledgeBites.ts';

test('Knowledge Bite SEO helpers generate clean slugs, titles, descriptions, keywords, and resolve permalinks', () => {
  assert.equal(buildBiteSlug('Quantum_Cooling 2026!'), 'quantum-cooling-2026');
  const longHeadline = 'Scientists discovered a surprisingly simple way to double solar panel efficiency using layered perovskite crystals';
  const seoTitle = buildBiteSeoTitle(longHeadline, 60);
  assert.ok(seoTitle.length <= 60);

  const seoDesc = buildBiteSeoDescription(
    'Stacked perovskite layers capture far more of the solar spectrum than standard silicon alone.',
    'Energy'
  );
  assert.ok(seoDesc.length <= 155);
  assert.ok(seoDesc.includes('Energy'));

  const keywords = deriveBiteKeywords({
    field: 'Energy',
    domain: 'Physical Sciences',
    paperTitle: 'Tandem Perovskite Silicon Solar Cells Exceed Thirty Percent',
    biteType: 'mind-blown-fact',
  });
  assert.ok(keywords.length >= 4 && keywords.length <= 6);

  const bites = [
    normalizeKnowledgeBiteDoc(
      'doi-10-1234',
      {
        reelId: 'doi-10-1234',
        reelSlug: 'tandem-solar-explained',
        biteSlug: 'tandem-solar-explained',
        badgeLabel: 'Plot Twist',
        biteType: 'counter-intuitive',
        headline: 'Thin glass outperformed thick silicon',
        body: 'Two thin layers beat one thick layer.',
      },
      100
    ),
  ];

  assert.equal(resolveBiteBySlug(bites, 'tandem-solar-explained')?.reelId, 'doi-10-1234');
  assert.equal(resolveBiteBySlug(bites, 'doi-10-1234')?.reelId, 'doi-10-1234');
  assert.equal(resolveBiteBySlug(bites, 'missing-slug'), null);
  assert.equal(formatBiteTypeAnnouncement(bites[0]), 'PLOT TWIST');
});

test('wrapCanvasLines and computeKnowledgeBiteCanvasLayout never drop words and step down fonts for long bites', () => {
  const approxMeasure = (font: string, text: string) => {
    const match = font.match(/(\d+)px/);
    const px = match ? Number(match[1]) : 24;
    return text.length * px * 0.56;
  };

  // Oversized single word breaks safely within maxWidth
  const broken = wrapCanvasLines('SupercalifragilisticexpialidociousToken', 180, (t) =>
    approxMeasure('24px', t)
  );
  assert.ok(broken.length > 1);
  assert.equal(broken.join(''), 'SupercalifragilisticexpialidociousToken');

  const shortLayout = computeKnowledgeBiteCanvasLayout(
    {
      headline: 'Light bends backward inside this crystal',
      statHighlight: '3.4× faster',
      body: 'Physicists engineered layered metamaterials that steer visible light in reverse.',
      paperTitle: 'Negative Refraction in Optical Crystals',
    },
    896,
    860,
    approxMeasure
  );
  assert.equal(shortLayout.headlineFontSize, 60);
  assert.ok(shortLayout.totalHeight <= 860);

  const longBody =
    'In a sweeping multi-year experiment spanning fourteen laboratories worldwide, researchers carefully measured how subtle temperature shifts affect cellular repair rates across diverse mammalian tissues. Surprisingly, mild periodic cooling triggered faster DNA checkpoint recovery than constant warmth, challenging decades of textbook assumptions and revealing an entirely new metabolic signaling pathway with direct implications for long-duration storage and regenerative medicine.';
  const longLayout = computeKnowledgeBiteCanvasLayout(
    {
      headline: 'Unexpectedly, brief cooling accelerated cellular DNA repair across fourteen independent laboratories',
      statHighlight: '42% faster recovery under cyclic 33°C pulses',
      body: longBody,
      paperTitle: 'Multi-Center Analysis of Mild Hypothermic Signaling and Genomic Stability in Mammalian Cell Lines',
    },
    896,
    860,
    approxMeasure
  );
  assert.ok(longLayout.bodyFontSize < shortLayout.bodyFontSize, 'Expected font size to step down for long bite');
  assert.ok(longLayout.totalHeight <= 860, `Expected totalHeight ${longLayout.totalHeight} <= 860`);
  // Every single word from body must appear intact
  assert.equal(longLayout.bodyLines.join(' '), longBody);
});

import { isSwipeMovement, resolveSwipeGesture } from './knowledgeBites.ts';

test('resolveSwipeGesture handles distance, fast flicks, dominant axis, and tap safety across all 4 directions', () => {
  // Distance thresholds (55px)
  assert.equal(resolveSwipeGesture(-55, 0, 500), 'next');
  assert.equal(resolveSwipeGesture(55, 0, 500), 'prev');
  assert.equal(resolveSwipeGesture(0, -55, 500), 'next');
  assert.equal(resolveSwipeGesture(0, 55, 500), 'prev');

  // Below distance & slow velocity -> no swipe
  assert.equal(resolveSwipeGesture(-54, 0, 500), null);
  assert.equal(resolveSwipeGesture(54, 0, 500), null);
  assert.equal(resolveSwipeGesture(0, -54, 500), null);
  assert.equal(resolveSwipeGesture(0, 54, 500), null);

  // Fast flicks (|v| >= 0.35 px/ms with movement > 12px)
  assert.equal(resolveSwipeGesture(-20, 0, 50), 'next');
  assert.equal(resolveSwipeGesture(20, 0, 50), 'prev');
  assert.equal(resolveSwipeGesture(0, -20, 50), 'next');
  assert.equal(resolveSwipeGesture(0, 20, 50), 'prev');

  // Tiny jitter / tap (<= 12px) even with tiny elapsedMs must NOT swipe
  assert.equal(resolveSwipeGesture(-10, 0, 10), null);
  assert.equal(resolveSwipeGesture(0, 12, 5), null);
  assert.equal(isSwipeMovement(12, 0), false);
  assert.equal(isSwipeMovement(13, 0), true);
  assert.equal(isSwipeMovement(9, 9), true);

  // Dominant axis resolution
  assert.equal(resolveSwipeGesture(-60, 40, 300), 'next');
  assert.equal(resolveSwipeGesture(20, -60, 300), 'next');
  assert.equal(resolveSwipeGesture(-20, 60, 300), 'prev');
});

import {
  buildKnowledgeBiteShareData,
  getCanonicalBiteSlug,
} from './knowledgeBites.ts';
import {
  buildShareDestinationUrls,
  triggerKnowledgeBiteNativeShareSync,
} from './share.ts';

test('buildKnowledgeBiteShareData builds /knowledge-box/:biteSlug URL, caption with link, and PNG filename', () => {
  const bite = normalizeKnowledgeBiteDoc(
    'r42',
    {
      reelId: 'r42',
      reelSlug: 'quantum-dots-explained',
      biteSlug: 'quantum-dots-spark',
      headline: 'Quantum dots emit pure light',
      body: 'Size controls wavelength directly.',
    },
    100
  );
  assert.equal(getCanonicalBiteSlug(bite), 'quantum-dots-spark');
  const data = buildKnowledgeBiteShareData(bite, 'https://scholarreel.org/');
  assert.equal(data.biteSlug, 'quantum-dots-spark');
  assert.equal(data.biteUrl, 'https://scholarreel.org/knowledge-box/quantum-dots-spark');
  assert.ok(data.shareText.includes('"Quantum dots emit pure light"'));
  assert.ok(data.shareText.includes(data.biteUrl));
  assert.equal(data.filename, 'quantum-dots-spark-knowledge-bite.png');

  // Social links must NOT duplicate the URL when shareText already contains it
  const dest = buildShareDestinationUrls({
    url: data.biteUrl,
    title: bite.headline,
    text: data.shareText,
    kind: 'bite',
  });
  const waDecoded = decodeURIComponent(dest.whatsapp);
  const urlMatches = waDecoded.split(data.biteUrl).length - 1;
  assert.equal(urlMatches, 1, 'WhatsApp caption should contain the bite URL exactly once');
  assert.ok(!dest.x.includes('&url='), 'X intent should not duplicate url when text already contains it');
});

test('triggerKnowledgeBiteNativeShareSync passes files without separate url and never falls back to link-only share', () => {
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const shareCalls: Array<Record<string, unknown>> = [];
  let fallbackCount = 0;
  const mockFile = new File([new Uint8Array(1500)], 'test-knowledge-bite.png', { type: 'image/png' });

  const payload = {
    url: 'https://scholarreel.org/knowledge-box/test-bite',
    title: 'Test headline',
    text: '"Test headline"\n\nhttps://scholarreel.org/knowledge-box/test-bite',
    kind: 'bite' as const,
    biteSlug: 'test-bite',
    downloadFilename: 'test-bite-knowledge-bite.png',
    imageFile: mockFile,
  };

  try {
    // Case 1: supports image + caption -> calls navigator.share with files, title, text (NO separate url key)
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        canShare: (d: Record<string, unknown>) => Array.isArray(d.files) && !('url' in d),
        share: (d: Record<string, unknown>) => {
          shareCalls.push(d);
          return Promise.resolve();
        },
      },
    });
    const res1 = triggerKnowledgeBiteNativeShareSync(payload, () => {
      fallbackCount++;
    });
    assert.equal(res1, 'shared-image-and-link');
    assert.equal(shareCalls.length, 1);
    assert.ok(Array.isArray(shareCalls[0].files));
    assert.equal('url' in shareCalls[0], false, 'Separate url property must be omitted when files are present');
    assert.equal(fallbackCount, 0);

    // Case 2: only image-only or unsupported -> MUST open modal fallback, NEVER call link-only navigator.share
    shareCalls.length = 0;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        canShare: (d: Record<string, unknown>) => Array.isArray(d.files) && !('text' in d),
        share: (d: Record<string, unknown>) => {
          shareCalls.push(d);
          return Promise.resolve();
        },
      },
    });
    const res2 = triggerKnowledgeBiteNativeShareSync(payload, () => {
      fallbackCount++;
    });
    assert.equal(res2, 'fallback-modal');
    assert.equal(shareCalls.length, 0, 'Must NOT silently fall back to link-only navigator.share');
    assert.equal(fallbackCount, 1);
  } finally {
    if (origDescriptor) {
      Object.defineProperty(globalThis, 'navigator', origDescriptor);
    } else {
      delete (globalThis as { navigator?: unknown }).navigator;
    }
  }
});

import {
  dedupeBitesByReelId,
  getUnseenCandidatesInDeck,
  shouldTriggerBatchPreload,
  takeUnseenBatch,
} from './knowledgeBites.ts';

test('dedupeBitesByReelId and takeUnseenBatch return strictly unseen unique bites up to batchSize', () => {
  const raw = ['a', 'b', 'c', 'b', 'd', 'e', 'f'].map((id, i) =>
    normalizeKnowledgeBiteDoc(id, { reelId: id, headline: `H${i}`, body: 'B' }, i)
  );
  const unique = dedupeBitesByReelId(raw);
  assert.deepEqual(unique.map((x) => x.reelId), ['a', 'b', 'c', 'd', 'e', 'f']);

  const { batch, remainingPool } = takeUnseenBatch(unique, new Set(['a', 'd']), 3);
  assert.deepEqual(batch.map((x) => x.reelId), ['b', 'c', 'e']);
  // Remaining preserves unseen 'f' (and skips picked IDs)
  assert.ok(!remainingPool.some((x) => ['b', 'c', 'e'].includes(x.reelId)));
  assert.ok(remainingPool.some((x) => x.reelId === 'f'));
});

test('getUnseenCandidatesInDeck and shouldTriggerBatchPreload enforce zero repeats and trigger at <=3 unseen or index >= length-3', () => {
  const deck = Array.from({ length: 10 }, (_, i) =>
    normalizeKnowledgeBiteDoc(`b${i}`, { reelId: `b${i}`, headline: `Bite ${i}`, body: 'Body' }, i)
  );

  // Only b0..b5 seen (6 seen, current is b6) -> remaining unseen = b7, b8, b9 (3 left) -> triggers preload!
  const seenSix = new Set(['b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6']);
  const unseenAfter7 = getUnseenCandidatesInDeck(deck, 'b6', seenSix);
  assert.deepEqual(unseenAfter7.map((c) => c.bite.reelId), ['b7', 'b8', 'b9']);
  assert.equal(
    shouldTriggerBatchPreload({
      activeDeck: deck,
      currentIndex: 0,
      currentReelId: 'b6',
      blockedIds: seenSix,
    }),
    true
  );

  // Only 2 seen (b0, b1), index 1 -> 8 unseen remaining -> does NOT trigger preload yet
  const seenTwo = new Set(['b0', 'b1']);
  assert.equal(
    shouldTriggerBatchPreload({
      activeDeck: deck,
      currentIndex: 1,
      currentReelId: 'b1',
      blockedIds: seenTwo,
    }),
    false
  );

  // Even with many unseen bites left, currentIndex >= activeDeck.length - 3 (7) triggers preload
  assert.equal(
    shouldTriggerBatchPreload({
      activeDeck: deck,
      currentIndex: 7,
      currentReelId: 'b7',
      blockedIds: new Set(['b7']),
    }),
    true
  );

  // All 10 bites seen -> zero candidates left (Surprise Me must promote next batch!)
  const allSeen = new Set(deck.map((d) => d.reelId));
  assert.equal(getUnseenCandidatesInDeck(deck, 'b9', allSeen).length, 0);
});

import {
  countUnseenBites,
  getBiteKey,
  isBiteSeen,
} from './knowledgeBites.ts';

test('getBiteKey, isBiteSeen, and countUnseenBites match across reelId, id, biteSlug, and reelSlug', () => {
  assert.equal(getBiteKey({ reelId: '  r1  ', id: 'id1', biteSlug: 'slug-1' }), 'r1');
  assert.equal(getBiteKey({ id: 'id2', biteSlug: 'slug-2' }), 'id2');
  assert.equal(getBiteKey({ biteSlug: 'slug-3' }), 'slug-3');
  assert.equal(getBiteKey(null), '');

  const bite = {
    reelId: '10_5281_zenodo_1',
    reelSlug: 'quantum-battery-explained',
    biteSlug: 'quantum-battery-spark',
  };

  assert.equal(isBiteSeen(bite, new Set(['10_5281_zenodo_1'])), true);
  assert.equal(isBiteSeen(bite, new Set(['quantum-battery-explained'])), true);
  assert.equal(isBiteSeen(bite, new Set(['quantum-battery-spark'])), true);
  assert.equal(isBiteSeen({ id: 'legacy-doc-99', reelSlug: 's99' }, new Set(['legacy-doc-99'])), true);
  assert.equal(isBiteSeen(bite, new Set(['unrelated-id'])), false);

  const catalog = [
    bite,
    { reelId: 'b2', biteSlug: 'b2-slug', reelSlug: 'b2-reel' },
    { reelId: 'b3', biteSlug: 'b3-slug', reelSlug: 'b3-reel' },
  ];
  assert.equal(countUnseenBites(catalog, new Set(['quantum-battery-spark'])), 2);
  assert.equal(countUnseenBites(catalog, new Set(['10_5281_zenodo_1', 'b2-reel', 'b3-slug'])), 0);

  // getUnseenCandidatesInDeck must also respect legacy slug entries in seenSet
  const remaining = getUnseenCandidatesInDeck(
    catalog.map((c) => ({ ...c, headline: 'H', body: 'B' })),
    'b2',
    new Set(['quantum-battery-spark'])
  );
  assert.deepEqual(remaining.map((r) => r.bite.reelId), ['b3']);
});

