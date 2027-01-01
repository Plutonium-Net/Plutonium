import { handlesParty, gameServer } from '../Chirp-Party-Kit/game-worker.mjs';
import { verifyToken } from '../lib/token.js';

/*
 * Chirp Party Kit 2.4.4, Your server adapter.
 *
 * Game paths on plutoniumnet.work are routed to this Worker by zone routes,
 * so the lobby, game frame, assets and sockets all stay on the page origin.
 * This route verifies the Plutonium session, gives the kit a stable player ID
 * and CSRF token, and lets the unmodified kit worker relay to Chirp.
 */

const COOKIE_NAME = 'plu_party_session';
const COOKIE_MAX_AGE = 3600;
const CHIRP_ORIGIN = 'https://chirp.ghostinc.online';
const ORIGIN_RE = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,63}$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const tokenCache = new Map();

// The browser files (party-games.html, party-games.css, widget.js) are served
// by Pages on the same site origin, so the Worker does not serve them.
const noFiles = {
  fetch: () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } }),
};

export function handles(path) {
  return handlesParty(path);
}

export async function handle(request, env, url, path) {
  const session = await readSession(request, env);
  if (!session) return json({ error: 'Sign in first.' }, 401);

  const csrf = await hmac(env, 'csrf:' + session.uid + ':' + session.token.slice(-32));
  const partyEnv = Object.assign(Object.create(env), {
    CHIRP_PARTY_KEY: cleanSecret(env.CHIRP_PARTY_KEY),
    CHIRP_PARTY_ORIGIN: cleanOrigin(env.CHIRP_PARTY_ORIGIN),
  });

  let response;
  try {
    response = await gameServer(request, partyEnv, {
      playerId: session.uid,
      csrf,
      files: noFiles,
      send,
    });
  } catch (err) {
    console.error('[party] request failed', err && err.message ? err.message : err);
    return json({ error: 'Party unavailable. Refresh and try again.' }, 503);
  }
  if (!response) return json({ error: 'Not found.' }, 404);

  if (response.status >= 400 && (response.headers.get('content-type') || '').includes('application/json')) {
    const detail = await response.clone().text().catch(() => '');
    console.error('[party]', request.method, path, response.status, detail.slice(0, 200));
  }

  // The site authenticates with a Firebase ID token. Store it in a signed
  // host-only cookie so frames, assets, events and sockets keep that session.
  if (session.fresh && request.method === 'GET' && path === '/party-games/directory' && response.ok) {
    const headers = new Headers(response.headers);
    headers.append('Set-Cookie', await sessionCookie(session, partyEnv));
    response = new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  return response;
}

// Workers reject redirect: 'error', so use 'manual' before the upstream fetch.
async function send(input, init = {}) {
  const options = init.redirect === 'error' ? { ...init, redirect: 'manual' } : init;
  const response = await fetch(input, options);
  if (!response.ok) {
    console.error('[party] upstream', new URL(String(input)).pathname, response.status);
  }
  return response;
}

function json(value, status = 200, extra = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      ...extra,
    },
  });
}

function cleanSecret(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^['"]|['"]$/g, '').trim();
}

function cleanOrigin(value) {
  const raw = cleanSecret(value).replace(/\/+$/, '');
  return ORIGIN_RE.test(raw) ? raw : CHIRP_ORIGIN;
}

/* ------------------------------------------------------------ session */

function base64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmac(env, value) {
  const raw = env.CHIRP_PARTY_SESSION_SECRET || env.CHIRP_PARTY_KEY || '';
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode('plu-party:' + raw),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  return base64url(new Uint8Array(signature));
}

function sameString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function cookieValue(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return '';
}

async function verifyFirebaseIdToken(token, env) {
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

async function sessionCookie(session, env) {
  const payload = base64url(encoder.encode(JSON.stringify({ uid: session.uid, token: session.token })));
  const signature = await hmac(env, 'session:' + payload);
  return `${COOKIE_NAME}=v1.${payload}.${signature}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}`;
}

async function readSession(request, env) {
  const header = request.headers.get('Authorization') || '';
  const bearer = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim() || '';
  if (bearer) {
    const uid = await verifyFirebaseIdToken(bearer, env);
    return uid ? { uid, token: bearer, fresh: true } : null;
  }

  const raw = cookieValue(request, COOKIE_NAME);
  const parts = raw.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const payload = parts[1];
  const expected = await hmac(env, 'session:' + payload);
  if (!sameString(parts[2], expected)) return null;

  let data;
  try {
    data = JSON.parse(decoder.decode(fromBase64url(payload)));
  } catch {
    return null;
  }
  if (typeof data?.uid !== 'string' || typeof data?.token !== 'string') return null;
  const uid = await verifyFirebaseIdToken(data.token, env);
  if (!uid || uid !== data.uid) return null;
  return { uid, token: data.token, fresh: false };
}
