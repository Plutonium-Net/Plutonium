import { corsHeaders, fail, json } from '../lib/responses.js';

/*
 * Soundboard proxy: the app asks this Worker for the myinstants catalogue, the
 * clip bytes and the button markup, so the browser never talks to
 * myinstants directly (the upstream sends no CORS headers, and hotlinking
 * their media is not something to make every client do).
 *
 *   GET /soundboard/instants?page=1&name=vine   -> normalised catalogue page
 *   GET /soundboard/audio?u=/media/sounds/x.mp3 -> the clip, ranges passed through
 *   GET /soundboard/asset?u=/media/...          -> any other site asset (js, png)
 *   GET /soundboard/buttons?slugs=a,b           -> their button markup + styles
 *
 * The public catalogue is HTML, 36 sounds per page. The old JSON API now
 * requires auth past page 3 and for search, so the Worker reads the same
 * pages the site serves instead.
 */
const ORIGIN = 'https://www.myinstants.com';
const CATALOGUE_PATH = '/en/index/us/';
const SEARCH_PATH = '/en/search/';
const MEDIA_HOST = 'www.myinstants.com';
const MAX_PAGE = 100;
const UPSTREAM_PAGE_SIZE = 10;
const HTML_PAGE_SIZE = 36;
const MAX_TAKE = 100;
const CACHE_SECS = 300;

/*
 * One embed fetch per slug. Asking for all hundred at once bursts the upstream
 * hard enough that it starts refusing them, and a refused burst used to mean an
 * empty answer for the whole board, so they are read in small groups instead.
 */
const BUTTON_GROUP = 8;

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

export async function handle(request, env, url, path) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail('Method not allowed', 405);

  const route = String(path || '').replace(/\/+$/, '');
  if (route === '/instants' || route === '') return catalogue(request, url);
  if (route === '/audio' || route === '/asset') return media(request, url);
  if (route === '/buttons') return buttons(request, url);

  return fail('Not found', 404);
}

/*
 * take is how many sounds one page holds. The site hands out 36 sounds per
 * HTML page, so a take of 100 reads the pages that cover that range and
 * returns one list; the board then asks for a chunk instead of many requests.
 */
