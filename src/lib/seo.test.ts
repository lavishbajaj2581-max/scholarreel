import assert from 'node:assert/strict';
import test from 'node:test';
import { DEMO_FEED_ITEMS } from '../data/demoReels.ts';
import { OPENALEX_26_FIELDS } from '../data/openalexTaxonomy.ts';
import { buildRoutePath, parseAppRoute } from './reelLogic.ts';
import {
  buildCanonicalReelUrl,
  buildFieldSemanticHtml,
  buildHowItWorksJsonLd,
  buildHowItWorksSemanticHtml,
  buildInitialReelSummaries,
  buildReelJsonLd,
  buildReelSemanticHtml,
  buildRobotsTxt,
  buildSitemapXml,
  escapeHtml,
  extractReelSeoContent,
  getReelSeoSlug,
  injectSeoIntoHtml,
  isPlainLeftClick,
  matchesReelSlug,
  resolveFieldFromSlug,
  resolveReelRouteMatch,
  safeJsonLdStringify,
  toFieldSlug,
} from './seo.ts';

test('readable reel slugs and legacy IDs both resolve cleanly', () => {
  const sample = {
    paper: { id: '10-48550-arXiv-1706-03762', title: 'Attention Is All You Need' },
    reel: { id: '10-48550-arXiv-1706-03762', title: 'Attention Is All You Need', slug: undefined },
  };
  const slug = getReelSeoSlug(sample.paper, sample.reel);
  assert.equal(slug, 'attention-is-all-you-need-explained');
  assert.equal(matchesReelSlug(sample, slug), true);
  assert.equal(matchesReelSlug(sample, 'attention-is-all-you-need'), true);
  assert.equal(matchesReelSlug(sample, '10-48550-arXiv-1706-03762'), true);
  assert.equal(matchesReelSlug(sample, 'completely-different-paper'), false);
});

test('resolveReelRouteMatch prefers explicit reel.slug and triggers 301 redirect for older doiSlug IDs', () => {
  const base = DEMO_FEED_ITEMS[0];
  const withExplicitSlug = {
    ...base,
    paper: { ...base.paper, id: 'old-doi-12345' },
    reel: {
      ...base.reel,
      id: 'old-doi-12345',
      slug: 'custom-attention-explainer',
      fieldSlug: 'computer-science',
      publishedAtIso: '2026-10-01T12:00:00Z',
      updatedAtIso: '2026-11-15T08:30:00Z',
      sourceUrl: 'https://arxiv.org/abs/1706.03762',
      seo: {
        metaTitle: 'Custom Meta Title | ScholarReel',
        metaDescription: 'Custom meta description for crawlers.',
        keyTakeaway: 'Self-attention replaces recurrence for faster sequence modeling.',
        factTable: {
          authors: 'Vaswani et al.',
          institution: 'Google Brain',
          year: 2017,
          venue: 'NeurIPS',
          field: 'Computer Science',
          methodology: 'Encoder-decoder Transformer architecture',
          keyResult: '28.4 BLEU on WMT 2014 EN-DE',
        },
        seoSections: [
          { heading: 'Core Architecture', body: 'Multi-head self-attention connects all positions.' },
        ],
        faqs: [
          { question: 'Why remove recurrence?', answer: 'It enables parallel training across sequences.' },
        ],
      },
    },
  };

  assert.equal(getReelSeoSlug(withExplicitSlug.paper, withExplicitSlug.reel), 'custom-attention-explainer');

  const directMatch = resolveReelRouteMatch([withExplicitSlug], 'custom-attention-explainer');
  assert.ok(directMatch);
  assert.equal(directMatch.redirectToSlug, null);

  const legacyMatch = resolveReelRouteMatch([withExplicitSlug], 'old-doi-12345');
  assert.ok(legacyMatch);
  assert.equal(legacyMatch.redirectToSlug, 'custom-attention-explainer');

  const content = extractReelSeoContent(withExplicitSlug);
  assert.equal(content.metaTitle, 'Custom Meta Title | ScholarReel');
  assert.equal(content.metaDescription, 'Custom meta description for crawlers.');
  assert.equal(content.keyTakeaway, 'Self-attention replaces recurrence for faster sequence modeling.');
  assert.equal(content.institution, 'Google Brain');
  assert.equal(content.venue, 'NeurIPS');
  assert.equal(content.keyResult, '28.4 BLEU on WMT 2014 EN-DE');
  assert.equal(content.updatedDateIso, '2026-11-15');
  assert.equal(content.publishedDateIso, '2026-10-01');
  assert.equal(content.sourceUrl, 'https://arxiv.org/abs/1706.03762');
  assert.equal(content.fieldSlug, 'computer-science');
  assert.equal(content.seoSections.length, 1);
  assert.equal(content.faqs.length, 1);

  const html = buildReelSemanticHtml(withExplicitSlug, 'https://scholarreel.example');
  assert.ok(html.includes('Google Brain'));
  assert.ok(html.includes('NeurIPS'));
  assert.ok(html.includes('28.4 BLEU on WMT 2014 EN-DE'));
  assert.ok(html.includes('Core Architecture'));
  assert.ok(html.includes('Frequently Asked Questions'));
  assert.ok(html.includes('Why remove recurrence?'));
  assert.ok(html.includes('https://arxiv.org/abs/1706.03762'));

  const jsonLd = buildReelJsonLd(withExplicitSlug, 'https://scholarreel.example/reel/custom-attention-explainer') as Array<Record<string, unknown>>;
  assert.equal(jsonLd[0].dateModified, '2026-11-15');
  assert.equal(jsonLd[0].description, 'Custom meta description for crawlers.');
  assert.equal(jsonLd[1]['@type'], 'FAQPage');
  assert.equal((jsonLd[1].mainEntity as Array<Record<string, unknown>>)[0].name, 'Why remove recurrence?');
});

