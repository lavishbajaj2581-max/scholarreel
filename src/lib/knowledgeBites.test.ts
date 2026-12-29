import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildKnowledgeBiteShareText,
  filterKnowledgeBites,
  normalizeKnowledgeBiteDoc,
  pickAccentThemeForField,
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
