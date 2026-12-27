import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDynamicFieldFilters,
  buildLibraryPartitions,
  buildRoutePath,
  buildTtsCacheKey,
  canGenerateTopicNow,
  computeMutedReadingDurationSec,
  extractExploreTopicsAndFields,
  filterAndRankFeed,
  formatApaCitation,
  formatDuration,
  formatRelativeTime,
  getAvatarInitial,
  getFeedItemPublishedMs,
  getSceneStartSecond,
  matchesSavedInterests,
  mergeFeedCatalog,
  parseAppRoute,
  parseFirestoreTimestampMs,
  resolveSubtitleState,
  resolveTimelineAtSecond,
  resolveUniquePaperSlug,
  sanitizeReelForFirestore,
  scoreInterestMatch,
  searchReelsAcrossFields,
  sortFeedItemsNewestFirst,
  splitInterests,
  splitNarrationPhrases,
  toDoiSlug,
  TOPIC_GEN_COOLDOWN_MS,
  validatePreferencesInput,
} from './reelLogic';
import { DEMO_FEED_ITEMS } from '../data/demoReels';
import {
  OPENALEX_26_FIELDS,
  OPENALEX_DOMAINS,
  OPENALEX_TAXONOMY,
} from '../data/openalexTaxonomy';
import { ALL_STANDARD_INTERESTS, RESEARCH_FIELDS, type FeedItem } from '../types/scholar';
import {
  buildCuriosityRadarData,
  buildCuriosityRadarSummary,
  getDomainTheme,
  tokenizeTextWithGlossary,
} from './domainThemes';

function makeMockItem(overrides: {
  id: string;
  domain?: string;
  isPreprint?: boolean;
  trendScore?: number;
  title?: string;
  topics?: string[];
}): FeedItem {
  const id = overrides.id;
  return {
    paper: {
      id,
      doi: `10.1000/${id}`,
      title: overrides.title ?? `Paper ${id}`,
      authors: ['Dr. Ada Lovelace'],
      year: 2026,
      publishedAt: '2026-03-01',
      venue: 'Nature',
      isPreprint: overrides.isPreprint ?? false,
      openAccessLicense: 'CC-BY-4.0',
      domain: overrides.domain ?? 'AI & ML',
      field: overrides.domain ?? 'AI & ML',
      topics: overrides.topics ?? ['reasoning'],
      citations: 42,
      trendScore: overrides.trendScore ?? 80,
      sourceUrl: 'https://doi.org/10.1000/test',
      pdfUrl: 'https://arxiv.org/pdf/2601.00001',
      status: 'published',
    },
    reel: {
      id,
      paperId: id,
      title: overrides.title ?? `Paper ${id}`,
      hookLine: 'Compact hook line',
      totalDurationSec: 180,
      chapters: [
        { id: 'c1', label: 'Problem', startSec: 0, endSec: 90 },
        { id: 'c2', label: 'Results', startSec: 90, endSec: 180 },
      ],
      scenes: [
        {
          id: 's1',
          chapterLabel: 'Problem',
          durationSec: 90,
          visualType: 'kinetic_hook',
          headline: 'Scene 1',
          subtext: 'Subtext 1',
          narration: 'Narration 1',
          visualData: { metricValue: '94%', metricLabel: 'Accuracy' },
          svgCode: '<svg viewBox="0 0 100 100"></svg>',
        },
        {
          id: 's2',
          chapterLabel: 'Results',
          durationSec: 90,
          visualType: 'kinetic_hook',
          headline: 'Scene 2',
          subtext: 'Subtext 2',
          narration: 'Narration 2',
          visualData: { metricValue: '2.4x', metricLabel: 'Speedup' },
          svgCode: '<svg viewBox="0 0 100 100"></svg>',
        },
      ],
      summaries: {
        eli5: 'Simple explanation',
        practitioner: 'Applied explanation',
        scholarly: 'Formal explanation',
      },
      glossary: [{ term: 'MoE', definition: 'Mixture of Experts', timestampSec: 12 }],
      bibtex: '@article{test2026}',
      factCheckScore: 98,
      flaggedCount: 0,
      viewCount: 100,
      publishedAt: '2026-03-01',
    },
  };
}