test('all 26 OpenAlex research fields round-trip through /field/:fieldSlug', () => {
  assert.equal(OPENALEX_26_FIELDS.length, 26);
  for (const field of OPENALEX_26_FIELDS) {
    const slug = toFieldSlug(field);
    assert.equal(resolveFieldFromSlug(slug), field, `Failed round-trip for ${field}`);
    assert.deepEqual(parseAppRoute(`/field/${slug}`), { view: 'field', fieldSlug: slug });
    assert.equal(buildRoutePath({ view: 'field', fieldSlug: slug }), `/field/${slug}`);
  }
  assert.equal(resolveFieldFromSlug('nonexistent-field-xyz'), null);
});

test('SSR HTML injection and JSON-LD escape XSS payloads safely', () => {
  const baseItem = DEMO_FEED_ITEMS[0];
  const malicious = {
    ...baseItem,
    paper: {
      ...baseItem.paper,
      title: 'Study <script>alert("xss")</script> & Results',
      sourceUrl: 'javascript:alert(1)',
    },
    reel: {
      ...baseItem.reel,
      title: 'Study <script>alert("xss")</script> & Results',
      sourceUrl: 'javascript:alert(1)',
    },
  };
  const html = buildReelSemanticHtml(malicious, 'https://scholarreel.example');
  assert.equal(html.includes('<script>alert'), false);
  assert.equal(html.includes('javascript:alert'), false);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('Key Takeaway:'));
  assert.ok(html.includes('Institution'));
  assert.ok(html.includes('Venue'));
  assert.ok(html.includes('Key Result'));
  assert.ok(html.includes('What did this study find?'));
  assert.ok(html.includes('How the research worked'));
  assert.ok(html.includes('Why it matters'));
  assert.ok(html.includes('Frequently Asked Questions'));
  assert.ok(html.includes('<table'));

  const jsonLd = buildReelJsonLd(malicious, 'https://scholarreel.example/reel/test');
  assert.equal(jsonLd.length, 2);
  const serialized = safeJsonLdStringify(jsonLd);
  assert.equal(serialized.includes('</script>'), false);
  assert.ok(serialized.includes('\\u003c/script\\u003e'));

  const template = '<!doctype html><html><head><title>Old</title><meta name="description" content="old" /></head><body><div id="root"></div></body></html>';
  const injected = injectSeoIntoHtml(template, {
    title: 'New <Title>',
    description: 'Clean desc',
    canonicalUrl: 'https://scholarreel.example/reel/test',
    ogType: 'article',
    jsonLd,
    bodyHtml: html,
  });
  assert.ok(injected.includes(`<title>${escapeHtml('New <Title>')}</title>`));
  assert.ok(injected.includes('<link rel="canonical" href="https://scholarreel.example/reel/test" />'));
  assert.ok(injected.includes('application/ld+json'));
  assert.ok(injected.includes('Study Fact Sheet') || injected.includes('Study Overview'));
});

