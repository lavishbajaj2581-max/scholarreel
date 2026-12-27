import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCriticCorrections,
  buildArxivSearchQuery,
  buildOpenAlexTopicSearchUrl,
  computePaperTrendScore,
  isAutoFreshnessDue,
  isSafeAcademicFetchUrl,
  normalizeGeneratedReel,
  parseArxivAtomXml,
  parseStrictJsonResponse,
  reconstructOpenAlexAbstract,
  withRateLimitRetry,
} from './agentPipeline';

test('parseArxivAtomXml parses Atom entries, authors, categories, and PDF links cleanly', () => {
  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <id>http://arxiv.org/abs/2612.01234v1</id>
      <published>2026-12-10T18:00:00Z</published>
      <title>Adaptive Sparse Attention &amp; Routing</title>
      <summary>We cut inference FLOPs by 44% on math benchmarks without losing accuracy.</summary>
      <author><name>Dr. Ada Lovelace</name></author>
      <author><name>Alan Turing</name></author>
      <category term="cs.LG" />
      <category term="cs.AI" />
      <link title="pdf" href="https://arxiv.org/pdf/2612.01234v1" rel="related" type="application/pdf"/>
    </entry>
  </feed>`;

  const parsed = parseArxivAtomXml(sampleXml, ['AI & ML']);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, 'Adaptive Sparse Attention & Routing');
  assert.equal(parsed[0].doi, '10.48550/arXiv.2612.01234');
  assert.equal(parsed[0].doiSlug, '10-48550-arXiv-2612-01234');
  assert.deepEqual(parsed[0].authors, ['Dr. Ada Lovelace', 'Alan Turing']);
  assert.equal(parsed[0].domain, 'AI & ML');
  assert.equal(parsed[0].pdfUrl, 'https://arxiv.org/pdf/2612.01234v1');
});

test('computePaperTrendScore applies 35/30/25/10 weighted formula deterministically', () => {
  const nowMs = Date.parse('2026-12-18T00:00:00Z');
  const freshMatch = computePaperTrendScore(
    {
      publishedAt: '2026-12-12',
      year: 2026,
      citations: 42,
      title: 'Halide-Doped Solid Electrolyte Membranes',
      abstract:
        'A long comprehensive open access scientific abstract covering solid electrolytes, fast charging, and critical current density benchmarks over 120 characters.',
      domain: 'Clean Energy & Batteries',
      topics: ['solid electrolyte', 'batteries'],
      pdfUrl: 'https://arxiv.org/pdf/2612.0001',
      sourceUrl: 'https://arxiv.org/abs/2612.0001',
      authors: ['Priya Nair'],
      openAccessLicense: 'CC-BY-4.0',
    },
    {
      targetDomains: ['Clean Energy & Batteries'],
      customKeywords: ['solid electrolyte'],
      nowMs,
    }
  );

  const staleMismatch = computePaperTrendScore(
    {
      publishedAt: '2020-01-01',
      year: 2020,
      citations: 1,
      title: 'Unrelated Old Monograph',
      abstract: 'Short summary.',
      domain: 'Economics',
      topics: [],
      pdfUrl: '',
      sourceUrl: '',
      authors: [],
      openAccessLicense: '',
    },
    {
      targetDomains: ['Clean Energy & Batteries'],
      customKeywords: ['solid electrolyte'],
      nowMs,
    }
  );

  assert.ok(freshMatch.trendScore > 80 && freshMatch.trendScore <= 100);
  assert.equal(freshMatch.breakdown.oaCompleteness, 10);
  assert.ok(freshMatch.trendScore > staleMismatch.trendScore + 40);
});

test('buildArxivSearchQuery maps domains to arXiv categories and custom keywords', () => {
  const q = buildArxivSearchQuery(['AI & ML', 'Physics'], ['sparse attention']);
  assert.ok(q.includes('cat:cs.LG'));
  assert.ok(q.includes('cat:quant-ph'));
  assert.ok(q.includes('all:"sparse attention"'));
});

test('isSafeAcademicFetchUrl blocks private/loopback SSRF targets and allows https academic hosts', () => {
  assert.equal(isSafeAcademicFetchUrl('https://arxiv.org/abs/2601.11408'), true);
  assert.equal(isSafeAcademicFetchUrl('https://openalex.org/W12345'), true);
  assert.equal(isSafeAcademicFetchUrl('http://arxiv.org/abs/2601.11408'), false);
  assert.equal(isSafeAcademicFetchUrl('https://127.0.0.1/secret'), false);
  assert.equal(isSafeAcademicFetchUrl('https://169.254.169.254/latest/meta-data'), false);
  assert.equal(isSafeAcademicFetchUrl('https://localhost:3000/api/health'), false);
  assert.equal(isSafeAcademicFetchUrl('https://evil-example.com/payload'), false);
});

test('withRateLimitRetry retries 429 errors using exponential backoff sequence', async () => {
  let attempts = 0;
  const recordedDelays: number[] = [];
  const result = await withRateLimitRetry(
    async () => {
      attempts += 1;
      if (attempts < 3) {
        const err = new Error('RESOURCE_EXHAUSTED 429') as Error & { status?: number };
        err.status = 429;
        throw err;
      }
      return 'ok';
    },
    {
      delaysMs: [15000, 30000],
      sleepFn: async (ms) => {
        recordedDelays.push(ms);
      },
    }
  );

  assert.equal(result, 'ok');
  assert.equal(attempts, 3);
  assert.deepEqual(recordedDelays, [15000, 30000]);
});

test('normalizeGeneratedReel and applyCriticCorrections scrub fabricated numbers cleanly', () => {
  const normalized = normalizeGeneratedReel(
    {
      hookLine: 'Achieves 99.9% efficiency overnight.',
      scenes: [
        {
          id: 's1',
          chapterLabel: '01. Hook',
          durationSec: 20,
          visualType: 'kinetic_hook',
          headline: 'Headline',
          subtext: 'Subtext with 99.9% fake claim.',
          narration: 'Researchers saw 99.9% fake claim in lab tests.',
          visualData: { metricValue: '99.9%' },
          svgCode: '',
        },
      ],
      summaries: {
        eli5: 'It hit 99.9% fake claim.',
        practitioner: 'Practitioner note.',
        scholarly: 'Scholarly note.',
      },
      glossary: [],
      factCheckScore: 95,
    },
    {
      doi: '10.1000/test-1',
      title: 'Test Paper',
      authors: ['Jane Doe'],
      year: 2026,
      publishedAt: '2026-12-01',
      venue: 'Nature',
    }
  );

  const scrubbed = applyCriticCorrections(normalized, {
    factCheckScore: 78,
    warnings: ['Replaced unverified 99.9% claim with verified 84.2% metric'],
    corrections: [
      {
        sceneId: 's1',
        fabricatedClaim: '99.9%',
        replacementText: '84.2%',
        action: 'replace',
      },
    ],
  });

  assert.equal(scrubbed.reel.factCheckScore, 78);
  assert.ok(scrubbed.correctionsApplied >= 1);
  assert.ok(scrubbed.reel.scenes[0].narration.includes('84.2%'));
  assert.ok(!scrubbed.reel.scenes[0].narration.includes('99.9%'));
  assert.equal(scrubbed.reel.scenes[0].visualData.metricValue, '84.2%');

  const scaled = applyCriticCorrections(normalized, {
    factCheckScore: 0.94,
    warnings: [],
    corrections: [],
  });
  assert.equal(scaled.reel.factCheckScore, 94);

  const unitOne = applyCriticCorrections(normalized, {
    factCheckScore: 1,
    warnings: [],
    corrections: [],
  });
  assert.equal(unitOne.reel.factCheckScore, 100);
});

test('isAutoFreshnessDue evaluates lastCrawlAt age against autoRefreshHours interval', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  const fresh = isAutoFreshnessDue('2026-12-18T09:00:00Z', 6, now);
  assert.equal(fresh.due, false);
  assert.equal(fresh.hoursSinceLastCrawl, 3);

  const stale = isAutoFreshnessDue('2026-12-18T04:00:00Z', 6, now);
  assert.equal(stale.due, true);
  assert.equal(stale.hoursSinceLastCrawl, 8);

  const missing = isAutoFreshnessDue('', 6, now);
  assert.equal(missing.due, true);
  assert.equal(missing.hoursSinceLastCrawl, null);
});

test('reconstructOpenAlexAbstract, buildOpenAlexTopicSearchUrl, and parseStrictJsonResponse work cleanly', () => {
  const abstract = reconstructOpenAlexAbstract({
    Quantum: [0],
    sensors: [1],
    achieve: [2],
    'precision.': [4],
    nanoscale: [3],
  });
  assert.equal(abstract, 'Quantum sensors achieve nanoscale precision.');
  assert.equal(reconstructOpenAlexAbstract(null), '');

  const url = buildOpenAlexTopicSearchUrl({
    topic: 'Quantum Sensors',
    perPage: 10,
    mailto: 'team@scholarreel.app',
  });
  assert.ok(url.startsWith('https://api.openalex.org/works?'));
  assert.ok(decodeURIComponent(url).includes('type:article|preprint,is_oa:true,has_abstract:true,default.search:Quantum Sensors'));
  assert.ok(url.includes('per_page=10'));
  assert.ok(url.includes('mailto=team%40scholarreel.app'));

  const parsed = parseStrictJsonResponse<{ ok: boolean; count: number }>(
    '```json\n{"ok":true,"count":3}\n```'
  );
  assert.deepEqual(parsed, { ok: true, count: 3 });
});