test('toDoiSlug normalizes DOI URLs and unsafe characters within 128 chars', () => {
  assert.equal(toDoiSlug('https://doi.org/10.1038/s41560-026-01942'), '10-1038-s41560-026-01942');
  assert.equal(toDoiSlug('10.48550/arXiv.2602.11408'), '10-48550-arXiv-2602-11408');
  assert.ok(toDoiSlug('a/'.repeat(100)).length <= 128);
});

test('formatDuration formats minutes and seconds', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(65), '1:05');
  assert.equal(formatDuration(215), '3:35');
});

test('resolveTimelineAtSecond maps timestamps to scenes and chapters accurately', () => {
  const item = makeMockItem({ id: 'timeline' });
  const t0 = resolveTimelineAtSecond(item.reel, 45);
  assert.equal(t0.sceneIndex, 0);
  assert.equal(t0.chapterIndex, 0);
  assert.equal(t0.sceneProgressPct, 50);

  const t1 = resolveTimelineAtSecond(item.reel, 135);
  assert.equal(t1.sceneIndex, 1);
  assert.equal(t1.chapterIndex, 1);
  assert.equal(t1.sceneProgressPct, 50);
  assert.equal(getSceneStartSecond(item.reel.scenes, 1), 90);
});

test('filterAndRankFeed filters by saved, domain, preprint status, and ranks by interests', () => {
  const ai = makeMockItem({ id: 'ai', domain: 'AI & ML', trendScore: 70, isPreprint: true });
  const bio = makeMockItem({ id: 'bio', domain: 'Biotech', trendScore: 95, isPreprint: false });
  const bat = makeMockItem({
    id: 'bat',
    domain: 'Clean Energy & Batteries',
    trendScore: 80,
    isPreprint: false,
    topics: ['solid-state electrolyte'],
  });

  const forYou = filterAndRankFeed([ai, bio, bat], {
    tab: 'for_you',
    domainFilter: 'All',
    searchQuery: '',
    preprintFilter: 'all',
    interests: ['AI & ML', 'solid-state'],
    savedIds: ['bio'],
  });
  assert.deepEqual(
    forYou.map((x) => x.paper.id),
    ['ai', 'bat', 'bio']
  );

  const savedOnly = filterAndRankFeed([ai, bio, bat], {
    tab: 'saved',
    domainFilter: 'All',
    searchQuery: '',
    preprintFilter: 'all',
    interests: [],
    savedIds: ['bio'],
  });
  assert.deepEqual(
    savedOnly.map((x) => x.paper.id),
    ['bio']
  );

  const peerReviewedOnly = filterAndRankFeed([ai, bio, bat], {
    tab: 'explore',
    domainFilter: 'All',
    searchQuery: '',
    preprintFilter: 'peer_reviewed',
    interests: [],
    savedIds: [],
  });
  assert.deepEqual(
    peerReviewedOnly.map((x) => x.paper.id),
    ['bio', 'bat']
  );
});

