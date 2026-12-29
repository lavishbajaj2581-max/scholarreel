import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildReelSharePayload,
  buildShareDestinationUrls,
  buildSiteSharePayload,
  triggerNativeShareSync,
  type SharePayload,
} from './share.ts';
import type { FeedItem } from '../types/scholar.ts';

function makeItem(overrides?: Partial<FeedItem['reel']>): FeedItem {
  return {
    paper: {
      id: 'paper-123',
      title: 'Attention Is All You Need',
      authors: ['Vaswani et al.'],
      year: 2017,
      journal: 'NeurIPS',
      domain: 'Physical Sciences',
      field: 'Computer Science',
      abstract: 'Abstract text',
      doiUrl: 'https://doi.org/10.0000/test',
      pdfUrl: '',
      citations: 1000,
      source: 'OpenAlex',
      status: 'published',
      createdAtMs: 1700000000000,
    },
    reel: {
      id: 'reel-123',
      paperId: 'paper-123',
      slug: 'attention-is-all-you-need-explained',
      title: 'Attention Is All You Need',
      domain: 'Physical Sciences',
      field: 'Computer Science',
      hookLine: 'Transformers changed AI.',
      totalDurationSec: 180,
      scenes: [],
      summaries: { eli5: '', practitioner: '', scholarly: '' },
      keyTakeaways: [],
      limitations: [],
      bibtex: '',
      factCheckScore: 95,
      flaggedCount: 0,
      likesCount: 0,
      commentsCount: 0,
      status: 'published',
      publishedAtMs: 1700000000000,
      ...overrides,
    },
  } as unknown as FeedItem;
}

test('buildReelSharePayload uses slug first and builds canonical url', () => {
  const payload = buildReelSharePayload(makeItem(), 'https://scholarreel.example/');
  assert.equal(payload.url, 'https://scholarreel.example/reel/attention-is-all-you-need-explained');
  assert.equal(payload.title, 'Attention Is All You Need');
  assert.equal(payload.kind, 'reel');
  assert.match(payload.text, /ScholarReel/);
});

test('buildReelSharePayload falls back to paperId when slug is missing', () => {
  const payload = buildReelSharePayload(makeItem({ slug: undefined }), 'https://scholarreel.example');
  assert.equal(payload.url, 'https://scholarreel.example/reel/paper-123');
});

test('buildSiteSharePayload returns root URL and site kind', () => {
  const payload = buildSiteSharePayload('https://scholarreel.example/');
  assert.equal(payload.url, 'https://scholarreel.example/');
  assert.equal(payload.kind, 'site');
});

test('buildShareDestinationUrls encodes all 6 fallback destinations', () => {
  const payload = buildReelSharePayload(makeItem(), 'https://scholarreel.example');
  const urls = buildShareDestinationUrls(payload);
  assert.ok(urls.whatsapp.startsWith('https://wa.me/?text='));
  assert.ok(urls.x.startsWith('https://twitter.com/intent/tweet?'));
  assert.ok(urls.reddit.startsWith('https://www.reddit.com/submit?'));
  assert.ok(urls.facebook.startsWith('https://www.facebook.com/sharer/sharer.php?u='));
  assert.ok(urls.linkedin.startsWith('https://www.linkedin.com/sharing/share-offsite/?url='));
  assert.ok(urls.email.startsWith('mailto:?subject='));
  assert.ok(urls.whatsapp.includes(encodeURIComponent(payload.url)));
});

test('triggerNativeShareSync falls back immediately when navigator.share is unavailable', () => {
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    value: {},
    configurable: true,
    writable: true,
  });

  try {
    const payload = buildSiteSharePayload('https://scholarreel.example');
    let fallbackPayload: SharePayload | null = null;
    triggerNativeShareSync(payload, (p) => {
      fallbackPayload = p;
    });
    assert.deepEqual(fallbackPayload, payload);
  } finally {
    if (prevDescriptor) {
      Object.defineProperty(globalThis, 'navigator', prevDescriptor);
    }
  }
});

test('triggerNativeShareSync ignores AbortError when user cancels share sheet', async () => {
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      share: () => {
        const err = new Error('User cancelled');
        err.name = 'AbortError';
        return Promise.reject(err);
      },
    },
    configurable: true,
    writable: true,
  });

  try {
    let fallbackCalled = false;
    triggerNativeShareSync(buildSiteSharePayload('https://scholarreel.example'), () => {
      fallbackCalled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(fallbackCalled, false);
  } finally {
    if (prevDescriptor) {
      Object.defineProperty(globalThis, 'navigator', prevDescriptor);
    }
  }
});

test('triggerNativeShareSync calls fallback on non-AbortError rejection', async () => {
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      share: () => Promise.reject(new Error('Share failed')),
    },
    configurable: true,
    writable: true,
  });

  try {
    let fallbackCalled = false;
    triggerNativeShareSync(buildSiteSharePayload('https://scholarreel.example'), () => {
      fallbackCalled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(fallbackCalled, true);
  } finally {
    if (prevDescriptor) {
      Object.defineProperty(globalThis, 'navigator', prevDescriptor);
    }
  }
});
