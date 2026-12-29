import type { ReelChapter, ReelScene, ReelSceneTiming } from '../types/scholar.ts';

export const REEL_AUDIO_SAMPLE_RATE = 24000;
export const REEL_AUDIO_BITRATE_KBPS = 48;
export const REEL_AUDIO_PAUSE_MARKER = ' <short pause> ';

/**
 * Normalizes a DOI or reel identifier into a strictly flat, storage-safe slug
 * (lowercase alphanumeric + hyphens, no slashes or path traversal sequences).
 */
export function sanitizeAudioSlug(raw: string): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 140);
  if (!cleaned || cleaned.includes('..')) return '';
  return cleaned;
}

export function isValidPublicAudioUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function countNarrationWords(text: string | undefined): number {
  if (typeof text !== 'string') return 0;
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length;
}

/**
 * Joins all scene narration scripts into one single prompt separated by " <short pause> "
 * so an entire 3-5 minute reel uses 1 Gemini TTS API call instead of 8-10.
 */
export function buildFullReelNarrationScript(
  scenes: ReadonlyArray<{ narration?: string }>
): string {
  return scenes
    .map((s) => (typeof s.narration === 'string' ? s.narration.trim() : ''))
    .filter(Boolean)
    .join(REEL_AUDIO_PAUSE_MARKER);
}

/**
 * Extracts 16-bit signed mono PCM samples from either a WAV buffer (stripping the RIFF/WAVE header)
 * or raw headerless L16 PCM bytes returned by Gemini TTS.
 */
export function extractPcm16FromAudioBuffer(
  input: Buffer | Uint8Array,
  mimeType = ''
): Int16Array {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const wantsWav = /wav/i.test(mimeType);
  const hasRiffHeader =
    buf.length >= 44 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WAVE';

  let dataOffset = 0;
  let dataLength = buf.length;

  if (wantsWav || hasRiffHeader) {
    if (hasRiffHeader) {
      // Walk RIFF subchunks to handle standard 44-byte headers as well as extended headers safely.
      let offset = 12;
      let foundData = false;
      while (offset + 8 <= buf.length) {
        const chunkId = buf.toString('ascii', offset, offset + 4);
        const chunkSize = buf.readUInt32LE(offset + 4);
        const payloadStart = offset + 8;
        if (chunkId === 'data') {
          dataOffset = payloadStart;
          dataLength = Math.min(chunkSize, Math.max(0, buf.length - payloadStart));
          foundData = true;
          break;
        }
        offset = payloadStart + chunkSize + (chunkSize % 2);
      }
      if (!foundData) {
        dataOffset = 44;
        dataLength = Math.max(0, buf.length - 44);
      }
    } else {
      dataOffset = Math.min(44, buf.length);
      dataLength = Math.max(0, buf.length - dataOffset);
    }
  }

  // Ensure even byte count for 16-bit little-endian PCM samples
  const evenLength = dataLength - (dataLength % 2);
  const sampleCount = evenLength / 2;
  const samples = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    samples[i] = buf.readInt16LE(dataOffset + i * 2);
  }
  return samples;
}

/**
 * Validates and normalizes persisted sceneTimings entries from Firestore or API responses.
 */
export function normalizeSceneTimings(raw: unknown): ReelSceneTiming[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: ReelSceneTiming[] = [];
  for (const entry of raw.slice(0, 40)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const sceneId = typeof obj.sceneId === 'string' ? obj.sceneId.trim().slice(0, 80) : '';
    const startSec = Number(obj.startSec);
    const endSec = Number(obj.endSec);
    if (
      !sceneId ||
      !Number.isFinite(startSec) ||
      !Number.isFinite(endSec) ||
      startSec < 0 ||
      endSec < startSec
    ) {
      continue;
    }
    out.push({
      sceneId,
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
    });
  }
  return out.length > 0 ? out : undefined;
}

/**
 * Computes proportional scene timings across `audioDurationSec` based on each scene's word count.
 * Guarantees monotonic contiguous ranges starting at 0 and ending at `audioDurationSec`.
 */
export function computeProportionalSceneTimings(
  scenes: ReadonlyArray<{ id: string; narration?: string }>,
  audioDurationSec: number
): ReelSceneTiming[] {
  if (scenes.length === 0) return [];
  const safeTotal = Math.max(0.1, Number.isFinite(audioDurationSec) ? audioDurationSec : 0.1);
  const weights = scenes.map((s) => Math.max(1, countNarrationWords(s.narration)));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  const timings: ReelSceneTiming[] = [];
  let cursor = 0;

  for (let i = 0; i < scenes.length; i++) {
    const startSec = Number(cursor.toFixed(2));
    const isLast = i === scenes.length - 1;
    const slice = (weights[i] / totalWeight) * safeTotal;
    cursor = isLast ? safeTotal : cursor + slice;
    const endSec = Number(Math.max(startSec, isLast ? safeTotal : cursor).toFixed(2));
    timings.push({
      sceneId: scenes[i].id,
      startSec,
      endSec,
    });
  }

  return timings;
}

/**
 * Returns the effective scene timings for an audio track:
 * uses validated `sceneTimings` matching the reel's scenes when present,
 * otherwise falls back to proportional word-count slices scaled to `audioDurationSec`.
 */
