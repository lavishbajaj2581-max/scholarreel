export type GeminiQuotaKind = 'daily' | 'minute' | 'none';

export interface FriendlyQuotaPayload {
  status: number;
  quotaExceeded: boolean;
  quotaType: GeminiQuotaKind;
  code: string;
  error: string;
}

export function classifyGeminiQuotaError(errOrMsg: unknown): GeminiQuotaKind {
  const msg =
    errOrMsg instanceof Error
      ? errOrMsg.message
      : typeof errOrMsg === 'string'
        ? errOrMsg
        : JSON.stringify(errOrMsg ?? '');

  if (/OpenAlex|arXiv|Europe\s*PMC/i.test(msg)) {
    return 'none';
  }

  if (
    /PerDay|RequestsPerDay|GenerateRequestsPerDay|daily\s+quota|daily\s+limit|limit:\s*0/i.test(
      msg
    )
  ) {
    return 'daily';
  }

  const status =
    errOrMsg && typeof errOrMsg === 'object'
      ? (errOrMsg as { status?: number }).status
      : undefined;

  if (
    status === 429 ||
    /\b429\b|RESOURCE_EXHAUSTED|rate[- ]?limit|per[- ]?minute|quota\s+exceeded/i.test(msg)
  ) {
    return 'minute';
  }

  return 'none';
}

export function buildFriendlyQuotaResponse(
  context: 'scout' | 'generate' | 'chat' | 'tts',
  errOrMsg: unknown
): FriendlyQuotaPayload {
  const kind = classifyGeminiQuotaError(errOrMsg);
  const actionLabel =
    context === 'scout'
      ? 'paper scouting'
      : context === 'generate'
        ? 'reel synthesis'
        : context === 'tts'
          ? 'Gemini voiceover audio'
          : 'Paper Q&A';

  if (kind === 'daily') {
    return {
      status: 429,
      quotaExceeded: true,
      quotaType: 'daily',
      code: 'DAILY_QUOTA_EXCEEDED',
      error: `Gemini Free Tier daily quota for ${actionLabel} has been reached for today. Daily quotas reset automatically at midnight Pacific Time—all existing reels with saved audio and silent visual reading mode remain available in the meantime.`,
    };
  }

  return {
    status: 429,
    quotaExceeded: true,
    quotaType: 'minute',
    code: 'RESOURCE_EXHAUSTED',
    error: `Gemini Free Tier rate limit reached for ${actionLabel}. Please wait 15–30 seconds and try again.`,
  };
}

export function isQuotaMessage(message: string | null | undefined): boolean {
  if (!message) return false;
  return /quota|rate limit|free tier|midnight pacific|resource_exhausted|\b429\b/i.test(message);
}

/**
 * Normalizes any thrown client Error or raw API error message into clear, friendly user copy.
 */
export function formatFriendlyAiError(
  errOrMsg: unknown,
  fallback = 'Something went wrong while contacting the research assistant. Please try again.'
): string {
  const raw =
    errOrMsg instanceof Error
      ? errOrMsg.message
      : typeof errOrMsg === 'string'
        ? errOrMsg
        : '';

  if (!raw.trim()) return fallback;

  if (/GEMINI_API_KEY is not configured/i.test(raw)) {
    return 'Gemini API key is not configured on the server yet. Add GEMINI_API_KEY in Workspace Secrets to enable live AI generation.';
  }

  const quotaKind = classifyGeminiQuotaError(raw);
  if (quotaKind === 'daily') {
    return 'Gemini Free Tier daily quota reached for today. Daily quotas reset automatically at midnight Pacific Time—you can still browse, search, and play all published reels.';
  }
  if (quotaKind === 'minute' || isQuotaMessage(raw)) {
    if (/midnight pacific/i.test(raw) || /1 reel per hour/i.test(raw)) {
      return raw;
    }
    return 'Gemini Free Tier is temporarily busy (rate or daily quota reached). Please wait a moment or try again after midnight Pacific Time if daily quota is full.';
  }

  return raw;
}