test('validatePreferencesInput enforces >=1 field and <=5 custom keywords', () => {
  const emptyFields = validatePreferencesInput({
    selectedFields: [],
    customKeywords: ['crispr'],
    defaultDepth: 'eli5',
  });
  assert.equal(emptyFields.ok, false);

  const tooManyKeywords = validatePreferencesInput({
    selectedFields: ['AI & ML'],
    customKeywords: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6'],
    defaultDepth: 'practitioner',
  });
  assert.equal(tooManyKeywords.ok, false);

  const valid = validatePreferencesInput({
    selectedFields: ['Physics', 'Physics'],
    customKeywords: ['neutral atom', 'qec'],
    defaultDepth: 'scholarly',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.deepEqual(valid.interests, ['Physics', 'neutral atom', 'qec']);
    assert.deepEqual(splitInterests(valid.interests, ALL_STANDARD_INTERESTS), {
      fields: ['Physics'],
      keywords: ['neutral atom', 'qec'],
    });
  }
});

test('getDomainTheme returns distinct vibrant domain palettes without yellow or black', () => {
  const ai = getDomainTheme('AI & ML');
  const energy = getDomainTheme('Clean Energy & Batteries');
  const biotech = getDomainTheme('Biotech');
  assert.equal(ai.primary, '#4F46E5');
  assert.equal(energy.primary, '#10B981');
  assert.equal(biotech.primary, '#FF5E5B');
});

test('tokenizeTextWithGlossary highlights matching glossary terms, acronyms, and aliases', () => {
  const segments = tokenizeTextWithGlossary(
    'Dynamic LLZO grains resist dendritic shorts using MoE probes.',
    [
      { term: 'LLZO Garnet', definition: 'Ceramic electrolyte', timestampSec: 10 },
      { term: 'Mixture-of-Experts (MoE)', definition: 'Sparse routing', timestampSec: 20 },
    ]
  );
  const hits = segments.filter((s) => s.glossaryTerm);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].text, 'LLZO');
  assert.equal(hits[0].glossaryTerm?.definition, 'Ceramic electrolyte');
  assert.equal(hits[1].text, 'MoE');
  assert.equal(hits[1].glossaryTerm?.definition, 'Sparse routing');
});

test('buildCuriosityRadarData aggregates watched, liked, and saved counts per domain axis', () => {
  const items = [
    makeMockItem({ id: 'ai-1', domain: 'AI & ML' }),
    makeMockItem({ id: 'bat-1', domain: 'Clean Energy & Batteries' }),
    makeMockItem({ id: 'phy-1', domain: 'Physics' }),
  ];
  const radar = buildCuriosityRadarData(items, ['ai-1', 'bat-1'], ['ai-1'], ['phy-1']);
  const aiAxis = radar.find((r) => r.axis === 'AI & ML');
  const energyAxis = radar.find((r) => r.axis === 'Energy');
  const phyAxis = radar.find((r) => r.axis === 'Physics');
  assert.equal(aiAxis?.count, 1);
  assert.equal(energyAxis?.count, 1);
  assert.equal(phyAxis?.count, 1);
  assert.ok((aiAxis?.score ?? 0) > (energyAxis?.score ?? 0));
  assert.ok((energyAxis?.score ?? 0) > (phyAxis?.score ?? 0));
});

test('parseAppRoute resolves /, /feed, /explore, /library, and /reel/:paperId routes', () => {
  assert.deepEqual(parseAppRoute('/'), { view: 'home' });
  assert.deepEqual(parseAppRoute('/feed'), { view: 'feed' });
  assert.deepEqual(parseAppRoute('/explore'), { view: 'explore' });
  assert.deepEqual(parseAppRoute('/library'), { view: 'library' });
  assert.deepEqual(parseAppRoute('/reel/10-1038-s41560-026-01942'), {
    view: 'reel',
    paperId: '10-1038-s41560-026-01942',
  });
});

test('resolveSubtitleState splits narration into phrases and advances active index by progress', () => {
  const text = 'First sentence explains the gap. Second sentence reveals the result!';
  const phrases = splitNarrationPhrases(text);
  assert.equal(phrases.length, 2);
  assert.equal(resolveSubtitleState(text, 10).activeIndex, 0);
  assert.equal(resolveSubtitleState(text, 75).activeIndex, 1);
});

test('formatApaCitation and buildTtsCacheKey produce deterministic strings', () => {
  const mock = makeMockItem({ id: '10-1000-test', title: 'Quantum Memory' });
  const apa = formatApaCitation(mock.paper);
  assert.ok(apa.includes('Dr. Ada Lovelace (2026). Quantum Memory. Nature.'));
  assert.equal(buildTtsCacheKey('reel-1', 's2'), 'reel-1::s2');
});

