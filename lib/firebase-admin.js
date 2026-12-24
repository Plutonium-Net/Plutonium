/*
 * Service-account access to Firebase Realtime Database for server-side caches.
 * Uses the FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY service account to mint
 * a Google OAuth access token, so the Worker reads and writes RTDB regardless
 * of the client security rules.
 */
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email';
const TOKEN_MARGIN_MS = 60 * 1000;

let tokenCache = { token: '', expiresAt: 0 };
let tokenInFlight = null;

function cleanSecret(value) {
  let text = String(value || '').trim();
  if (text.startsWith('{')) {
    try {
      const json = JSON.parse(text);
      if (json && typeof json.private_key === 'string') text = json.private_key;
    } catch (_) {}
  }
  return text.replace(/^["']+/, '').replace(/["']+$/, '').trim();
}

function derWrap(tag, content) {
  const len = content.length;
  const bytes = [];
  let n = len;
  do {
    bytes.unshift(n & 0xff);
    n >>= 8;
  } while (n > 0);
  const header = len < 128 ? [tag, len] : [tag, 0x80 | bytes.length, ...bytes];
  return Uint8Array.from([...header, ...content]);
}

function privateKeyDer(env) {
  const pem = cleanSecret(env.FIREBASE_PRIVATE_KEY).replace(/\\n/g, '\n').replace(/\r/g, '');
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  if (!body) throw new Error('FIREBASE_PRIVATE_KEY is empty');
  const der = Uint8Array.from(atob(body), (ch) => ch.charCodeAt(0));
  const headerBytes = der[1] < 0x80 ? 2 : 2 + (der[1] & 0x7f);
  const isPkcs8 =
    der[headerBytes] === 0x02 &&
    der[headerBytes + 1] === 0x01 &&
    der[headerBytes + 2] === 0x00 &&
    der[headerBytes + 3] === 0x30;
  if (isPkcs8) return der;
  const algorithm = Uint8Array.from([
    0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
  ]);
  return derWrap(0x30, Uint8Array.from([0x02, 0x01, 0x00, ...algorithm, ...derWrap(0x04, der)]));
}

function b64urlBytes(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64urlText(text) {
  return b64urlBytes(new TextEncoder().encode(text));
}

async function getAccessToken(env) {
  if (tokenCache.token && tokenCache.expiresAt > Date.now()) return tokenCache.token;
  if (tokenInFlight) return tokenInFlight;

  tokenInFlight = (async () => {
    const email = cleanSecret(env.FIREBASE_CLIENT_EMAIL);
    if (!email) throw new Error('FIREBASE_CLIENT_EMAIL is empty');
    const key = await crypto.subtle.importKey(
      'pkcs8',
      privateKeyDer(env),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const now = Math.floor(Date.now() / 1000);
    const header = b64urlText(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = b64urlText(
      JSON.stringify({ iss: email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })
    );
    const signature = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      key,
      new TextEncoder().encode(`${header}.${payload}`)
    );
    const assertion = `${header}.${payload}.${b64urlBytes(new Uint8Array(signature))}`;

    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw new Error('Firebase token request failed: ' + (data.error_description || res.status));
    }
    const ttlMs = Math.max(60, Number(data.expires_in) || 3600) * 1000;
    tokenCache = { token: data.access_token, expiresAt: Date.now() + Math.max(0, ttlMs - TOKEN_MARGIN_MS) };
    return tokenCache.token;
  })().finally(() => {
    tokenInFlight = null;
  });

  return tokenInFlight;
}

function databaseUrl(env) {
  const base = String(env.FIREBASE_DATABASE_URL || '').replace(/\/+$/, '');
  if (!base) throw new Error('FIREBASE_DATABASE_URL is empty');
  return base;
}

export async function rtdbGet(env, path) {
  const token = await getAccessToken(env);
  const url = `${databaseUrl(env)}${path}.json?access_token=${encodeURIComponent(token)}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('Firebase read failed: ' + res.status);
  return res.json();
}

export async function rtdbPut(env, path, value) {
  const token = await getAccessToken(env);
  const url = `${databaseUrl(env)}${path}.json?access_token=${encodeURIComponent(token)}`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
  if (!res.ok) throw new Error('Firebase write failed: ' + res.status);
  return res.json().catch(() => null);
}
