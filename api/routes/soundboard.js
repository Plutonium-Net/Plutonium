import { corsHeaders, fail, json } from '../lib/responses.js';

/*
 * Soundboard proxy: the app asks this Worker for the myinstants catalogue, the
 * clip bytes and the embeddable button pages, so the browser never talks to
 * myinstants directly (the upstream sends no CORS headers, and hotlinking
 * their media is not something to make every client do).
 *
 *   GET /soundboard/instants?page=1&name=vine   -> normalised catalogue page
 *   GET /soundboard/audio?u=/media/sounds/x.mp3 -> the clip, ranges passed through
 *   GET /soundboard/asset?u=/media/...          -> any other site asset (js, png)
 *   GET /soundboard/embed/faaah-63455           -> their embed button, rewritten
 *
 * The catalogue is capped at 25 pages by the upstream API; anything outside
 * 1..25 is clamped.
 */
const ORIGIN = 'https://www.myinstants.com';
const CATALOGUE_PATH = '/api/v1/instants/';
const MEDIA_HOST = 'www.myinstants.com';
const MAX_PAGE = 25;
const UPSTREAM_PAGE_SIZE = 10;
const MAX_TAKE = 100;
const CACHE_SECS = 300;

// myinstants sits behind Cloudflare with bot rules; a browser-ish UA is served.
const UPSTREAM_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: '*/*',
};

const DROP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-encoding',
  'set-cookie',
  'vary',
  'server',
  'cf-ray',
  'cf-cache-status',
  'report-to',
  'nel',
]);

const SLUG = /^[a-z0-9][a-z0-9-]{0,120}$/i;

// A board renders a dozen frames at once, and each asks for the same glass
// sprite and shadow. myinstants' edge throttles bursts like that, which used to
// leave some buttons flat, so throttled answers are retried here.
const RETRY_STATUS = new Set([403, 408, 425, 429, 500, 502, 503, 504]);

async function fetchUpstream(target, options = {}, attempts = 3) {
  let last = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(target, options);
      if (response.ok || !RETRY_STATUS.has(response.status)) return response;
      last = response;
    } catch (err) {
      last = err;
    }
    if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, 120 * attempt));
  }
  if (last instanceof Error) throw last;
  return last;
}

// The upstream embed assumes a white page, and a frame's document paints its
// own opaque base background either way. The card behind each button is black
// on purpose, so the label goes light and the dark share icons invert.
const EMBED_STYLE = `<style>html,body{margin:0;padding:0;height:100%;overflow:hidden;background:#000000!important;color-scheme:dark;display:flex;justify-content:center;-webkit-font-smoothing:antialiased}.instant-link{color:rgba(255,255,255,0.86)!important}.instant-action-button-icon{filter:invert(1) brightness(1.6);opacity:0.8}</style>`;

export async function handle(request, env, url, path) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail('Method not allowed', 405);

  const route = String(path || '').replace(/\/+$/, '');
  if (route === '/instants' || route === '') return catalogue(request, url);
  if (route === '/audio' || route === '/asset') return media(request, url);
  if (route === '/embed' || route.startsWith('/embed/')) {
    return embed(request, url, route.slice('/embed'.length).replace(/^\/+/, ''));
  }

  return fail('Not found', 404);
}

/*
 * take is how many sounds one page holds. The upstream API hands out ten at a
 * time, so a take of 100 fans out over ten upstream pages and returns them as
 * one list; the board then asks for a chunk instead of ten round trips.
 */
async function catalogue(request, url) {
  const take = clampTake(url.searchParams.get('take'));
  const page = clampPage(url.searchParams.get('page'), take);
  const name = String(url.searchParams.get('name') || '').trim().slice(0, 80);

  const first = Math.floor(((page - 1) * take) / UPSTREAM_PAGE_SIZE) + 1;
  const last = Math.min(MAX_PAGE, Math.ceil((page * take) / UPSTREAM_PAGE_SIZE));

  const cache = safeCache();
  const cacheKey = cache && new Request(
    `https://soundboard.cache/instants?page=${page}&take=${take}&name=${encodeURIComponent(name)}`,
  );
  if (cacheKey) {
    const hit = await cache.match(cacheKey).catch(() => null);
    if (hit) return hit;
  }

  const numbers = [];
  for (let number = first; number <= last; number += 1) numbers.push(number);

  let bodies;
  try {
    bodies = await Promise.all(numbers.map(number => cataloguePage(number, name)));
  } catch (err) {
    console.error('[soundboard] catalogue failed', err);
    return fail('Sound catalogue unreachable', 502);
  }

  const base = new URL(request.url).origin;
  const results = [];
  for (const body of bodies) {
    for (const entry of body.results) {
      const sound = normalise(entry, base);
      if (sound.sound) results.push(sound);
    }
  }

  const response = json(
    {
      page,
      take,
      count: Number(bodies[0]?.count) || 0,
      next: last < MAX_PAGE ? page + 1 : null,
      results,
    },
    200,
    { 'Cache-Control': `public, max-age=${CACHE_SECS}` },
  );

  if (cache && cacheKey) {
    await cache.put(cacheKey, response.clone()).catch(() => {});
  }

  return response;
}