test('personalized 60/25/15 scoring boosts unwatched serendipity and enforces 1-per-hour topic limit', () => {
  const watchedAi = makeMockItem({ id: 'ai-watched', domain: 'AI & ML', trendScore: 80 });
  const freshAi = makeMockItem({ id: 'ai-fresh', domain: 'AI & ML', trendScore: 80 });
  const ranked = filterAndRankFeed([watchedAi, freshAi], {
    tab: 'for_you',
    domainFilter: 'All',
    searchQuery: '',
    preprintFilter: 'all',
    interests: ['AI & ML'],
    savedIds: [],
    watchedIds: ['ai-watched'],
  });
  assert.equal(ranked[0].paper.id, 'ai-fresh');
  assert.ok(
    scoreInterestMatch(freshAi, ['AI & ML'], ['ai-watched']) >
      scoreInterestMatch(watchedAi, ['AI & ML'], ['ai-watched'])
  );

  assert.deepEqual(parseAppRoute('/admin'), { view: 'admin' });
  assert.equal(buildRoutePath({ view: 'admin' }), '/admin');

  const now = 1_700_000_000_000;
  assert.equal(canGenerateTopicNow(null, now).allowed, true);
  assert.deepEqual(canGenerateTopicNow(now - 5 * 60_000, now), {
    allowed: false,
    remainingMinutes: 55,
  });
  assert.equal(canGenerateTopicNow(now - TOPIC_GEN_COOLDOWN_MS, now).allowed, true);
});

test('OpenAlex taxonomy includes all 4 top-level domains and all 26 academic fields', () => {
  assert.equal(OPENALEX_DOMAINS.length, 4);
  assert.equal(OPENALEX_TAXONOMY.length, 4);
  assert.equal(OPENALEX_26_FIELDS.length, 26);
  assert.equal(RESEARCH_FIELDS.length, 26);
  assert.ok(OPENALEX_26_FIELDS.includes('Neuroscience'));
  assert.ok(OPENALEX_26_FIELDS.includes('Energy'));
  assert.ok(OPENALEX_26_FIELDS.includes('Economics, Econometrics and Finance'));
  assert.ok(OPENALEX_26_FIELDS.includes('Computer Science'));
  assert.ok(OPENALEX_26_FIELDS.includes('Arts and Humanities'));
});

test('buildDynamicFieldFilters merges all 26 OpenAlex fields and live reel fields/topics', () => {
  const neuro = makeMockItem({
    id: 'neuro-1',
    domain: 'Life Sciences',
    topics: ['Synaptic Plasticity'],
  });
  neuro.paper.field = 'Neuroscience';
  neuro.reel.domain = 'Life Sciences';
  neuro.reel.field = 'Neuroscience';
  neuro.reel.topics = ['Synaptic Plasticity', 'Connectomics'];

  const arts = makeMockItem({
    id: 'arts-1',
    domain: 'Social Sciences',
    topics: ['Computational Epigraphy'],
  });
  arts.paper.field = 'Arts and Humanities';
  arts.reel.domain = 'Social Sciences';
  arts.reel.field = 'Arts and Humanities';
  arts.reel.topics = ['Computational Epigraphy'];

  const med = makeMockItem({
    id: 'med-1',
    domain: 'Health Sciences',
    topics: ['mRNA Therapeutics'],
  });
  med.paper.field = 'Medicine';
  med.reel.domain = 'Health Sciences';
  med.reel.field = 'Medicine';
  med.reel.topics = ['mRNA Therapeutics'];

  const { domainCounts, chips } = buildDynamicFieldFilters([neuro, arts, med]);
  assert.equal(domainCounts['Life Sciences'], 1);
  assert.equal(domainCounts['Social Sciences'], 1);
  assert.equal(domainCounts['Health Sciences'], 1);
  assert.equal(domainCounts['Physical Sciences'], 0);

  const chipLabels = chips.map((c) => c.label);
  for (const field of OPENALEX_26_FIELDS) {
    assert.ok(chipLabels.includes(field), `Missing OpenAlex field ${field}`);
  }
  assert.ok(chipLabels.includes('Connectomics'));
  assert.ok(chipLabels.includes('Computational Epigraphy'));

  const byBroadHealth = filterAndRankFeed([neuro, arts, med], {
    tab: 'explore',
    domainFilter: 'Health Sciences',
    searchQuery: '',
    preprintFilter: 'all',
    interests: [],
    savedIds: [],
  });
  assert.deepEqual(
    byBroadHealth.map((x) => x.paper.id),
    ['med-1']
  );

  const byCustomTopic = filterAndRankFeed([neuro, arts, med], {
    tab: 'explore',
    domainFilter: 'Connectomics',
    searchQuery: '',
    preprintFilter: 'all',
    interests: [],
    savedIds: [],
  });
  assert.deepEqual(
    byCustomTopic.map((x) => x.paper.id),
    ['neuro-1']
  );

  const sanitized = sanitizeReelForFirestore(neuro.reel, neuro.paper);
  assert.equal(sanitized.status, 'published');
  assert.equal(sanitized.domain, 'Life Sciences');
  assert.equal(sanitized.field, 'Neuroscience');
  assert.deepEqual(sanitized.topics, ['Synaptic Plasticity', 'Connectomics']);
});

