import { json, fail } from '../lib/responses.js';

/* Page title service. GET /title?url=https://example.com/page
 *
 * Reads a page and returns its <title> text, or the og:title / twitter:title
 * meta tag when the page has no title. Answers are cached at the edge. */

const UA = 'Mozilla/5.0 (compatible; PlutoniumFavicon/1.0; +https://plutoniumnet.work)';
const MAX_HTML_BYTES = 400_000;
const MAX_TITLE_LEN = 300;
const TIMEOUT_MS = 6000;
const TTL_SECS = 7 * 24 * 3600;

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
  trade: '™',
  middot: '·',
  bull: '•',
  laquo: '«',
  raquo: '»',
};

function isPublicHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return false;
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const parts = v4.slice(1).map(Number);
    if (parts.some((part) => part > 255)) return false;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    return true;
  }
  if (host.includes(':')) return false;
  return host.includes('.');
}

function pageUrlOf(raw) {
  let input = raw.trim();
  if (!input) return null;
  if (!/^https?:\/\//i.test(input)) {
    if (!/^[a-z0-9.-]+(?::\d+)?(?:[/?#].*)?$/i.test(input)) return null;
    input = 'https://' + input;
  }
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(parsed.protocol)) return null;
  if (!isPublicHost(parsed.hostname)) return null;
  return parsed.toString();
}

function decodeEntities(text) {
  return text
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

function cleanTitle(value) {
  if (!value) return '';
  const text = decodeEntities(String(value)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return text.slice(0, MAX_TITLE_LEN);
}

function metaContent(html, keys) {
  const metaRe = /<meta\b[^>]*>/gi;
  let match;
  while ((match = metaRe.exec(html))) {
    const tag = match[0];
    const keyMatch = /\b(?:property|name|itemprop)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const key = (keyMatch ? (keyMatch[1] ?? keyMatch[2] ?? keyMatch[3] ?? '') : '').trim().toLowerCase();
    if (!keys.includes(key)) continue;
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const value = content ? (content[1] ?? content[2] ?? content[3] ?? '') : '';
    const clean = cleanTitle(value);
    if (clean) return clean;
  }
  return '';
}

function extractTitle(html) {
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? cleanTitle(titleMatch[1]) : '';
  if (title) return title;
  return metaContent(html, ['og:title', 'twitter:title', 'title']);
}

async function fetchTitle(pageUrl) {
  try {
    const res = await fetch(pageUrl, {
      redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') || '').toLowerCase();
    if (type && !type.includes('html') && !type.includes('xml')) return null;
    const buffer = await res.arrayBuffer();
    const html = new TextDecoder().decode(buffer.slice(0, MAX_HTML_BYTES));
    return extractTitle(html) || null;
  } catch {
    return null;
  }
}

export async function handle(request, env, url, path) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail('Method not allowed', 405);
  if (path && path !== '/') return fail('Not found', 404);

  const raw = (url.searchParams.get('url') || '').trim();
  if (!raw) return fail('url parameter is required', 400);
  if (raw.length > 2048) return fail('URL is too long', 400);

  const pageUrl = pageUrlOf(raw);
  if (!pageUrl) return fail('Invalid or private URL', 400);

  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const cacheKey = new Request(`${url.origin}/title?cache=${encodeURIComponent(pageUrl)}`, { method: 'GET' });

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

  const title = await fetchTitle(pageUrl);
  if (!title) {
    return json({ error: 'No title found on the page', code: 'TITLE_NOT_FOUND', url: pageUrl }, 404);
  }

  const response = json({ title, url: pageUrl }, 200, {
    'Cache-Control': `public, max-age=${TTL_SECS}, s-maxage=${TTL_SECS}`,
  });

  if (cache && request.method === 'GET') {
    try {
      await cache.put(cacheKey, response.clone());
    } catch {
    }
  }

  if (request.method === 'HEAD') return new Response(null, { status: response.status, headers: response.headers });
  return response;
}