async function cataloguePage(number, name) {
  const target = new URL(CATALOGUE_PATH, ORIGIN);
  target.searchParams.set('page', String(number));
  if (name) target.searchParams.set('name', name);

  const upstream = await fetchUpstream(
    target.toString(),
    { headers: { ...UPSTREAM_HEADERS, Accept: 'application/json' } },
    2,
  );
  const body = await upstream.json().catch(() => null);
  if (!upstream.ok || !body || !Array.isArray(body.results)) {
    throw new Error(`catalogue page ${number} answered ${upstream.status}`);
  }
  return body;
}

/*
 * The embed pages are plain HTML with inline styling: one glass button, its
 * label and the share icons, plus their script. Proxied as-is, everything
 * inside would resolve against this Worker's origin, so every site path is
 * rewritten to come back through /soundboard/asset, and the analytics and bot
 * scripts (which are not part of the button) are dropped.
 */
async function embed(request, url, fromPath) {
  const slug = String(fromPath || url.searchParams.get('slug') || '').trim();
  if (!SLUG.test(slug)) return fail('A sound slug is required, e.g. /soundboard/embed/faaah-63455', 400);

  const cache = safeCache();
  const cacheKey = cache && new Request(`https://soundboard.cache/embed?slug=${slug.toLowerCase()}`);
  if (cacheKey) {
    const hit = await cache.match(cacheKey).catch(() => null);
    if (hit) return hit;
  }

  let upstream;
  try {
    upstream = await fetchUpstream(`${ORIGIN}/instant/${slug}/embed/`, {
      headers: { ...UPSTREAM_HEADERS, Accept: 'text/html' },
    });
  } catch (err) {
    console.error('[soundboard] embed failed', slug, err);
    return fail('Sound button unreachable', 502);
  }

  if (!upstream.ok) return fail('Sound button answered ' + upstream.status, upstream.status === 404 ? 404 : 502);

  const html = rewriteEmbed(await upstream.text(), new URL(request.url).origin);

  const response = new Response(request.method === 'HEAD' ? null : html, {
    status: 200,
    headers: corsHeaders({
      'Content-Type': 'text/html; charset=utf-8',
      // Short, because the look of these frames is ours to change.
      'Cache-Control': 'public, max-age=60, s-maxage=60',
      // The page is meant to be framed; say so explicitly so no default blocks it.
      'Content-Security-Policy': "frame-ancestors *",
    }),
  });

  if (cache && cacheKey) {
    await cache.put(cacheKey, response.clone()).catch(() => {});
  }

  return response;
}