test('buildFieldSemanticHtml, robots.txt, and sitemap.xml contain required bots and URLs', () => {
  const fieldHtml = buildFieldSemanticHtml('Computer Science', DEMO_FEED_ITEMS.slice(0, 2), 'https://scholarreel.example');
  assert.ok(fieldHtml.includes('<h1>') || fieldHtml.includes('<h1 '));
  assert.ok(fieldHtml.includes('/reel/'));

  const robots = buildRobotsTxt('https://scholarreel.example');
  for (const bot of [
    'Googlebot',
    'Bingbot',
    'OAI-SearchBot',
    'ChatGPT-User',
    'PerplexityBot',
    'Claude-SearchBot',
  ]) {
    assert.ok(robots.includes(`User-agent: ${bot}\nAllow: /`), `Expected ${bot} to be allowed`);
  }
  for (const scraper of [
    'Bytespider',
    'PetalBot',
    'CCBot',
    'AhrefsBot',
    'SemrushBot',
    'MJ12bot',
    'DotBot',
    'ClaudeBot',
    'Amazonbot',
  ]) {
    assert.ok(
      robots.includes(`User-agent: ${scraper}\nDisallow: /`),
      `Expected ${scraper} to be disallowed`
    );
  }
  assert.ok(robots.includes('Sitemap: https://scholarreel.example/sitemap.xml'));

  const sitemap = buildSitemapXml('https://scholarreel.example', OPENALEX_26_FIELDS, [
    { slug: 'attention-is-all-you-need-explained', lastmod: '2026-12-19' },
  ]);
  assert.ok(sitemap.includes('<loc>https://scholarreel.example/</loc>'));
  assert.ok(sitemap.includes('<loc>https://scholarreel.example/field/computer-science</loc>'));
  assert.ok(sitemap.includes('<loc>https://scholarreel.ai.studio/reel/attention-is-all-you-need-explained</loc>') || sitemap.includes('<loc>https://scholarreel.example/reel/attention-is-all-you-need-explained</loc>'));
  assert.ok(sitemap.includes('<lastmod>2026-12-19</lastmod>'));
});

test('buildCanonicalReelUrl and isPlainLeftClick enforce canonical sharing and native new-tab behavior', () => {
  const sample = {
    paper: { id: 'old-id', title: 'Attention Is All You Need' },
    reel: { slug: 'attention-paper' },
  };
  assert.equal(
    buildCanonicalReelUrl(sample.paper, sample.reel),
    'https://scholarreel.ai.studio/reel/attention-paper'
  );
  assert.equal(
    buildCanonicalReelUrl({ id: 'old-id', title: 'Attention Is All You Need' }),
    'https://scholarreel.ai.studio/reel/attention-is-all-you-need-explained'
  );

  assert.equal(isPlainLeftClick({ metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, button: 0 }), true);
  assert.equal(isPlainLeftClick({ metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, button: 0 }), false);
  assert.equal(isPlainLeftClick({ metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, button: 0 }), false);
  assert.equal(isPlainLeftClick({ metaKey: false, ctrlKey: false, shiftKey: true, altKey: false, button: 0 }), false);
  assert.equal(isPlainLeftClick({ metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, button: 1 }), false);
});