test('toDoiSlug never collides on a fixed fallback ID when DOI is empty', () => {
  const slugA = toDoiSlug('', 'Paper Alpha Title');
  const slugB = toDoiSlug('', 'Paper Beta Title');
  assert.notEqual(slugA, 'paper-item');
  assert.notEqual(slugA, 'reel-1');
  assert.notEqual(slugA, slugB);
  assert.equal(
    resolveUniquePaperSlug({ doi: '', id: '', title: 'Paper Alpha Title' }),
    slugA
  );
});

test('parseFirestoreTimestampMs and sortFeedItemsNewestFirst handle Timestamps, ISO strings, createdAt fallback, and missing dates', () => {
  const tsMs = Date.UTC(2026, 11, 18, 12, 0, 0);
  const tsSeconds = Math.floor(Date.UTC(2026, 11, 10, 8, 0, 0) / 1000);

  assert.equal(parseFirestoreTimestampMs({ toMillis: () => tsMs }), tsMs);
  assert.equal(parseFirestoreTimestampMs({ seconds: tsSeconds, nanoseconds: 0 }), tsSeconds * 1000);
  assert.equal(parseFirestoreTimestampMs('2026-12-01T00:00:00.000Z'), Date.UTC(2026, 11, 1));
  assert.equal(parseFirestoreTimestampMs(undefined), 0);

  const newestTsItem = makeMockItem({ id: 'new-ts' });
  newestTsItem.reel.publishedAtMs = tsMs;

  const isoItem = makeMockItem({ id: 'mid-iso' });
  isoItem.reel.publishedAt = '2026-12-15T10:00:00Z';

  const missingPubWithCreatedAt = makeMockItem({ id: 'legacy-created' });
  missingPubWithCreatedAt.reel.publishedAt = '';
  missingPubWithCreatedAt.paper.publishedAt = '';
  missingPubWithCreatedAt.reel.createdAt = { seconds: tsSeconds, nanoseconds: 0 };

  const missingAllDates = makeMockItem({ id: 'legacy-nodate' });
  missingAllDates.reel.publishedAt = '';
  missingAllDates.paper.publishedAt = '';

  const sorted = sortFeedItemsNewestFirst([
    missingAllDates,
    missingPubWithCreatedAt,
    isoItem,
    newestTsItem,
  ]);
  assert.deepEqual(
    sorted.map((i) => i.paper.id),
    ['new-ts', 'mid-iso', 'legacy-created', 'legacy-nodate']
  );
  assert.equal(getFeedItemPublishedMs(missingAllDates), 0);
});

