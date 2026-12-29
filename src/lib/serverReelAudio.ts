import { GoogleGenAI } from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Mp3Encoder } from '@breezystack/lamejs';
import type { ReelScene, ReelSceneTiming } from '../types/scholar.ts';
import {
  REEL_AUDIO_BITRATE_KBPS,
  REEL_AUDIO_SAMPLE_RATE,
  buildFullReelNarrationScript,
  computeProportionalSceneTimings,
  extractPcm16FromAudioBuffer,
  sanitizeAudioSlug,
} from './reelAudio.ts';
import { classifyGeminiQuotaError } from './aiErrors.ts';

export interface FullReelAudioResult {
  audioUrl: string;
  cached: boolean;
  audioDurationSec?: number;
  audioModel?: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
  sceneTimings?: ReelSceneTiming[];
  audioBase64?: string;
  audioMimeType?: 'audio/mpeg';
}

export class ReelAudioError extends Error {
  status: number;
  code: string;
  retryable: boolean;

  constructor(message: string, status = 500, code = 'REEL_AUDIO_ERROR', retryable = false) {
    super(message);
    this.name = 'ReelAudioError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

const PRIMARY_TTS_MODEL = 'gemini-3.8-flash-lite-tts' as const;
const FALLBACK_TTS_MODEL = 'gemini-3.8-flash-tts' as const;
const TTS_ATTEMPT_TIMEOUT_MS = 90_000;
const HEAD_CHECK_TIMEOUT_MS = 5_000;

let cachedSupabaseClient: { url: string; key: string; client: SupabaseClient } | null = null;
let cachedAudioAi: { key: string; client: GoogleGenAI } | null = null;
const inflightAudioBySlug = new Map<string, Promise<FullReelAudioResult>>();

export function getSupabaseAudioConfig(): {
  supabaseUrl: string;
  supabaseSecretKey: string;
  bucket: string;
} {
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const supabaseSecretKey = (process.env.SUPABASE_SECRET_KEY || '').trim();
  const rawBucket = (process.env.SUPABASE_AUDIO_BUCKET || 'reel-audio').trim();
  const bucket = rawBucket.replace(/[^a-zA-Z0-9._-]/g, '') || 'reel-audio';
  return { supabaseUrl, supabaseSecretKey, bucket };
}

function getSupabaseClient(): SupabaseClient {
  const { supabaseUrl, supabaseSecretKey } = getSupabaseAudioConfig();
  if (!supabaseUrl || !supabaseSecretKey) {
    throw new ReelAudioError(
      'Supabase Storage is not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY in Settings > Secrets.',
      503,
      'SUPABASE_NOT_CONFIGURED',
      false
    );
  }
  if (
    cachedSupabaseClient &&
    cachedSupabaseClient.url === supabaseUrl &&
    cachedSupabaseClient.key === supabaseSecretKey
  ) {
    return cachedSupabaseClient.client;
  }
  const client = createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  cachedSupabaseClient = { url: supabaseUrl, key: supabaseSecretKey, client };
  return client;
}

function getAudioAiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new ReelAudioError(
      'GEMINI_API_KEY is not configured in the server environment.',
      503,
      'GEMINI_NOT_CONFIGURED',
      false
    );
  }
  if (cachedAudioAi && cachedAudioAi.key === apiKey) {
    return cachedAudioAi.client;
  }
  // Gemini TTS requires v1beta (@google/genai >= 3.0 defaults to v1).
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedAudioAi = { key: apiKey, client };
  return client;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Encodes 24kHz 16-bit mono PCM samples into a compact mono 48kbps MP3 Buffer
 * using pure-JS @breezystack/lamejs (no system ffmpeg binary required).
 */
export function encodePcm16ToMp3Buffer(
  samples: Int16Array,
  sampleRate = REEL_AUDIO_SAMPLE_RATE,
  kbps = REEL_AUDIO_BITRATE_KBPS
): Buffer {
  if (samples.length === 0) {
    throw new ReelAudioError('Cannot encode empty PCM audio buffer.', 502, 'EMPTY_AUDIO', false);
  }
  const encoder = new Mp3Encoder(1, sampleRate, kbps);
  const blockSize = 1152;
  const chunks: Buffer[] = [];

  for (let i = 0; i < samples.length; i += blockSize) {
    const slice = samples.subarray(i, i + blockSize);
    const mp3buf = encoder.encodeBuffer(slice);
    if (mp3buf && mp3buf.length > 0) {
      chunks.push(Buffer.from(mp3buf));
    }
  }

  const tail = encoder.flush();
  if (tail && tail.length > 0) {
    chunks.push(Buffer.from(tail));
  }

  const combined = Buffer.concat(chunks);
  if (combined.length === 0) {
    throw new ReelAudioError('MP3 encoder produced empty output.', 502, 'EMPTY_MP3', false);
  }
  return combined;
}

export function buildSupabasePublicAudioUrl(doiSlug: string): {
  safeSlug: string;
  bucket: string;
  publicUrl: string;
} {
  const safeSlug = sanitizeAudioSlug(doiSlug);
  if (!safeSlug) {
    throw new ReelAudioError('Invalid doiSlug for audio storage.', 400, 'INVALID_SLUG', false);
  }
  const { supabaseUrl, bucket } = getSupabaseAudioConfig();
  if (!supabaseUrl) {
    throw new ReelAudioError(
      'Supabase Storage is not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY in Settings > Secrets.',
      503,
      'SUPABASE_NOT_CONFIGURED',
      false
    );
  }
  const publicUrl = `${supabaseUrl}/storage/v1/object/public/${bucket}/${encodeURIComponent(safeSlug)}.mp3`;
  return { safeSlug, bucket, publicUrl };
}

async function checkPublicAudioExists(publicUrl: string): Promise<boolean> {
  try {
    const res = await fetch(publicUrl, {
      method: 'HEAD',
      signal: AbortSignal.timeout(HEAD_CHECK_TIMEOUT_MS),
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

async function callGeminiSingleTrackTts(
  client: GoogleGenAI,
  model: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts',
  script: string
): Promise<{ data: string; mimeType: string }> {
  const interaction = await withTimeout(
    client.interactions.create({
      model,
      input: [
        {
          type: 'text',
          text: script,
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Clear, engaging, well-paced science communicator narrating a research reel',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'en-US',
            voice: 'Kore',
          },
        ],
      },
      stream: false,
      store: false,
    }),
    TTS_ATTEMPT_TIMEOUT_MS,
    model
  );

  const output = interaction.output_audio;
  if (!output?.data) {
    throw new Error(`${model} returned empty audio output.`);
  }
  return {
    data: output.data,
    mimeType: output.mime_type || 'audio/wav',
  };
}

/**
 * Generates ONE continuous Gemini TTS MP3 track for an entire reel, uploads it to Supabase Storage,
 * and caches/deduplicates concurrent requests per doiSlug.
 */
export async function synthesizeAndStoreFullReelAudio(
  doiSlug: string,
  scenes: ReadonlyArray<Pick<ReelScene, 'id' | 'narration'>>,
  options?: { waitForUpload?: boolean; includeAudioData?: boolean }
): Promise<FullReelAudioResult> {
  const waitForUpload = options?.waitForUpload ?? true;
  const includeAudioData = options?.includeAudioData ?? false;
  const { safeSlug, bucket, publicUrl } = buildSupabasePublicAudioUrl(doiSlug);

  if (!Array.isArray(scenes) || scenes.length === 0) {
    throw new ReelAudioError('At least one scene with narration is required.', 400, 'EMPTY_SCENES', false);
  }

  // 1. Fast HEAD check against global Supabase Storage URL — zero Gemini calls on cache hit.
  if (await checkPublicAudioExists(publicUrl)) {
    return { audioUrl: publicUrl, cached: true };
  }

  // 2. Deduplicate concurrent synthesis calls for the exact same doiSlug.
  const existingInflight = inflightAudioBySlug.get(safeSlug);
  if (existingInflight) {
    return existingInflight;
  }

  const task = (async (): Promise<FullReelAudioResult> => {
    const script = buildFullReelNarrationScript(scenes);
    if (!script) {
      throw new ReelAudioError('Scenes contain no narration text to synthesize.', 400, 'EMPTY_NARRATION', false);
    }

    // Validate credentials before making upstream calls.
    const supabase = getSupabaseClient();
    const audioClient = getAudioAiClient();

    // 3. Call gemini-3.8-flash-lite-tts once; on 429 or failure retry once with gemini-3.8-flash-tts.
    let audioModel: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts' = PRIMARY_TTS_MODEL;
    let synthesized: { data: string; mimeType: string };
    try {
      synthesized = await callGeminiSingleTrackTts(audioClient, PRIMARY_TTS_MODEL, script);
    } catch (primaryErr) {
      console.warn(
        `[ReelAudio] Primary model ${PRIMARY_TTS_MODEL} failed for ${safeSlug}; retrying once with ${FALLBACK_TTS_MODEL}:`,
        primaryErr instanceof Error ? primaryErr.message : primaryErr
      );
      audioModel = FALLBACK_TTS_MODEL;
      try {
        synthesized = await callGeminiSingleTrackTts(audioClient, FALLBACK_TTS_MODEL, script);
      } catch (fallbackErr) {
        const quotaKind = classifyGeminiQuotaError(fallbackErr);
        if (quotaKind !== 'none') {
          throw new ReelAudioError(
            quotaKind === 'daily'
              ? 'Studio audio daily quota reached for today. Watch in silent reading mode or retry after quota resets.'
              : 'Studio audio is temporarily rate-limited. Please retry in a few seconds.',
            429,
            quotaKind === 'daily' ? 'DAILY_QUOTA_EXCEEDED' : 'RESOURCE_EXHAUSTED',
            true
          );
        }
        const msg = fallbackErr instanceof Error ? fallbackErr.message : 'TTS generation failed.';
        throw new ReelAudioError(msg, 502, 'TTS_FAILED', true);
      }
    }

    // 4. Strip WAV header (if present) and encode 24kHz 16-bit mono PCM -> 48kbps MP3 Buffer.
    const rawAudioBuffer = Buffer.from(synthesized.data, 'base64');
    const pcmSamples = extractPcm16FromAudioBuffer(rawAudioBuffer, synthesized.mimeType);
    if (pcmSamples.length === 0) {
      throw new ReelAudioError('Synthesized audio contained no PCM samples.', 502, 'EMPTY_PCM', true);
    }

    const mp3Buffer = encodePcm16ToMp3Buffer(
      pcmSamples,
      REEL_AUDIO_SAMPLE_RATE,
      REEL_AUDIO_BITRATE_KBPS
    );
    const audioDurationSec = Number((pcmSamples.length / REEL_AUDIO_SAMPLE_RATE).toFixed(2));

    // 5. Compute proportional scene timings from narration word counts.
    const sceneTimings = computeProportionalSceneTimings(scenes, audioDurationSec);

    // 6. Upload compact MP3 globally to Supabase Storage with 1-year immutable cache header.
    const uploadTask = supabase.storage
      .from(bucket)
      .upload(`${safeSlug}.mp3`, mp3Buffer, {
        contentType: 'audio/mpeg',
        cacheControl: '31536000',
        upsert: true,
      })
      .then(({ error: uploadError }) => {
        if (uploadError) {
          throw new ReelAudioError(
            `Failed to upload reel MP3 to Supabase Storage: ${uploadError.message}`,
            502,
            'SUPABASE_UPLOAD_FAILED',
            true
          );
        }
      });

    if (waitForUpload) {
      await uploadTask;
    } else {
      void uploadTask.catch((bgErr) => {
        console.warn(
          `[ReelAudio] Background Supabase upload failed for ${safeSlug}:`,
          bgErr instanceof Error ? bgErr.message : bgErr
        );
      });
    }

    return {
      audioUrl: publicUrl,
      audioDurationSec,
      audioModel,
      sceneTimings,
      cached: false,
      ...(includeAudioData
        ? {
            audioBase64: mp3Buffer.toString('base64'),
            audioMimeType: 'audio/mpeg' as const,
          }
        : {}),
    };
  })();

  inflightAudioBySlug.set(safeSlug, task);
  try {
    return await task;
  } finally {
    inflightAudioBySlug.delete(safeSlug);
  }
}
