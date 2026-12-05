import { createPublicKey, verify as verifySignature } from 'node:crypto';

// Firebase ID token verification, ported from api/lib/token.js so this service
// needs no auth dependency. Same rules, same cache shape.

const JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const DEFAULT_TTL_MS = 60 * 60 * 1000;
const CLOCK_SKEW_SECS = 60;

let keyCache = { keys: {}, expiresAt: 0 };
let inFlight = null;

// Local development only, and only when explicitly switched on. Mirrors
// api/lib/player.js: never set DROP_DEV_AUTH in production.
export const DEV_AUTH_FLAG = 'DROP_DEV_AUTH';

export async function userFromRequest(request, env) {
  const header = String(request.headers.authorization || '');
  if (!header.startsWith('Bearer ')) return null;
  return userFromToken(header.slice(7).trim(), env);
}

export async function userFromToken(token, env) {
  if (!token) return null;

  if (env[DEV_AUTH_FLAG] === '1' && token.startsWith('dev:')) {
    const handle = (token.slice(4).trim().slice(0, 24) || 'guest').toLowerCase();
    return { uid: `dev:${handle}` };
  }

  const projectId = env.FIREBASE_PROJECT_ID;
  if (!projectId) return null;

  const parts = String(token).split('.');
  if (parts.length !== 3) return null;

  let header;
  let payload;
  try {
    header = JSON.parse(b64urlDecode(parts[0]));
    payload = JSON.parse(b64urlDecode(parts[1]));
  } catch {
    return null;
  }

  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string') return null;

  const now = Math.floor(Date.now() / 1000);
  if (typeof payload?.exp !== 'number' || payload.exp <= now) return null;
  if (typeof payload?.iat !== 'number' || payload.iat > now + CLOCK_SKEW_SECS) return null;
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.sub !== 'string' || !payload.sub) return null;

  const jwk = await getKey(header.kid);
  if (!jwk) return null;

  let key;
  try {
    key = createPublicKey({ key: jwk, format: 'jwk' });
  } catch {
    return null;
  }

  const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
  let signature;
  try {
    signature = b64urlToBuffer(parts[2]);
  } catch {
    return null;
  }

  let valid = false;
  try {
    valid = verifySignature('RSA-SHA256', signed, key, signature);
  } catch {
    return null;
  }
  if (!valid) return null;

  return { uid: payload.sub };
}

async function getKey(kid) {
  if (keyCache.keys[kid] && keyCache.expiresAt > Date.now()) return keyCache.keys[kid];
  await refreshKeys();
  return keyCache.keys[kid] || null;
}

async function refreshKeys() {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const res = await fetch(JWK_URL, { headers: { 'cache-control': 'max-age=3600' } });
    if (!res.ok) return;
    const body = await res.json();
    const keys = {};
    for (const jwk of body.keys || []) {
      if (jwk && typeof jwk.kid === 'string') keys[jwk.kid] = jwk;
    }
    let ttlMs = DEFAULT_TTL_MS;
    const maxAge = String(res.headers.get('cache-control') || '').match(/max-age=(\d+)/i);
    if (maxAge) {
      const secs = parseInt(maxAge[1], 10);
      if (Number.isFinite(secs) && secs > 0) ttlMs = Math.min(Math.max(secs, 60) * 1000, DEFAULT_TTL_MS);
    }
    keyCache = { keys, expiresAt: Date.now() + ttlMs };
  })()
    .catch(() => {})
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

function b64urlToBuffer(str) {
  const normalized = String(str).replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized + '='.repeat((4 - (normalized.length % 4)) % 4), 'base64');
}

function b64urlDecode(str) {
  return b64urlToBuffer(str).toString('utf8');
}