test('mergeFeedCatalog keeps starter reels continuously when Firestore adds new reels and places newest first', () => {
  const starter1 = makeMockItem({ id: '10-1000-starter-1' });
  starter1.reel.publishedAt = '2026-01-28';
  const starter2 = makeMockItem({ id: '10-1000-starter-2' });
  starter2.reel.publishedAt = '2026-02-19';

  const newFirestoreReel = makeMockItem({ id: '10-48550-arXiv-2612-99999' });
  newFirestoreReel.reel.publishedAtMs = Date.UTC(2026, 11, 18, 15, 0, 0);

  const merged = mergeFeedCatalog({
    firestoreItems: [newFirestoreReel],
    starterItems: [starter1, starter2],
  });

  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.map((m) => m.paper.id),
    ['10-48550-arXiv-2612-99999', '10-1000-starter-2', '10-1000-starter-1']
  );

  // sanitizeReelForFirestore preserves FieldValue-like sentinel objects and strips client publishedAtMs
  const sentinel = { _methodName: 'serverTimestamp' };
  const sanitized = sanitizeReelForFirestore({
    ...newFirestoreReel.reel,
    publishedAt: sentinel as unknown as string,
  });
  assert.equal((sanitized as Record<string, unknown>).publishedAt, sentinel);
  assert.equal('publishedAtMs' in sanitized, false);
});

test('computeMutedReadingDurationSec scales cleanly at 145 WPM with a 4s floor', () => {
  assert.equal(computeMutedReadingDurationSec('Short hook.'), 4);
  const words145 = Array.from({ length: 145 }, () => 'research').join(' ');
  assert.equal(computeMutedReadingDurationSec(words145), 60);
});

test('sanitizeReelForFirestore preserves valid creator provenance fields and drops invalid createdSource', () => {
  const item = makeMockItem({ id: 'creator-meta-1' });
  const withCreator = sanitizeReelForFirestore(
    {
      ...item.reel,
      createdByUid: 'uid-12345',
      createdByName: 'Ada Lovelace',
      createdSource: 'user',
    },
    item.paper
  );
  assert.equal(withCreator.createdByUid, 'uid-12345');
  assert.equal(withCreator.createdByName, 'Ada Lovelace');
  assert.equal(withCreator.createdSource, 'user');

  const withInvalidSource = sanitizeReelForFirestore(
    {
      ...item.reel,
      createdSource: 'unknown-source' as unknown as 'user',
    },
    item.paper
  );
  assert.equal('createdSource' in withInvalidSource, false);
});

test('getAvatarInitial derives uppercase first initial from displayName, email, or fallback U', () => {
  assert.equal(getAvatarInitial('  lavish bajaj', 'x@y.com'), 'L');
  assert.equal(getAvatarInitial('', 'alice@example.com'), 'A');
  assert.equal(getAvatarInitial(null, null), 'U');
  assert.equal(getAvatarInitial('   ', '   '), 'U');
});

test('searchReelsAcrossFields matches title, hookLine, field, domain, topics, authors, summaries, and doi', () => {
  const base = DEMO_FEED_ITEMS[0];
  const sample: FeedItem = {
    paper: {
      ...base.paper,
      id: 'search-test-1',
      title: 'Quantum Error Mitigation',
      doi: '10.9999/qem-2026',
      field: 'Physics and Astronomy',
      domain: 'Physical Sciences',
      topics: ['Superconducting Qubits'],
      authors: ['Dr. Maya Lin'],
      status: 'published',
    },
    reel: {
      ...base.reel,
      id: 'search-test-1',
      hookLine: 'Halves gate infidelity in noisy processors',
      status: 'published',
      summaries: {
        eli5: 'Tiny shields protect fragile qubits',
        practitioner: 'Zero-noise extrapolation cuts variance',
        scholarly: 'Clifford-tailored readout calibration',
      },
    },
  };
  const draft: FeedItem = {
    paper: { ...sample.paper, id: 'draft-1', status: 'draft' },
    reel: { ...sample.reel, id: 'draft-1', status: 'draft' },
  };
  const items = [sample, draft];

  for (const q of [
    'quantum error',
    'gate infidelity',
    'astronomy',
    'physical sciences',
    'superconducting',
    'maya lin',
    'fragile qubits',
    'zero-noise',
    'clifford-tailored',
    '10.9999/qem',
  ]) {
    assert.equal(searchReelsAcrossFields(items, q).length, 1, `Expected match for "${q}"`);
  }
  assert.equal(searchReelsAcrossFields(items, '').length, 0);
  assert.equal(searchReelsAcrossFields(items, 'nonexistent-xyz-term').length, 0);
});