async function catalogue(request, url) {
  const take = clampTake(url.searchParams.get('take'));
  const page = clampPage(url.searchParams.get('page'), take);
  const name = String(url.searchParams.get('name') || '').trim().slice(0, 80);

  const cache = safeCache();
  const cacheKey = cache && new Request(
    `https://soundboard.cache/instants?page=${page}&take=${take}&name=${encodeURIComponent(name)}`,
  );
  if (cacheKey) {
    const hit = await cache.match(cacheKey).catch(() => null);
    if (hit) return hit;
  }

  const start = (page - 1) * take;
  const end = start + take;
  const firstHtml = Math.floor(start / HTML_PAGE_SIZE) + 1;
  const lastHtml = Math.floor((end - 1) / HTML_PAGE_SIZE) + 1;

  const numbers = [];
  for (let number = firstHtml; number <= lastHtml; number += 1) numbers.push(number);

  let pages;
  try {
    pages = await Promise.all(numbers.map(number => cataloguePage(number, name)));
  } catch (err) {
    console.error('[soundboard] catalogue failed', err);
    return fail('Sound catalogue unreachable', 502);
  }

  const base = new URL(request.url).origin;
  const entries = pages.flatMap(pageEntries => pageEntries.entries);
  const offset = start - (firstHtml - 1) * HTML_PAGE_SIZE;
  const results = [];
  for (const entry of entries.slice(offset, offset + take)) {
    const sound = normalise(entry, base);
    if (sound.sound) results.push(sound);
  }

  const hasMore = entries.length > offset + take && lastHtml < MAX_PAGE;

  const response = json(
    {
      page,
      take,
      count: results.length,
      next: hasMore ? page + 1 : null,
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
  const target = new URL(name ? SEARCH_PATH : CATALOGUE_PATH, ORIGIN);
  if (name) target.searchParams.set('name', name);
  target.searchParams.set('page', String(number));

  const upstream = await fetchUpstream(
    target.toString(),
    { headers: { ...UPSTREAM_HEADERS, Accept: 'text/html' } },
    2,
  );
  if (upstream.status === 404) return { entries: [] };
  if (!upstream.ok) throw new Error(`catalogue page ${number} answered ${upstream.status}`);
  return { entries: parseCatalogue(await upstream.text()) };
}

function parseCatalogue(html) {
  const entries = [];
  const starts = [...html.matchAll(/<div[^>]*class="(?:[^"]*\s)?instant(?:\s[^"]*)?"[^>]*>/gi)];

  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index].index ?? 0;
    const end = index + 1 < starts.length ? (starts[index + 1].index ?? html.length) : html.length;
    const block = html.slice(start, end);
    const play = block.match(/onclick="play\('([^']+)',\s*'[^']*',\s*'([^']+)'\)"/i);
    if (!play) continue;

    const label = block.match(/<a[^>]*class="[^"]*instant-link[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
    const name = label ? decodeEntities(label[1].replace(/<[^>]*>/g, '')).trim() : '';
    const color = block.match(/background-color:\s*(#[0-9a-f]{3,6})/i);
    const image = block.match(/<img[^>]*class="[^"]*instant-image[^"]*"[^>]*src="([^"]+)"/i);

    entries.push({
      name: name || play[2],
      slug: play[2],
      sound: play[1],
      color: color ? color[1] : null,
      image: image ? image[1] : null,
    });
  }

  return entries;
}

/*
 * The embed page is one glass button, its label and a row of share links, all
 * styled by a single inline stylesheet. The app renders that itself, so this
 * route forwards the button element and the stylesheet (with every image
 * pointed back at this Worker) instead of a rewritten document per sound.
 */
async function buttons(request, url) {
  const raw = String(url.searchParams.get('slugs') || '').trim();
  const slugs = [...new Set(raw.split(',').map(slug => slug.trim().toLowerCase()).filter(Boolean))];

  if (!slugs.length) {
    return fail('A comma separated slugs list is required, e.g. /soundboard/buttons?slugs=faaah-63455', 400);
  }
  if (slugs.length > MAX_TAKE) return fail(`At most ${MAX_TAKE} slugs per request`, 400);

  const invalid = slugs.find(slug => !SLUG.test(slug));
  if (invalid) return fail(`Invalid slug: ${invalid}`, 400);

  const base = new URL(request.url).origin;
  const cache = safeCache();
  const entries = [];

  for (let index = 0; index < slugs.length; index += BUTTON_GROUP) {
    const group = slugs.slice(index, index + BUTTON_GROUP);
    const read = await Promise.all(group.map(slug => readButton(slug, base, cache)));
    for (const entry of read) if (entry) entries.push(entry);
  }

  /* A slug that fails drops its own pad, not the rest of the board. */
  if (!entries.length) return fail('Sound buttons unreachable', 502);

  return json(
    { css: entries[0].css, buttons: entries.map(entry => entry.button) },
    200,
    { 'Cache-Control': `public, max-age=${CACHE_SECS}` },
  );
}

async function readButton(slug, base, cache) {
  const cacheKey = cache && new Request(`https://soundboard.cache/button?slug=${slug}`);
  if (cacheKey) {
    const hit = await cache.match(cacheKey).catch(() => null);
    if (hit) return hit.json().catch(() => null);
  }

  let upstream;
  try {
    upstream = await fetchUpstream(`${ORIGIN}/instant/${slug}/embed/`, {
      headers: { ...UPSTREAM_HEADERS, Accept: 'text/html' },
    });
  } catch (err) {
    console.error('[soundboard] button failed', slug, err);
    return null;
  }

  if (!upstream.ok) return null;

  const entry = buildButton(await upstream.text(), slug, base);
  if (!entry) return null;

  if (cacheKey) {
    await cache
      .put(
        cacheKey,
        new Response(JSON.stringify(entry), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_SECS}` },
        }),
      )
      .catch(() => {});
  }

  return entry;
}

function buildButton(page, slug, base) {
  const element = extractInstant(page);
  if (!element) return null;

  return {
    css: rewriteMedia(extractStyles(page), base),
    button: {
      slug,
      name: labelOf(element) || slug,
      html: rewriteMedia(element, base)
        // Their scripts and inline handlers call the page's own helpers.
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        // Links out of the button go to myinstants, not to this Worker.
        .replace(/(href=")\/(?!\/)/g, `$1${ORIGIN}/`),
      audio: audioUrl(element, base),
      color: colorOf(element),
    },
  };
}

// The button is one div.instant with nested divs, so it is cut out by matching
// div depth rather than by looking for a closing tag that may come sooner.
function extractInstant(html) {
  const start = html.search(/<div[^>]*class="[^"]*\binstant\b[^"]*"/i);
  if (start < 0) return null;

  const tags = /<div\b[^>]*>|<\/div>/gi;
  tags.lastIndex = start;
  let depth = 0;
  let match;
  while ((match = tags.exec(html))) {
    depth += match[0][1] === '/' ? -1 : 1;
    if (depth === 0) return html.slice(start, tags.lastIndex);
  }
  return null;
}

function extractStyles(html) {
  return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(match => match[1]).join('\n');
}

function audioUrl(element, base) {
  const match = element.match(/play\('([^']+)'/);
  const media = match && safeMediaPath(match[1]);
  return media ? `${base}/soundboard/asset?u=${encodeURIComponent(media)}` : null;
}

function labelOf(element) {
  const match = element.match(/<a[^>]*class="[^"]*instant-link[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
  return match ? decodeEntities(match[1].replace(/<[^>]*>/g, '')).trim().slice(0, 120) : '';
}

function colorOf(element) {
  const match = element.match(/small-button-background[^>]*background-color:\s*(#[0-9a-f]{3,6})/i);
  return match ? match[1].toLowerCase() : null;
}

// Every sprite, shadow and clip in the markup and its stylesheet comes back
// through this Worker, so the app never loads from myinstants directly.
function rewriteMedia(text, base) {
  return text.replace(/(["'(])\/media\//g, `$1${base}/soundboard/asset?u=/media/`);
}

function decodeEntities(text) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Number.parseInt(number, 10)));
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
