import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REEL_AUDIO_BITRATE_KBPS,
  REEL_AUDIO_PAUSE_MARKER,
  REEL_AUDIO_SAMPLE_RATE,
  buildFullReelNarrationScript,
  computeProportionalSceneTimings,
  countNarrationWords,
  extractPcm16FromAudioBuffer,
  getChapterAudioStartSec,
  isValidPublicAudioUrl,
  mapStoryboardSecToAudioSec,
  normalizeSceneTimings,
  resolveSceneFromAudioTime,
  sanitizeAudioSlug,
} from './reelAudio.ts';
import { encodePcm16ToMp3Buffer } from './serverReelAudio.ts';
import { sanitizeReelForFirestore } from './reelLogic.ts';
import { DEMO_FEED_ITEMS } from '../data/demoReels.ts';

function buildMinimalWavBuffer(samples: Int16Array, sampleRate = 24000): Buffer {
  const dataSize = samples.length * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(samples[i], 44 + i * 2);
  }
  return buf;
}

test('sanitizeAudioSlug blocks path traversal and produces flat storage-safe slugs', () => {
  assert.equal(sanitizeAudioSlug('10.1038/s41586-024-00001-x'), '10-1038-s41586-024-00001-x');
  assert.equal(sanitizeAudioSlug('https://doi.org/10.48550/arXiv.2501.12345'), '10-48550-arxiv-2501-12345');
  assert.equal(sanitizeAudioSlug('../../etc/passwd'), 'etc-passwd');
  assert.equal(sanitizeAudioSlug('   '), '');
  assert.equal(sanitizeAudioSlug('...'), '');
  assert.equal(sanitizeAudioSlug('my/nested\\slug?token=abc').includes('/'), false);
  assert.equal(sanitizeAudioSlug('my/nested\\slug?token=abc').includes('\\'), false);
});

test('isValidPublicAudioUrl permits only http/https URLs', () => {
  assert.equal(isValidPublicAudioUrl('https://xyz.supabase.co/storage/v1/object/public/reel-audio/abc.mp3'), true);
  assert.equal(isValidPublicAudioUrl('http://localhost:3000/test.mp3'), true);
  assert.equal(isValidPublicAudioUrl('javascript:alert(1)'), false);
  assert.equal(isValidPublicAudioUrl('data:audio/mp3;base64,AAAA'), false);
  assert.equal(isValidPublicAudioUrl(''), false);
});

test('buildFullReelNarrationScript joins non-empty narrations with short pause marker', () => {
  const script = buildFullReelNarrationScript([
    { narration: 'First scene.' },
    { narration: '   ' },
    { narration: 'Second scene here.' },
    { narration: 'Third scene.' },
  ]);
  assert.equal(
    script,
    `First scene.${REEL_AUDIO_PAUSE_MARKER}Second scene here.${REEL_AUDIO_PAUSE_MARKER}Third scene.`
  );
  assert.equal(countNarrationWords('  one  two   three '), 3);
});

test('extractPcm16FromAudioBuffer strips 44-byte RIFF WAV header and handles raw PCM', () => {
  const expected = new Int16Array([0, 1000, -1000, 16000, -16000, 32767, -32768]);
  const wav = buildMinimalWavBuffer(expected, REEL_AUDIO_SAMPLE_RATE);

  const fromWav = extractPcm16FromAudioBuffer(wav, 'audio/wav');
  assert.equal(fromWav.length, expected.length);
  assert.deepEqual(Array.from(fromWav), Array.from(expected));

  // Headerless raw PCM
  const raw = Buffer.from(expected.buffer, expected.byteOffset, expected.byteLength);
  const fromRaw = extractPcm16FromAudioBuffer(raw, 'audio/l16');
  assert.deepEqual(Array.from(fromRaw), Array.from(expected));

  // Odd trailing byte should be ignored safely
  const odd = Buffer.concat([raw, Buffer.from([0x7f])]);
  const fromOdd = extractPcm16FromAudioBuffer(odd, 'audio/l16');
  assert.equal(fromOdd.length, expected.length);
});

