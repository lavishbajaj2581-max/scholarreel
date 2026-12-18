import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRoutePath,
  buildTtsCacheKey,
  canGenerateTopicNow,
  filterAndRankFeed,
  formatApaCitation,
  formatDuration,
  getSceneStartSecond,
  parseAppRoute,
  resolveSubtitleState,
  resolveTimelineAtSecond,
  scoreInterestMatch,
  splitInterests,
  splitNarrationPhrases,
  toDoiSlug,
  TOPIC_GEN_COOLDOWN_MS,
  validatePreferencesInput,
} from './reelLogic';
import { RESEARCH_FIELDS, type FeedItem } from '../types/scholar';
import {
  buildCuriosityRadarData,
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
    assert.deepEqual(splitInterests(valid.interests, RESEARCH_FIELDS), {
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
  assert.equal(phyAxis?.count, 0);
  assert.ok((aiAxis?.score ?? 0) > (energyAxis?.score ?? 0));
});

test('parseAppRoute resolves /feed, /explore, /library, and /reel/:paperId routes', () => {
  assert.deepEqual(parseAppRoute('/'), { view: 'feed' });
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
