import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractBearerToken,
  isVerifiedSignedInUser,
  verifyFirebaseIdToken,
} from './authVerify.ts';

function fakeJwtWithProvider(provider: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: 'user-123',
      firebase: { sign_in_provider: provider },
    })
  ).toString('base64url');
  return `${header}.${payload}.signature-placeholder-bytes`;
}

test('extractBearerToken validates Bearer prefix and minimum length', () => {
  assert.equal(extractBearerToken(undefined), null);
  assert.equal(extractBearerToken(''), null);
  assert.equal(extractBearerToken('Basic abcdefghijklmnopqrstuvwx'), null);
  assert.equal(extractBearerToken('Bearer short'), null);
  const token = 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.validtokenpayload.sig';
  assert.equal(extractBearerToken(`Bearer ${token}`), token);
  assert.equal(extractBearerToken([`bearer ${token}`]), token);
});

test('isVerifiedSignedInUser rejects guests and anonymous Firebase users', () => {
  assert.equal(isVerifiedSignedInUser(null), false);
  assert.equal(isVerifiedSignedInUser(undefined), false);
  assert.equal(isVerifiedSignedInUser({ uid: '', isAnonymous: false }), false);
  assert.equal(isVerifiedSignedInUser({ uid: 'anon-1', isAnonymous: true }), false);
  assert.equal(isVerifiedSignedInUser({ uid: 'real-user-1', isAnonymous: false }), true);
});

test('verifyFirebaseIdToken resolves valid Google/Email users and rejects invalid or anonymous tokens', async () => {
  const googleToken = fakeJwtWithProvider('google.com');
  const validFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        users: [
          {
            localId: 'uid-google-1',
            email: 'scholar@example.edu',
            providerUserInfo: [{ providerId: 'google.com' }],
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  const okResult = await verifyFirebaseIdToken(googleToken, 'web-api-key', validFetch);
  assert.equal(okResult.ok, true);
  if (okResult.ok) {
    assert.equal(okResult.user.uid, 'uid-google-1');
    assert.equal(okResult.user.email, 'scholar@example.edu');
    assert.equal(okResult.user.signInProvider, 'google.com');
  }

  // Non-200 lookup -> 401
  const failFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ error: { message: 'INVALID_ID_TOKEN' } }), { status: 400 });
  const badResult = await verifyFirebaseIdToken(googleToken, 'web-api-key', failFetch);
  assert.deepEqual(badResult, {
    ok: false,
    status: 401,
    error: 'Sign in required to generate reels.',
  });

  // Empty users array -> 401
  const emptyFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ users: [] }), { status: 200 });
  const emptyResult = await verifyFirebaseIdToken(googleToken, 'web-api-key', emptyFetch);
  assert.deepEqual(emptyResult, {
    ok: false,
    status: 401,
    error: 'Sign in required to generate reels.',
  });

  // Anonymous token -> 401
  const anonToken = fakeJwtWithProvider('anonymous');
  const anonFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ users: [{ localId: 'anon-99', providerUserInfo: [] }] }), {
      status: 200,
    });
  const anonResult = await verifyFirebaseIdToken(anonToken, 'web-api-key', anonFetch);
  assert.equal(anonResult.ok, false);
  if (!anonResult.ok) {
    assert.equal(anonResult.status, 401);
  }

  // Missing API key -> 500
  const noKeyResult = await verifyFirebaseIdToken(googleToken, '', validFetch);
  assert.equal(noKeyResult.ok, false);
  if (!noKeyResult.ok) {
    assert.equal(noKeyResult.status, 500);
  }
});