test('window.__INITIAL_REELS__ injects safely only when provided, with no bottom directory dump', () => {
  const sample = {
    ...DEMO_FEED_ITEMS[0],
    reel: {
      ...DEMO_FEED_ITEMS[0].reel,
      title: 'Test </script><script>alert(1)</script> Title',
      status: 'published' as const,
    },
  };
  const draft = {
    ...DEMO_FEED_ITEMS[1],
    reel: {
      ...DEMO_FEED_ITEMS[1].reel,
      status: 'draft' as const,
    },
  };
  const summaries = buildInitialReelSummaries([sample, draft], 30);
  assert.equal(summaries.length, 1);
  assert.ok(summaries[0].reelUrl.startsWith('/reel/'));

  const template = '<!doctype html><html><head><title>Old</title></head><body><div id="root"></div></body></html>';

  // Homepage omits window.__INITIAL_REELS__ and has no bottom directory nav
  const homeHtml = injectSeoIntoHtml(template, {
    title: 'Home',
    description: 'Desc',
    canonicalUrl: 'https://scholarreel.ai.studio/',
  });
  assert.equal(homeHtml.includes('window.__INITIAL_REELS__'), false);
  assert.equal(homeHtml.includes('Latest Research Reels'), false);

  // Hub pages (/explore, /feed, /field/:fieldSlug) include safely escaped window.__INITIAL_REELS__ and no bottom directory nav
  const hubHtml = injectSeoIntoHtml(template, {
    title: 'Explore',
    description: 'Desc',
    canonicalUrl: 'https://scholarreel.ai.studio/explore',
    initialReels: summaries,
  });
  assert.ok(hubHtml.includes('window.__INITIAL_REELS__ ='));
  assert.equal(hubHtml.includes('</script><script>alert'), false);
  assert.ok(hubHtml.includes('\\u003c/script\\u003e'));
  assert.equal(hubHtml.includes('Latest Research Reels'), false);

  // Reel SSR includes related reel links when provided
  const relatedHtml = buildReelSemanticHtml(DEMO_FEED_ITEMS[0], 'https://scholarreel.ai.studio', [
    DEMO_FEED_ITEMS[1],
  ]);
  assert.ok(relatedHtml.includes('aria-label="Related Research Reels"'));
  assert.ok(relatedHtml.includes(`href="https://scholarreel.ai.studio/reel/${getReelSeoSlug(DEMO_FEED_ITEMS[1].paper, DEMO_FEED_ITEMS[1].reel)}"`));
});

test('/how-it-works route, sitemap entry, HowTo JSON-LD, and semantic HTML are SEO-ready', () => {
  assert.deepEqual(parseAppRoute('/how-it-works'), { view: 'how-it-works' });
  assert.equal(buildRoutePath({ view: 'how-it-works' }), '/how-it-works');

  const sitemap = buildSitemapXml('https://scholarreel.ai.studio', OPENALEX_26_FIELDS, []);
  assert.ok(sitemap.includes('<loc>https://scholarreel.ai.studio/how-it-works</loc>'));
  assert.ok(sitemap.includes('<priority>0.8</priority>'));

  const jsonLd = buildHowItWorksJsonLd('https://scholarreel.ai.studio') as Array<Record<string, unknown>>;
  assert.equal(jsonLd.length, 2);
  assert.equal(jsonLd[0]['@type'], 'HowTo');
  assert.equal(jsonLd[1]['@type'], 'WebApplication');

  const html = buildHowItWorksSemanticHtml('https://scholarreel.ai.studio');
  assert.ok(html.includes('<h1>') || html.includes('<h1 '));
  assert.ok(html.includes('<ol'));
  assert.ok(html.includes('<section'));
  assert.ok(html.includes('26 Research Fields'));
  assert.equal(/tutorial/i.test(html), false);
});

