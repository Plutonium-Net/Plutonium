import { fail } from '../lib/responses.js';
import { handle as handleLyra, wantsLyra } from '../lib/lyra.js';

/*
 * Proxy for the music backend (MAPI), so the app can talk to
 * api.plutoniumnet.work/music instead of the origin directly.
 *
 * Set MUSIC_ORIGIN in the Worker's environment to the MAPI base URL, e.g.
 *   MUSIC_ORIGIN = https://mapi-asia.plutoniumnet.work
 * MAPI serves /api/music at its root, so /music/api/music/search here
 * becomes <origin>/api/music/search there. For an older instance mounted
 * under /music, include that path in MUSIC_ORIGIN.
 */
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);

// Headers worth carrying upstream: content negotiation plus the range pair,
// which the audio stream endpoint needs for seeking.
const PASS_HEADERS = ['accept', 'accept-language', 'content-type', 'range', 'if-range', 'if-none-match', 'authorization'];

// Hop-by-hop or recomputed by this Worker. Content-Encoding is dropped because
// the platform already hands us a decoded body.
const DROP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-encoding',
  'content-length',
  'set-cookie',
  'server',
  'cf-ray',
  'cf-cache-status',
]);

export async function handle(request, env, url, path) {
  if (!METHODS.has(request.method)) return fail('Method not allowed', 405);

  const rest = path && path !== '/' ? (path.startsWith('/') ? path : `/${path}`) : '';

  // A Lyra request does not need MAPI at all. Anything else still goes to
  // MUSIC_ORIGIN exactly as before.
  if (wantsLyra(url, env)) {
    try {
      const lyraResponse = await handleLyra(request, env, url, rest);
      if (lyraResponse) return lyraResponse;
    } catch (err) {
      console.error('[music/lyra] failed', err);
      return fail('Lyra backend failed', 502);
    }
  }

  const origin = String(env.MUSIC_ORIGIN || '').trim().replace(/\/+$/, '');
  if (!origin) return fail('Music proxy is not configured', 503, { missing: 'MUSIC_ORIGIN' });

  const target = new URL(`${origin}${rest}`);
  target.search = url.search;

  const headers = new Headers();
  for (const name of PASS_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const clientIp = request.headers.get('CF-Connecting-IP');
  if (clientIp) headers.set('X-Forwarded-For', clientIp);

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  let upstream;
  try {
    upstream = await fetch(target.toString(), {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
    });
  } catch (err) {
    console.error('[music] upstream failed', target.toString(), err);
    return fail('Music backend unreachable', 502);
  }

  const out = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!DROP_HEADERS.has(key.toLowerCase())) out.set(key, value);
  });
  out.set('Access-Control-Allow-Origin', '*');
  out.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, ETag, Last-Modified');

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: out,
  });
}