test('encodePcm16ToMp3Buffer encodes 24kHz mono PCM to valid compact MP3 via lamejs', () => {
  // Generate 0.5 seconds of a 440Hz sine wave at 24kHz
  const sampleCount = REEL_AUDIO_SAMPLE_RATE / 2;
  const pcm = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    pcm[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / REEL_AUDIO_SAMPLE_RATE) * 12000);
  }
  const mp3 = encodePcm16ToMp3Buffer(pcm, REEL_AUDIO_SAMPLE_RATE, REEL_AUDIO_BITRATE_KBPS);
  assert.ok(Buffer.isBuffer(mp3));
  assert.ok(mp3.length > 500, `Expected non-trivial MP3 buffer, got ${mp3.length} bytes`);
  // MP3 frame sync starts with 0xFF 0xE0..0xFF (MPEG-1/2 Layer III) or ID3 tag
  const isId3 = mp3.toString('ascii', 0, 3) === 'ID3';
  const isFrameSync = mp3[0] === 0xff && (mp3[1] & 0xe0) === 0xe0;
  assert.ok(isId3 || isFrameSync, `Unexpected MP3 header bytes: ${mp3.subarray(0, 4).toString('hex')}`);
});

test('computeProportionalSceneTimings creates monotonic contiguous timings matching word counts', () => {
  const scenes = [
    { id: 's1', narration: 'one two' }, // 2 words -> 20%
    { id: 's2', narration: 'one two three four' }, // 4 words -> 40%
    { id: 's3', narration: 'one two three four' }, // 4 words -> 40%
  ];
  const timings = computeProportionalSceneTimings(scenes, 100);
  assert.equal(timings.length, 3);
  assert.deepEqual(timings, [
    { sceneId: 's1', startSec: 0, endSec: 20 },
    { sceneId: 's2', startSec: 20, endSec: 60 },
    { sceneId: 's3', startSec: 60, endSec: 100 },
  ]);
});

test('resolveSceneFromAudioTime syncs scene index and falls back to proportional word-count slices', () => {
  const scenes = [
    { id: 's1', narration: 'one two', durationSec: 10 },
    { id: 's2', narration: 'one two three four', durationSec: 20 },
    { id: 's3', narration: 'one two three four', durationSec: 20 },
  ];
  const timings = computeProportionalSceneTimings(scenes, 100);

  const midS2 = resolveSceneFromAudioTime({
    scenes,
    sceneTimings: timings,
    currentTime: 40,
    audioDuration: 100,
  });
  assert.equal(midS2.sceneIndex, 1);
  assert.equal(Math.round(midS2.sceneProgressPct), 50);
  assert.equal(Math.round(midS2.storyboardElapsedSec), 20);

  // Fallback when sceneTimings is empty
  const fallback = resolveSceneFromAudioTime({
    scenes,
    sceneTimings: [],
    currentTime: 80,
    audioDuration: 100,
  });
  assert.equal(fallback.sceneIndex, 2);
  assert.equal(Math.round(fallback.sceneProgressPct), 50);
});

test('mapStoryboardSecToAudioSec and getChapterAudioStartSec map chapter seeks accurately', () => {
  const scenes = [
    { id: 's1', narration: 'a b', durationSec: 20 },
    { id: 's2', narration: 'a b c d', durationSec: 40 },
    { id: 's3', narration: 'a b c d', durationSec: 40 },
  ];
  const timings = computeProportionalSceneTimings(scenes, 200);

  assert.equal(
    getChapterAudioStartSec({
      chapter: { startSec: 20 },
      scenes,
      sceneTimings: timings,
      audioDuration: 200,
    }),
    40
  );
  assert.equal(
    mapStoryboardSecToAudioSec({
      scenes,
      sceneTimings: timings,
      storyboardSec: 60,
      audioDuration: 200,
    }),
    120
  );
});

test('sanitizeReelForFirestore preserves valid single-track audio metadata and strips invalid URLs', () => {
  const sample = DEMO_FEED_ITEMS[0];
  const withAudio = sanitizeReelForFirestore(
    {
      ...sample.reel,
      audioUrl: 'https://proj.supabase.co/storage/v1/object/public/reel-audio/demo.mp3',
      audioDurationSec: 184.52,
      audioModel: 'gemini-3.8-flash-lite-tts',
      sceneTimings: computeProportionalSceneTimings(sample.reel.scenes, 184.52),
    },
    sample.paper
  );
  assert.equal(
    withAudio.audioUrl,
    'https://proj.supabase.co/storage/v1/object/public/reel-audio/demo.mp3'
  );
  assert.equal(withAudio.audioDurationSec, 184.52);
  assert.equal(withAudio.audioModel, 'gemini-3.8-flash-lite-tts');
  assert.equal(withAudio.sceneTimings?.length, sample.reel.scenes.length);

  const badUrl = sanitizeReelForFirestore(
    {
      ...sample.reel,
      audioUrl: 'javascript:alert(1)',
    },
    sample.paper
  );
  assert.equal(badUrl.audioUrl, undefined);
  assert.equal(normalizeSceneTimings([{ sceneId: '', startSec: 0, endSec: 5 }]), undefined);
});