export function resolveEffectiveSceneTimings(
  scenes: ReadonlyArray<Pick<ReelScene, 'id' | 'narration' | 'durationSec'>>,
  sceneTimings: ReadonlyArray<ReelSceneTiming> | undefined,
  audioDurationSec: number
): ReelSceneTiming[] {
  if (scenes.length === 0) return [];
  if (sceneTimings && sceneTimings.length === scenes.length) {
    const lastEnd = sceneTimings[sceneTimings.length - 1]?.endSec ?? 0;
    const validOrder = sceneTimings.every(
      (t, idx) =>
        Number.isFinite(t.startSec) &&
        Number.isFinite(t.endSec) &&
        t.endSec >= t.startSec &&
        (idx === 0 || t.startSec >= sceneTimings[idx - 1].startSec)
    );
    if (validOrder && lastEnd > 0) {
      // If the real <audio>.duration differs noticeably from stored endSec, gently scale to keep sync exact
      if (Number.isFinite(audioDurationSec) && audioDurationSec > 0.5) {
        const drift = Math.abs(audioDurationSec - lastEnd) / audioDurationSec;
        if (drift > 0.05) {
          const factor = audioDurationSec / lastEnd;
          return sceneTimings.map((t, idx) => ({
            sceneId: t.sceneId,
            startSec: Number((t.startSec * factor).toFixed(2)),
            endSec: Number(
              (idx === sceneTimings.length - 1 ? audioDurationSec : t.endSec * factor).toFixed(2)
            ),
          }));
        }
      }
      return sceneTimings.map((t) => ({ ...t }));
    }
  }
  const fallbackDur =
    Number.isFinite(audioDurationSec) && audioDurationSec > 0
      ? audioDurationSec
      : scenes.reduce((sum, s) => sum + Math.max(1, s.durationSec), 0);
  return computeProportionalSceneTimings(scenes, fallbackDur);
}

/**
 * Resolves active scene index, intra-scene progress percentage, and storyboard elapsed second
 * directly from the single `<audio>` element's `currentTime`.
 */
export function resolveSceneFromAudioTime(params: {
  scenes: ReadonlyArray<Pick<ReelScene, 'id' | 'narration' | 'durationSec'>>;
  sceneTimings?: ReadonlyArray<ReelSceneTiming>;
  currentTime: number;
  audioDuration: number;
}): {
  sceneIndex: number;
  sceneProgressPct: number;
  storyboardElapsedSec: number;
} {
  const { scenes, sceneTimings, currentTime, audioDuration } = params;
  if (scenes.length === 0) {
    return { sceneIndex: 0, sceneProgressPct: 0, storyboardElapsedSec: 0 };
  }

  const effective = resolveEffectiveSceneTimings(scenes, sceneTimings, audioDuration);
  const lastEnd = effective[effective.length - 1]?.endSec ?? 1;
  const clamped = Math.max(0, Math.min(currentTime, lastEnd));

  let sceneIndex = effective.length - 1;
  for (let i = 0; i < effective.length; i++) {
    const t = effective[i];
    if (clamped < t.endSec || i === effective.length - 1) {
      sceneIndex = i;
      break;
    }
  }

  const activeTiming = effective[sceneIndex];
  const span = Math.max(0.1, activeTiming.endSec - activeTiming.startSec);
  const sceneProgressPct = Math.min(
    100,
    Math.max(0, ((clamped - activeTiming.startSec) / span) * 100)
  );

  let storyboardStart = 0;
  for (let i = 0; i < sceneIndex; i++) {
    storyboardStart += Math.max(1, scenes[i].durationSec);
  }
  const storyboardDur = Math.max(1, scenes[sceneIndex].durationSec);
  const storyboardElapsedSec = storyboardStart + (sceneProgressPct / 100) * storyboardDur;

  return {
    sceneIndex,
    sceneProgressPct,
    storyboardElapsedSec,
  };
}

/**
 * Maps any storyboard timestamp (e.g. from clicking a chapter pill, glossary term, or scene arrow)
 * to the exact `audio.currentTime` second on the single MP3 track.
 */
export function mapStoryboardSecToAudioSec(params: {
  scenes: ReadonlyArray<Pick<ReelScene, 'id' | 'narration' | 'durationSec'>>;
  sceneTimings?: ReadonlyArray<ReelSceneTiming>;
  storyboardSec: number;
  audioDuration: number;
}): number {
  const { scenes, sceneTimings, storyboardSec, audioDuration } = params;
  if (scenes.length === 0) return 0;
  const effective = resolveEffectiveSceneTimings(scenes, sceneTimings, audioDuration);
  const totalStoryboard = scenes.reduce((sum, s) => sum + Math.max(1, s.durationSec), 0);
  const clamped = Math.max(0, Math.min(storyboardSec, totalStoryboard));

  let cursor = 0;
  for (let i = 0; i < scenes.length; i++) {
    const dur = Math.max(1, scenes[i].durationSec);
    if (clamped < cursor + dur || i === scenes.length - 1) {
      const ratio = Math.min(1, Math.max(0, (clamped - cursor) / dur));
      const t = effective[i];
      const span = Math.max(0, t.endSec - t.startSec);
      return Number(Math.max(0, t.startSec + ratio * span).toFixed(2));
    }
    cursor += dur;
  }
  return 0;
}

/**
 * Computes the exact audio start second when a user clicks a chapter pill.
 */
export function getChapterAudioStartSec(params: {
  chapter: Pick<ReelChapter, 'startSec'>;
  scenes: ReadonlyArray<Pick<ReelScene, 'id' | 'narration' | 'durationSec'>>;
  sceneTimings?: ReadonlyArray<ReelSceneTiming>;
  audioDuration: number;
}): number {
  return mapStoryboardSecToAudioSec({
    scenes: params.scenes,
    sceneTimings: params.sceneTimings,
    storyboardSec: params.chapter.startSec,
    audioDuration: params.audioDuration,
  });
}
