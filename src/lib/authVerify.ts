export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  signInProvider?: string;
}

export type AuthVerifyResult =
  | { ok: true; user: VerifiedFirebaseUser }
  | { ok: false; status: 401 | 500; error: string };

/**
 * Extracts a raw Bearer token from an Authorization HTTP header.
 * Returns null if missing, malformed, or empty.
 */
export function extractBearerToken(authHeader: string | string[] | undefined | null): string | null {
  const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (typeof raw !== 'string') return null;
  const match = raw.match(/^Bearer\s+(\S+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length >= 20 ? token : null;
}

/**
 * Checks if a Firebase user object represents a signed-in, non-anonymous user.
 */
export function isVerifiedSignedInUser(
  user: { uid?: string | null; isAnonymous?: boolean } | null | undefined
): boolean {
  return Boolean(
    user && typeof user.uid === 'string' && user.uid.trim().length > 0 && !user.isAnonymous
  );
}

/**
 * Decodes a JWT payload segment without verifying signature (ONLY call after
 * Firebase Identity Toolkit `accounts:lookup` has verified the token).
 */
function decodeJwtSignInProvider(token: string): string | undefined {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return undefined;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded =
      typeof Buffer !== 'undefined'
        ? Buffer.from(padded, 'base64').toString('utf8')
        : atob(padded);
    const json = JSON.parse(decoded) as {
      firebase?: { sign_in_provider?: string };
    };
    return json.firebase?.sign_in_provider;
  } catch {
    return undefined;
  }
}

interface FirebaseLookupResponse {
  users?: Array<{
    localId?: string;
    email?: string;
    displayName?: string;
    providerUserInfo?: Array<{ providerId?: string }>;
  }>;
  error?: { message?: string };
}

/**
 * Verifies a Firebase ID token via the Firebase Auth REST `accounts:lookup` endpoint.
 * Starter-tier safe: requires NO Firebase Admin SDK or IAM service account.
 */
export async function verifyFirebaseIdToken(
  token: string,
  firebaseWebApiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<AuthVerifyResult> {
  if (!token || typeof token !== 'string') {
    return { ok: false, status: 401, error: 'Sign in required to generate reels.' };
  }
  const cleanKey = (firebaseWebApiKey || '').trim();
  if (!cleanKey) {
    return {
      ok: false,
      status: 500,
      error: 'Firebase Web API key is not configured on the server.',
    };
  }

  try {
    const url = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cleanKey)}`;
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      return { ok: false, status: 401, error: 'Sign in required to generate reels.' };
    }

    const data = (await response.json()) as FirebaseLookupResponse;
    const firstUser = Array.isArray(data.users) ? data.users[0] : undefined;
    if (!firstUser || !firstUser.localId) {
      return { ok: false, status: 401, error: 'Sign in required to generate reels.' };
    }

    const signInProvider = decodeJwtSignInProvider(token);
    const hasProviderInfo =
      Array.isArray(firstUser.providerUserInfo) && firstUser.providerUserInfo.length > 0;

    // Reject anonymous accounts
    if (signInProvider === 'anonymous' || (!firstUser.email && !hasProviderInfo)) {
      return {
        ok: false,
        status: 401,
        error: 'Create an account or sign in with Google or Email to generate reels.',
      };
    }

    return {
      ok: true,
      user: {
        uid: firstUser.localId,
        email: firstUser.email,
        signInProvider: signInProvider ?? firstUser.providerUserInfo?.[0]?.providerId,
      },
    };
  } catch {
    return { ok: false, status: 401, error: 'Sign in required to generate reels.' };
  }
}
