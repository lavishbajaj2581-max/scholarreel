import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_CACHED_BLOB_URLS,
  extractAudioOrigin,
  setLruBlobUrl,
  shouldSkipAudioPrefetchForConnection,
} from './audioCache.ts';

test('extractAudioOrigin returns origin for valid http/https URLs and null otherwise', () => {
  assert.equal(
    extractAudioOrigin('https://proj.supabase.co/storage/v1/object/public/reel-audio/abc.mp3'),
    'https://proj.supabase.co'
  );
  assert.equal(extractAudioOrigin('http://localhost:3000/test.mp3'), 'http://localhost:3000');
  assert.equal(extractAudioOrigin('javascript:alert(1)'), null);
  assert.equal(extractAudioOrigin('not-a-url'), null);
  assert.equal(extractAudioOrigin(''), null);
  assert.equal(extractAudioOrigin(null), null);
});

test('shouldSkipAudioPrefetchForConnection respects saveData and 2g/slow-2g', () => {
  assert.equal(shouldSkipAudioPrefetchForConnection(null), false);
  assert.equal(shouldSkipAudioPrefetchForConnection(undefined), false);
  assert.equal(shouldSkipAudioPrefetchForConnection({ saveData: false, effectiveType: '4g' }), false);
  assert.equal(shouldSkipAudioPrefetchForConnection({ saveData: false, effectiveType: '3g' }), false);
  assert.equal(shouldSkipAudioPrefetchForConnection({ saveData: true, effectiveType: '4g' }), true);
  assert.equal(shouldSkipAudioPrefetchForConnection({ saveData: false, effectiveType: '2g' }), true);
  assert.equal(shouldSkipAudioPrefetchForConnection({ saveData: false, effectiveType: 'slow-2g' }), true);
  assert.equal(shouldSkipAudioPrefetchForConnection({ effectiveType: 'SLOW-2G' }), true);
});

test('setLruBlobUrl caps cache at 20 entries and returns evicted URLs in LRU order', () => {
  assert.equal(MAX_CACHED_BLOB_URLS, 20);
  const map = new Map<string, string>();
  for (let i = 1; i <= 20; i++) {
    const evicted = setLruBlobUrl(map, `https://cdn/reel-${i}.mp3`, `blob:reel-${i}`);
    assert.deepEqual(evicted, []);
  }
  assert.equal(map.size, 20);

  // Touch reel-1 by re-inserting it with same blob URL; should not evict or revoke itself
  const touched = setLruBlobUrl(map, 'https://cdn/reel-1.mp3', 'blob:reel-1');
  assert.deepEqual(touched, []);

  // Adding reel-21 should evict reel-2 (the oldest untouched entry)
  const evicted = setLruBlobUrl(map, 'https://cdn/reel-21.mp3', 'blob:reel-21');
  assert.deepEqual(evicted, ['blob:reel-2']);
  assert.equal(map.size, 20);
  assert.equal(map.has('https://cdn/reel-1.mp3'), true);
  assert.equal(map.has('https://cdn/reel-2.mp3'), false);
  assert.equal(map.has('https://cdn/reel-21.mp3'), true);
});

test('setLruBlobUrl revokes replaced blob URL when same key gets a new URL', () => {
  const map = new Map<string, string>();
  setLruBlobUrl(map, 'https://cdn/a.mp3', 'blob:old');
  const evicted = setLruBlobUrl(map, 'https://cdn/a.mp3', 'blob:new');
  assert.deepEqual(evicted, ['blob:old']);
  assert.equal(map.get('https://cdn/a.mp3'), 'blob:new');
});
