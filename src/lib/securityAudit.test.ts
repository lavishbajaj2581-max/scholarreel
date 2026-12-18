import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSvgCode } from './svgSanitizer';
import {
  buildFriendlyQuotaResponse,
  classifyGeminiQuotaError,
  formatFriendlyAiError,
} from './aiErrors';
import { normalizeGeneratedReel } from './agentPipeline';

test('sanitizeSvgCode strips script, foreignObject, on* event handlers, and javascript URIs while keeping safe geometry', () => {
  const maliciousSvg = `
    <svg viewBox="0 0 400 300" onload="alert('xss')" onclick='fetch("https://evil.test")' onmouseover=alert(1)>
      <script>window.alert('pwned')</script>
      <SCRIPT src="https://evil.test/x.js" />
      <foreignObject width="100" height="100">
        <body xmlns="http://www.w3.org/1999/xhtml"><img src=x onerror=alert(1) /></body>
      </foreignObject>
      <foreignObject />
      <rect x="10" y="10" width="120" height="60" fill="#4F46E5" onclick="evil()" />
      <a xlink:href="javascript:alert(1)"><text x="20" y="45">Safe Node</text></a>
    </svg>
  `;

  const cleaned = sanitizeSvgCode(maliciousSvg);
  assert.ok(cleaned.includes('<svg'));
  assert.ok(cleaned.includes('<rect'));
  assert.ok(cleaned.includes('Safe Node'));
  assert.equal(/<script/i.test(cleaned), false);
  assert.equal(/<foreignObject/i.test(cleaned), false);
  assert.equal(/\sonload\s*=/i.test(cleaned), false);
  assert.equal(/\sonclick\s*=/i.test(cleaned), false);
  assert.equal(/\sonmouseover\s*=/i.test(cleaned), false);
  assert.equal(/javascript:/i.test(cleaned), false);
});

test('normalizeGeneratedReel automatically sanitizes AI-generated svgCode', () => {
  const reel = normalizeGeneratedReel(
    {
      hookLine: 'Safe hook line.',
      scenes: [
        {
          id: 's1',
          chapterLabel: '03. Core Method',
          durationSec: 20,
          visualType: 'concept_svg',
          headline: 'Diagram',
          subtext: 'Mechanism',
          narration: 'Mechanism explanation.',
          visualData: {},
          svgCode:
            '<svg viewBox="0 0 400 300" onload="evil()"><script>alert(1)</script><foreignObject><div>bad</div></foreignObject><circle cx="50" cy="50" r="20" /></svg>',
        },
      ],
      summaries: { eli5: 'E', practitioner: 'P', scholarly: 'S' },
      glossary: [],
      factCheckScore: 92,
    },
    {
      doi: '10.1000/svg-test',
      title: 'SVG Sanitization Paper',
      authors: ['Ada'],
      year: 2026,
      publishedAt: '2026-12-01',
      venue: 'Science',
    }
  );

  const svg = reel.scenes[0].svgCode;
  assert.ok(svg.includes('<circle'));
  assert.equal(/<script/i.test(svg), false);
  assert.equal(/<foreignObject/i.test(svg), false);
  assert.equal(/onload/i.test(svg), false);
});

test('aiErrors distinguishes daily quota exhaustion from per-minute rate limits with friendly messages', () => {
  const dailyErr = new Error(
    '429 RESOURCE_EXHAUSTED: Quota exceeded for quota metric GenerateRequestsPerDayPerProjectPerModel'
  );
  assert.equal(classifyGeminiQuotaError(dailyErr), 'daily');
  const dailyRes = buildFriendlyQuotaResponse('generate', dailyErr);
  assert.equal(dailyRes.status, 429);
  assert.equal(dailyRes.quotaType, 'daily');
  assert.ok(dailyRes.error.includes('midnight Pacific Time'));

  const rpmErr = Object.assign(new Error('429 Too Many Requests per minute'), { status: 429 });
  assert.equal(classifyGeminiQuotaError(rpmErr), 'minute');
  const rpmRes = buildFriendlyQuotaResponse('chat', rpmErr);
  assert.equal(rpmRes.quotaType, 'minute');
  assert.ok(rpmRes.error.includes('15–30 seconds'));

  assert.ok(formatFriendlyAiError('GEMINI_API_KEY is not configured').includes('Workspace Secrets'));
});
