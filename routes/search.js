import { json, fail } from '../lib/responses.js';

/* Web search. GET /search?q=rust&page=1
 *
 * DuckDuckGo has no web-results API, so this reads the no-JavaScript Lite
 * page (POST to lite.duckduckgo.com/lite/) and pulls out the result rows.
 * Results are cached at the edge for 5 minutes. When DuckDuckGo shows its
 * bot check the route answers 503 with CODE SEARCH_CHALLENGE. */

const LITE_URL = 'https://lite.duckduckgo.com/lite/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const PAGE_SIZE = 10;
const MAX_PAGE = 10;
const MAX_QUERY = 256;
const TIMEOUT_MS = 12000;
const TTL_SECS = 300;

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  copy: '©',
  reg: '®',
  middot: '·',
  bull: '•',
  laquo: '«',
  raquo: '»',
};

function decodeEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-z]+);/gi, (match, name) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
}

function cleanText(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/* DuckDuckGo sometimes hands out wrapped links (//duckduckgo.com/l/?uddg=...).
   Unwrap them so the result URL is the real site. */
function realUrl(raw) {
  let href = decodeEntities(raw);
  if (href.startsWith('//')) href = 'https:' + href;
  try {
    const parsed = new URL(href);
    if (/(^|\.)duckduckgo\.com$/i.test(parsed.hostname) && parsed.pathname.startsWith('/l/')) {
      const target = parsed.searchParams.get('uddg');
      if (target) return target;
    }
    if (/^https?:$/i.test(parsed.protocol)) return parsed.toString();
  } catch {
  }
  return '';
}

function parseResults(html) {
  const results = [];
  const re = /<a\b[^>]*href="([^"]+)"[^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>/gi;
  const matches = [...html.matchAll(re)];

  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const start = (match.index || 0) + match[0].length;
    const end = index + 1 < matches.length ? matches[index + 1].index || html.length : html.length;
    const chunk = html.slice(start, end);

    const url = realUrl(match[1]);
    const title = cleanText(match[2]);
    if (!url || !title) continue;

    const snippetMatch = /class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/i.exec(chunk);
    const linkMatch = /class=['"]link-text['"][^>]*>([\s\S]*?)<\/span>/i.exec(chunk);
    const snippet = snippetMatch ? cleanText(snippetMatch[1]) : '';
    const site = (linkMatch ? cleanText(linkMatch[1]) : '') || hostOf(url);

    results.push({ title, url, snippet, site });
  }

  return results;
}

function looksLikeChallenge(html, status) {
  if (status === 202) return true;
  return /anomaly-modal|challenge-form|Unfortunately, bots use DuckDuckGo|anomaly\.js/i.test(html);
}

async function fetchLite(query, page) {
  const offset = (page - 1) * PAGE_SIZE;
  const body = new URLSearchParams({ q: query, s: String(offset), dc: String(11 + offset), nextParams: '' });
  const res = await fetch(LITE_URL, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml',
      'Content-Type': 'application/x-www-form-urlencoded',
      Referer: 'https://lite.duckduckgo.com/',
      Origin: 'https://lite.duckduckgo.com',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const html = await res.text();
  return { status: res.status, ok: res.ok, html };
}

export async function handle(request, env, url, path) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail('Method not allowed', 405);
  if (path && path !== '/') return fail('Not found', 404);

  const query = (url.searchParams.get('q') || '').trim();
  if (!query) return fail('q parameter is required', 400);
  if (query.length > MAX_QUERY) return fail('Query is too long', 400);
  const page = Math.max(1, Math.min(MAX_PAGE, parseInt(url.searchParams.get('page') || '1', 10) || 1));

  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const cacheKey = new Request(`${url.origin}/search?cache=${encodeURIComponent(query)}&page=${page}`, { method: 'GET' });

  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        if (request.method === 'HEAD') return new Response(null, { status: hit.status, headers: hit.headers });
        return hit;
      }
    } catch {
    }
  }

  let lite;
  try {
    lite = await fetchLite(query, page);
  } catch (error) {
    const timeout = error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return json(
      { error: timeout ? 'DuckDuckGo did not answer in time' : 'Could not reach DuckDuckGo', code: timeout ? 'SEARCH_TIMEOUT' : 'SEARCH_ERROR' },
      timeout ? 504 : 502,
    );
  }

  if (!lite.ok || looksLikeChallenge(lite.html, lite.status)) {
    return json(
      { error: 'DuckDuckGo asked for a captcha. Try again in a moment.', code: 'SEARCH_CHALLENGE' },
      503,
    );
  }

  const results = parseResults(lite.html);
  const offset = page * PAGE_SIZE;
  const hasMore = new RegExp('name=["\']s["\'][^>]*value=["\']' + offset + '["\']').test(lite.html);

  const response = json(
    { query, page, results, hasMore },
    200,
    { 'Cache-Control': `public, max-age=${TTL_SECS}, s-maxage=${TTL_SECS}` },
  );

  if (cache && request.method === 'GET') {
    try {
      await cache.put(cacheKey, response.clone());
    } catch {
    }
  }

  if (request.method === 'HEAD') return new Response(null, { status: response.status, headers: response.headers });
  return response;
}