test('buildLibraryPartitions splits savedIds and generatedIds/createdByUid ordered newest first', () => {
  const a = DEMO_FEED_ITEMS[0];
  const b = DEMO_FEED_ITEMS[1];
  const olderGenerated: FeedItem = {
    paper: { ...a.paper, id: 'gen-old', createdByUid: 'user-1', publishedAt: '2025-01-01' },
    reel: { ...a.reel, id: 'gen-old', paperId: 'gen-old', createdByUid: 'user-1', publishedAt: '2025-01-01', publishedAtMs: 1000 },
  };
  const newerGenerated: FeedItem = {
    paper: { ...b.paper, id: 'gen-new', publishedAt: '2026-06-01' },
    reel: { ...b.reel, id: 'gen-new', paperId: 'gen-new', publishedAt: '2026-06-01', publishedAtMs: 5000 },
  };
  const savedOnly: FeedItem = {
    paper: { ...a.paper, id: 'saved-1', createdByUid: 'other-user', publishedAt: '2026-05-01' },
    reel: { ...a.reel, id: 'saved-1', paperId: 'saved-1', createdByUid: 'other-user', publishedAt: '2026-05-01', publishedAtMs: 4000 },
  };

  const { savedItems, generatedItems } = buildLibraryPartitions({
    items: [olderGenerated, newerGenerated, savedOnly],
    savedIds: ['saved-1', 'gen-new'],
    generatedIds: ['gen-new'],
    currentUid: 'user-1',
  });

  assert.deepEqual(savedItems.map((i) => i.paper.id), ['gen-new', 'saved-1']);
  assert.deepEqual(generatedItems.map((i) => i.paper.id), ['gen-new', 'gen-old']);
});

test('parseAppRoute redirects /interests and /interests/* cleanly to explore', () => {
  assert.deepEqual(parseAppRoute('/interests'), { view: 'explore' });
  assert.deepEqual(parseAppRoute('/interests/'), { view: 'explore' });
  assert.deepEqual(parseAppRoute('/interests/ai'), { view: 'explore' });
});

test('extractExploreTopicsAndFields returns all 26 OpenAlex fields plus distinct published reel topics', () => {
  const base = DEMO_FEED_ITEMS[0];
  const pub: FeedItem = {
    paper: { ...base.paper, id: 'p1', topics: ['Neuroscience', 'Transformer Pruning', 'Sparse Attention'], status: 'published' },
    reel: { ...base.reel, id: 'p1', topics: ['sparse attention', 'Energy Grids'], status: 'published' },
  };
  const draft: FeedItem = {
    paper: { ...base.paper, id: 'd1', topics: ['Secret Draft Topic'], status: 'draft' },
    reel: { ...base.reel, id: 'd1', topics: ['Secret Draft Topic'], status: 'draft' },
  };

  const { fields, topics } = extractExploreTopicsAndFields([pub, draft]);
  assert.equal(fields.length, 26);
  assert.ok(topics.includes('Transformer Pruning'));
  assert.ok(topics.includes('Sparse Attention'));
  assert.ok(topics.includes('Energy Grids'));
  assert.equal(topics.includes('Neuroscience'), false);
  assert.equal(topics.includes('Secret Draft Topic'), false);
});