import {
  buildKnowledgeBiteJsonLd,
  buildKnowledgeBiteSemanticHtml,
  buildKnowledgeBoxJsonLd,
  buildKnowledgeBoxSemanticHtml,
} from './seo.ts';
import { normalizeKnowledgeBiteDoc } from './knowledgeBites.ts';

test('/knowledge-box and /knowledge-box/:biteSlug routes, JSON-LD, SSR HTML, bidirectional links, and sitemap are SEO-ready', () => {
  assert.deepEqual(parseAppRoute('/knowledge-box'), { view: 'knowledge-box' });
  assert.deepEqual(parseAppRoute('/knowledge-box/perovskite-explained'), {
    view: 'knowledge-box',
    biteSlug: 'perovskite-explained',
  });
  assert.deepEqual(parseAppRoute('/bites/perovskite-explained'), {
    view: 'knowledge-box',
    biteSlug: 'perovskite-explained',
  });
  assert.equal(
    buildRoutePath({ view: 'knowledge-box', biteSlug: 'perovskite-explained' }),
    '/knowledge-box/perovskite-explained'
  );

  const bite = normalizeKnowledgeBiteDoc(
    'r1',
    {
      reelId: 'r1',
      reelSlug: 'perovskite-explained',
      biteSlug: 'perovskite-explained',
      badgeLabel: 'Wild Fact',
      headline: 'Solar glass got 4x thinner',
      body: 'Stacked layers absorb far more sunlight.',
      statHighlight: '4x thinner',
      field: 'Energy',
      paperTitle: 'Tandem Perovskite Solar Cells',
      year: 2026,
    },
    1767000000000
  );

  const boxLd = buildKnowledgeBoxJsonLd('https://scholarreel.ai.studio', [bite]) as Array<Record<string, unknown>>;
  assert.equal(boxLd[0]['@type'], 'CollectionPage');
  const boxHtml = buildKnowledgeBoxSemanticHtml('https://scholarreel.ai.studio', [bite]);
  assert.ok(boxHtml.includes('/knowledge-box/perovskite-explained'));

  const biteLd = buildKnowledgeBiteJsonLd(
    bite,
    'https://scholarreel.ai.studio',
    'https://scholarreel.ai.studio/knowledge-box/perovskite-explained'
  ) as Array<Record<string, unknown>>;
  assert.equal(biteLd[0]['@type'], 'Article');
  assert.equal((biteLd[0].isBasedOn as Record<string, unknown>).url, 'https://scholarreel.ai.studio/reel/perovskite-explained');

  const biteHtml = buildKnowledgeBiteSemanticHtml(bite, 'https://scholarreel.ai.studio');
  assert.ok(biteHtml.includes('<article'));
  assert.ok(biteHtml.includes('Solar glass got 4x thinner'));
  assert.ok(biteHtml.includes('href="https://scholarreel.ai.studio/reel/perovskite-explained"'));

  const reelWithBite = buildReelSemanticHtml(
    DEMO_FEED_ITEMS[0],
    'https://scholarreel.ai.studio',
    [],
    { biteSlug: 'perovskite-explained', headline: bite.headline }
  );
  assert.ok(reelWithBite.includes('href="https://scholarreel.ai.studio/knowledge-box/perovskite-explained"'));

  const robots = buildRobotsTxt('https://scholarreel.ai.studio');
  assert.ok(robots.includes('Allow: /knowledge-box/'));

  const sitemap = buildSitemapXml(
    'https://scholarreel.ai.studio',
    OPENALEX_26_FIELDS,
    [],
    [{ slug: 'perovskite-explained', lastmod: '2026-12-20' }]
  );
  assert.ok(sitemap.includes('<loc>https://scholarreel.ai.studio/knowledge-box</loc>'));
  assert.ok(sitemap.includes('<loc>https://scholarreel.ai.studio/knowledge-box/perovskite-explained</loc>'));
  assert.ok(sitemap.includes('<lastmod>2026-12-20</lastmod>'));
});

