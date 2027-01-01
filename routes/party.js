import { json, fail } from '../lib/responses.js';
import { verifyToken } from '../lib/token.js';

/*
 * Proxy for the Chirp multiplayer game server.
 *
 * The site's Pages Function (functions/[[path]].js) verifies the player's
 * session and forwards each upstream call here with the player's Firebase ID
 * token in the Authorization header. This Worker holds CHIRP_PARTY_KEY in its
 * own secrets, verifies the token again, derives the site player reference and
 * forwards the call to Chirp. The key never leaves this deployment.
 */

const ROOT = '/api/party-partners/v1';
const ORIGIN_RE = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,63}$/;
const PLAY_PATH_RE = /^\/play\/[A-Za-z0-9/_.-]+$/;
const encoder = new TextEncoder();
const tokenCache = new Map();

export async function handle(request, env, url, subpath) {
  const noStore = { 'Cache-Control': 'private, no-store' };

  if (request.method !== 'GET' && request.method !== 'POST') {
    return fail('Invalid game action', 405);
  }

  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const uid = await verifyCaller(token, env);
  if (!uid) return json({ error: 'Sign in first.' }, 401, noStore);

  const key = cleanSecret(env.CHIRP_PARTY_KEY);
  if (!/^cpg_[\w-]{43}$/.test(key)) {
    console.error('CHIRP_PARTY_KEY is missing or invalid on the API Worker.');
    return json({ error: 'Game server key is not set for this deployment.' }, 503, noStore);
  }

  const rawOrigin = cleanSecret(env.CHIRP_PARTY_ORIGIN);
  const origin = ORIGIN_RE.test(rawOrigin) ? rawOrigin : 'https://chirp0.com';

  const allowed =
    subpath === '/directory' || subpath === '/launch' || (subpath.length < 3000 && PLAY_PATH_RE.test(subpath));
  if (!allowed) return fail('Not found', 404);

  const site = siteOrigin(env, request);
  if (!site) return json({ error: 'Open the game on this site.' }, 400, noStore);

  const headers = new Headers();
  headers.set('Authorization', 'Bearer ' + key);
  headers.set('x-party-player', await playerRef(key, uid));
  headers.set('x-party-site', site);
  for (const name of ['content-type', 'x-party-dest', 'upgrade', 'accept']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  let upstream;
  try {
    upstream = await fetch(origin + ROOT + subpath + url.search, {
      method: request.method,
      headers,
      body: request.method === 'GET' ? undefined : request.body,
      redirect: 'error',
      signal: request.signal,
    });
  } catch (err) {
    console.error('[party] upstream request failed', err && err.message ? err.message : err);
    return json({ error: 'Party unavailable. Refresh and try again.' }, 503, noStore);
  }

  // WebSocket upgrades keep their 101 response and socket.
  if (upstream.status === 101) return upstream;

  const out = new Headers({
    'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
    'Cache-Control': upstream.headers.get('cache-control') || 'private, no-store',
  });
  for (const name of ['content-security-policy', 'content-encoding', 'vary']) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: out,
  });
}

function cleanSecret(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^['"]|['"]$/g, '').trim();
}

/* The Pages Function sends the site origin. Fall back to SITE_URL for direct use. */
function siteOrigin(env, request) {
  const forwarded = (request.headers.get('x-party-site') || '').trim().replace(/\/+$/, '');
  if (ORIGIN_RE.test(forwarded)) return forwarded;
  const configured = cleanSecret(env.SITE_URL).replace(/\/+$/, '');
  return ORIGIN_RE.test(configured) ? configured : '';
}

async function verifyCaller(token, env) {
  if (typeof token !== 'string' || token.length < 30 || token.length > 4096) return null;

  const cacheKey = token.length + ':' + token.slice(-96);
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.until > Date.now()) return cached.uid;

  let verified = null;
  try {
    verified = await verifyToken(token, env);
  } catch (_) {
    verified = null;
  }
  if (!verified || typeof verified.uid !== 'string' || !verified.uid) return null;

  const until = Math.min(Date.now() + 30000, verified.exp * 1000 - 5000);
  if (until > Date.now()) {
    tokenCache.set(cacheKey, { uid: verified.uid, until });
    if (tokenCache.size > 200) tokenCache.clear();
  }
  return verified.uid;
}

/* Same derivation as game-worker.mjs: base64url(HMAC-SHA256(key, 'party-player:' + uid)). */
async function playerRef(key, uid) {
  const secret = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', secret, encoder.encode('party-player:' + uid)),
  );
  let binary = '';
  for (const byte of signature) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('/', '_').replaceAll('+', '-').replace(/=+$/, '');
}