test('matchesSavedInterests performs strict case-insensitive matching and ignores drafts or empty lists', () => {
  const base = DEMO_FEED_ITEMS[0];
  const pub: FeedItem = {
    paper: { ...base.paper, id: 'm1', field: 'Neuroscience', domain: 'Life Sciences', title: 'Cortical Spike Coding', topics: ['Spiking Networks'], status: 'published' },
    reel: { ...base.reel, id: 'm1', field: 'Neuroscience', domain: 'Life Sciences', title: 'Cortical Spike Coding', hookLine: 'How energy limits shape bursts', topics: ['Spiking Networks'], status: 'published' },
  };
  const draft: FeedItem = {
    paper: { ...pub.paper, id: 'm2', status: 'draft' },
    reel: { ...pub.reel, id: 'm2', status: 'draft' },
  };

  assert.equal(matchesSavedInterests(pub, []), false);
  assert.equal(matchesSavedInterests(pub, ['neuroscience']), true);
  assert.equal(matchesSavedInterests(pub, ['spiking networks']), true);
  assert.equal(matchesSavedInterests(pub, ['energy limits']), true);
  assert.equal(matchesSavedInterests(pub, ['cortical']), true);
  assert.equal(matchesSavedInterests(pub, ['Veterinary']), false);
  assert.equal(matchesSavedInterests(draft, ['Neuroscience']), false);
});

test('parseAppRoute resolves /radar and redirects /settings paths to radar', () => {
  assert.deepEqual(parseAppRoute('/radar'), { view: 'radar' });
  assert.deepEqual(parseAppRoute('/settings'), { view: 'radar' });
  assert.deepEqual(parseAppRoute('/settings/account'), { view: 'radar' });
  assert.equal(buildRoutePath({ view: 'radar' }), '/radar');
});

test('formatRelativeTime returns readable relative timestamps', () => {
  const now = 1_700_000_000_000;
  assert.equal(formatRelativeTime(now - 20_000, now), 'Just now');
  assert.equal(formatRelativeTime(now - 5 * 60_000, now), '5m ago');
  assert.equal(formatRelativeTime(now - 2 * 3600_000, now), '2h ago');
  assert.equal(formatRelativeTime(now - 3 * 86400_000, now), '3d ago');
});

test('sanitizeReelForFirestore normalizes likeCount, saveCount, and commentCount to non-negative integers', () => {
  const item = makeMockItem({ id: 'counter-test-1' });
  const defaults = sanitizeReelForFirestore(item.reel, item.paper);
  assert.equal(defaults.likeCount, 0);
  assert.equal(defaults.saveCount, 0);
  assert.equal(defaults.commentCount, 0);

  const explicit = sanitizeReelForFirestore(
    { ...item.reel, likeCount: 12, saveCount: -3, commentCount: 4 },
    item.paper
  );
  assert.equal(explicit.likeCount, 12);
  assert.equal(explicit.saveCount, 0);
  assert.equal(explicit.commentCount, 4);
});

test('buildCuriosityRadarData and buildCuriosityRadarSummary include generatedIds and createdByUid', () => {
  const ai = makeMockItem({ id: 'ai-gen', domain: 'AI & ML' });
  const phy = makeMockItem({ id: 'phy-own', domain: 'Physics' });
  phy.reel.createdByUid = 'uid-me';
  const energy = makeMockItem({ id: 'en-watch', domain: 'Clean Energy & Batteries' });

  const radar = buildCuriosityRadarData(
    [ai, phy, energy],
    ['en-watch'],
    [],
    ['ai-gen'],
    ['ai-gen'],
    'uid-me'
  );
  const aiAxis = radar.find((r) => r.axis === 'AI & ML');
  const phyAxis = radar.find((r) => r.axis === 'Physics');
  const energyAxis = radar.find((r) => r.axis === 'Energy');
  assert.equal(aiAxis?.count, 1);
  assert.equal(phyAxis?.count, 1);
  assert.equal(energyAxis?.count, 1);
  assert.ok((aiAxis?.score ?? 0) > (phyAxis?.score ?? 0));
  assert.ok((phyAxis?.score ?? 0) > (energyAxis?.score ?? 0));

  const summary = buildCuriosityRadarSummary(
    [ai, phy, energy],
    ['en-watch'],
    ['ai-gen'],
    ['ai-gen'],
    'uid-me'
  );
  assert.equal(summary.viewedCount, 1);
  assert.equal(summary.savedCount, 1);
  assert.equal(summary.generatedCount, 2);
  assert.equal(summary.totalUniqueCount, 3);
  assert.equal(summary.topFields.length, 3);
});