function rewriteEmbed(html, base) {
  return html
    // Analytics and the Cloudflare bot check belong to their page, not the button.
    .replace(/<script[^>]*googletagmanager[^>]*>\s*<\/script>/gi, '')
    .replace(/<script>\s*window\.dataLayer[\s\S]*?<\/script>/gi, '')
    .replace(/<script>window\.__CF\$cv\$params[\s\S]*?<\/script>/gi, '')
    // Tooltips only; the bootstrap bundle is a third-party download per button.
    .replace(/<script[^>]*cdn\.jsdelivr\.net[^>]*>\s*<\/script>/gi, '')
    // Their RUM beacon would post to /cdn-cgi/rum on our origin and 404.
    .replace(/<script[^>]*static\.cloudflareinsights\.com[^>]*>\s*<\/script>/gi, '')
    // Every asset (sprite, shadow, script) comes back through this Worker.
    .replace(/(["'(])\/media\//g, `$1${base}/soundboard/asset?u=/media/`)
    // Remaining site links keep pointing at myinstants itself.
    .replace(/(href=")\/(?!\/)/g, `$1${ORIGIN}/`)
    // Label and share links open outside the frame instead of replacing it.
    .replace(/<head>/i, '<head><base target="_blank">')
    // Presentation only, so the button sits on the app's dark background.
    .replace(/<\/head>/i, `${EMBED_STYLE}</head>`);
}

async function media(request, url) {
  const media = safeMediaPath(url.searchParams.get('u'));
  if (!media) return fail('A myinstants /media/ path is required, e.g. /soundboard/asset?u=/media/sounds/x.mp3', 400);

  const headers = { ...UPSTREAM_HEADERS };
  const range = request.headers.get('Range');
  if (range) headers.Range = range;
  // The bytes are immutable per URL, so a client can hold on to them.
  if (request.headers.has('If-None-Match')) headers['If-None-Match'] = request.headers.get('If-None-Match');

  let upstream;
  try {
    upstream = await fetchUpstream(`${ORIGIN}${media}`, {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers,
    });
  } catch (err) {
    console.error('[soundboard] media failed', media, err);
    return fail('Sound asset unreachable', 502);
  }

  // The browser revalidates these immutable files with If-None-Match; a 304 is
  // a success and must reach it as one, or the sprite paints as nothing.
  if (upstream.status === 304) {
    const out = new Headers(corsHeaders());
    const etag = upstream.headers.get('ETag');
    if (etag) out.set('ETag', etag);
    out.set('Cache-Control', 'public, max-age=604800');
    return new Response(null, { status: 304, headers: out });
  }

  if (!upstream.ok) return fail('Sound asset answered ' + upstream.status, upstream.status === 404 ? 404 : 502);

  const out = new Headers(corsHeaders());
  upstream.headers.forEach((value, key) => {
    if (!DROP_HEADERS.has(key.toLowerCase())) out.set(key, value);
  });
  out.set('Access-Control-Allow-Origin', '*');
  out.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, ETag, Last-Modified');
  out.set('Cache-Control', 'public, max-age=604800');

  return new Response(request.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: out,
  });
}

function normalise(entry, base) {
  const raw = entry && typeof entry === 'object' ? entry : {};
  const media = safeMediaPath(raw.sound);

  return {
    name: String(raw.name || 'Untitled').trim().slice(0, 120),
    slug: String(raw.slug || '').trim().slice(0, 120),
    sound: media ? `${base}/soundboard/asset?u=${encodeURIComponent(media)}` : null,
    color: hex(raw.color),
    image: safeImage(raw.image),
  };
}

// Accepts either the API's absolute media URL or a bare /media/ path, and only
// ever returns a path on myinstants' own media directory.
function safeMediaPath(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;

  let pathname = value;
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      if (parsed.hostname !== MEDIA_HOST) return null;
      pathname = parsed.pathname;
    } catch (_) {
      return null;
    }
  }

  if (!pathname.startsWith('/media/') || pathname.includes('..')) return null;
  return pathname;
}

function safeImage(raw) {
  const value = String(raw || '').trim();
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    const parsed = new URL(value);
    if (parsed.hostname !== MEDIA_HOST || !parsed.pathname.startsWith('/media/')) return null;
    return parsed.toString();
  } catch (_) {
    return null;
  }
}

function hex(raw) {
  const value = String(raw || '').trim().replace(/^#/, '');
  return /^[0-9a-f]{3}$|^[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;
}

function clampTake(raw) {
  const take = Number.parseInt(String(raw || UPSTREAM_PAGE_SIZE), 10);
  if (!Number.isFinite(take) || take < UPSTREAM_PAGE_SIZE) return UPSTREAM_PAGE_SIZE;
  return Math.min(MAX_TAKE, Math.round(take / UPSTREAM_PAGE_SIZE) * UPSTREAM_PAGE_SIZE);
}

function clampPage(raw, take) {
  const maxPage = Math.max(1, Math.ceil((MAX_PAGE * UPSTREAM_PAGE_SIZE) / take));
  const page = Number.parseInt(String(raw || '1'), 10);
  if (!Number.isFinite(page) || page < 1) return 1;
  return Math.min(maxPage, page);
}

function safeCache() {
  try {
    return caches.default;
  } catch (_) {
    return null;
  }
}
