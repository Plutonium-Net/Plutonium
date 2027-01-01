import { handlesParty, gameServer } from '../lib/chirp-party-kit/game-worker.mjs';
import { verifyToken } from '../lib/token.js';

/*
 * Multiplayer game server (Chirp Party Kit).
 *
 * This Worker owns the server side of the games on the approved site origin:
 * zone routes send the game paths on the main site to this Worker, so the
 * widget, the game frame and the game API share the main site origin. It
 * verifies the player's session (Firebase ID token or signed cookie), checks
 * CSRF and origin, and talks to Chirp with CHIRP_PARTY_KEY from this Worker's
 * secrets. The static party page, CSS and widget stay on the main site.
 */

const COOKIE_NAME = 'plu_party_session';
const COOKIE_MAX_AGE = 3600;
const DEFAULT_SITE = 'https://plutoniumnet.work';
const ORIGIN_RE = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,63}$/;
const LOCAL_DEV_RE = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/;
const KEY_RE = /^cpg_[\w-]{43}$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const tokenCache = new Map();

const noFiles = {
  fetch: () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } }),
};

export function handles(path) {
  return handlesParty(path);
}

export function preflight(request, env) {
  const origin = allowedOrigin(env, request.headers.get('Origin'));
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-CSRF-Token, X-Party-Seat',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'private, no-store',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
    headers['Vary'] = 'Origin';
  }
  return new Response(null, { status: 204, headers });
}

export async function handle(request, env, url, path) {
  const site = siteOrigin(env);

  // Static party files stay on the main site. Send old links there.
  if (request.method === 'GET' && isStaticPartyFile(path)) {
    return Response.redirect(site + (path.startsWith('/party-games/') ? path : '/party-games'), 302);
  }

  const key = cleanSecret(env.CHIRP_PARTY_KEY);
  if (!KEY_RE.test(key)) {
    console.error('CHIRP_PARTY_KEY is missing or invalid for this deployment.');
    return withCors(request, env, json({ error: 'Game server key is not set for this deployment.' }, 503));
  }

  const partyEnv = Object.assign(Object.create(env), {
    CHIRP_PARTY_KEY: key,
    CHIRP_PARTY_ORIGIN: partyOrigin(env),
  });

  const session = await readSession(request, partyEnv);
  if (!session) return withCors(request, env, json({ error: 'Sign in first.' }, 401));

  // The game frame must stay on the same site that owns the room. The main
  // site uses a relative path; the api host keeps its own origin.
  const base = url.origin === site ? '' : url.origin;

  const csrf = await hmac(partyEnv, 'csrf:' + session.uid + ':' + session.token.slice(-32));
  let response;
  try {
    response = await gameServer(request, partyEnv, {
      playerId: session.uid,
      csrf,
      files: noFiles,
      appOrigin: site,
      base,
    });
  } catch (err) {
    console.error('[party] request failed', err && err.message ? err.message : err);
    return withCors(request, env, json({ error: 'Party unavailable. Refresh and try again.' }, 503));
  }
  if (!response) return withCors(request, env, json({ error: 'Not found.' }, 404));

  if (response.status >= 400 && (response.headers.get('content-type') || '').includes('application/json')) {
    const detail = await response.clone().text().catch(() => '');
    console.error('[party]', request.method, path, response.status, detail.slice(0, 200));
  }

  if (
    session.fresh &&
    request.method === 'GET' &&
    new URL(request.url).pathname === '/party-games/directory' &&
    response.ok
  ) {
    const headers = new Headers(response.headers);
    headers.append('Set-Cookie', await sessionCookie(session, partyEnv));
    response = new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  return withCors(request, env, response);
}

function isStaticPartyFile(path) {
  return (
    path === '/party-games' ||
    path === '/party-games/' ||
    path === '/party-games/widget.js' ||
    path === '/party-games/party-games.css' ||
    path === '/party-games/party-games.html'
  );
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

function siteOrigin(env) {
  const configured = cleanSecret(env.SITE_URL).replace(/\/+$/, '');
  return ORIGIN_RE.test(configured) ? configured : DEFAULT_SITE;
}

function partyOrigin(env) {
  const raw = cleanSecret(env.CHIRP_PARTY_ORIGIN);
  return ORIGIN_RE.test(raw) ? raw : 'https://chirp0.com';
}

function hostOf(value) {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch (_) {
    return '';
  }
}

function relatedHost(a, b) {
  const x = hostOf(a);
  const y = hostOf(b);
  if (!x || !y) return false;
  return x === y || x.endsWith('.' + y) || y.endsWith('.' + x);
}

function allowedOrigin(env, origin) {
  if (!origin) return '';
  const site = siteOrigin(env);
  if (origin === site) return origin;
  if (LOCAL_DEV_RE.test(origin)) return origin;
  // The main site and its subdomains (for example www) share the game Worker.
  if (ORIGIN_RE.test(origin) && relatedHost(site, origin)) return origin;
  return '';
}

function withCors(request, env, response) {
  const origin = allowedOrigin(env, request.headers.get('Origin'));
  if (!origin || response.status === 101) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Access-Control-Allow-Credentials', 'true');
  const vary = headers.get('Vary');
  if (!vary) headers.set('Vary', 'Origin');
  else if (!/\bOrigin\b/i.test(vary)) headers.set('Vary', vary + ', Origin');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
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
