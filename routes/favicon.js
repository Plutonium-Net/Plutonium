import { fail } from '../lib/responses.js';

/* Favicon service. GET /favicon?url=example.com
 *
 * Finds a website's icon the way browsers do: read the page <link rel="icon">
 * tags, try the best one first, then fall back to /favicon.ico. The icon is
 * cached at the edge for a week. Sites with no usable icon get a plain globe. */

const UA = 'Mozilla/5.0 (compatible; PlutoniumFavicon/1.0; +https://plutoniumnet.work)';
const MAX_HTML_BYTES = 400_000;
const MAX_ICON_BYTES = 512 * 1024;
const MAX_CANDIDATES = 8;
const HTML_TIMEOUT_MS = 6000;
const ICON_TIMEOUT_MS = 6000;
const FOUND_TTL_SECS = 7 * 24 * 3600;
const MISS_TTL_SECS = 3600;

const FALLBACK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
  '<rect width="64" height="64" rx="14" fill="#dfe3ea"/>' +
  '<circle cx="32" cy="32" r="17" fill="none" stroke="#ffffff" stroke-width="4"/>' +
  '<path d="M15 32h34M32 15c8 9 8 25 0 34M32 15c-8 9-8 25 0 34" fill="none" stroke="#ffffff" stroke-width="4"/>' +
  '</svg>';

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
  // IPv6 literals are not served. Any normal site name has a dot.
  if (host.includes(':')) return false;
  return host.includes('.');
}

function originOf(raw) {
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
  return parsed.origin;
}

function attr(tag, name) {
  const re = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i');
  const match = re.exec(tag);
  const value = match ? (match[1] ?? match[2] ?? match[3] ?? '') : '';
  return value.trim().replace(/&amp;/gi, '&');
}

function parseIcons(html, base) {
  const out = [];
  const linkRe = /<link\b[^>]*>/gi;
  let match;
  while ((match = linkRe.exec(html))) {
    const tag = match[0];
    const rel = attr(tag, 'rel').toLowerCase();
    const href = attr(tag, 'href');
    if (!rel || !href) continue;

    const tokens = rel.split(/\s+/);
    const apple = tokens.includes('apple-touch-icon') || tokens.includes('apple-touch-icon-precomposed');
    const mask = tokens.includes('mask-icon');
    if (!tokens.includes('icon') && !apple && !mask) continue;

    let score = apple ? 40 : tokens.includes('icon') ? 30 : 10;
    const sizes = attr(tag, 'sizes');
    if (/any/i.test(sizes)) score += 6;
    else {
      const size = /(\d+)\s*x\s*(\d+)/i.exec(sizes);
      if (size) score += Math.min(Number(size[1]) || 0, 256) / 32;
    }
    if (/\.svg(?:[?#]|$)/i.test(href)) score += 2;

    if (/^data:image\//i.test(href)) {
      out.push({ data: href, score });
      continue;
    }
    try {
      const resolved = new URL(href, base).toString();
      if (!/^https?:/i.test(resolved)) continue;
      out.push({ url: resolved, score });
    } catch {
    }
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, MAX_CANDIDATES);
}

async function fetchSite(origin) {
  try {
    const res = await fetch(origin + '/', {
      redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(HTML_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') || '').toLowerCase();
    if (type && !type.includes('html') && !type.includes('xml')) return null;
    const buffer = await res.arrayBuffer();
    const html = new TextDecoder().decode(buffer.slice(0, MAX_HTML_BYTES));
    return { html, url: res.url || origin + '/' };
  } catch {
    return null;
  }
}

function sniffImage(bytes, headerType) {
  const header = (headerType || '').split(';')[0].trim().toLowerCase();
  if (bytes.length >= 4) {
    if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return 'image/x-icon';
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'image/gif';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  const head = new TextDecoder().decode(bytes.slice(0, 1024)).trim().toLowerCase();
  if (head.includes('<svg')) return 'image/svg+xml';
  if (/^image\/(png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon|avif|svg\+xml)$/.test(header)) {
    return header === 'image/vnd.microsoft.icon' ? 'image/x-icon' : header;
  }
  return null;
}

async function fetchImage(target) {
  try {
    const res = await fetch(target, {
      redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: 'image/*,*/*;q=0.8' },
      signal: AbortSignal.timeout(ICON_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const buffer = await res.arrayBuffer();
    if (!buffer.byteLength || buffer.byteLength > MAX_ICON_BYTES) return null;
    const body = new Uint8Array(buffer);
    const type = sniffImage(body, res.headers.get('content-type'));
    if (!type) return null;
    return { body, type };
  } catch {
    return null;
  }
}

function decodeDataUrl(dataUrl) {
  const match = /^data:(image\/[a-z0-9.+-]+)(;[^,]*)?,(.*)$/is.exec(dataUrl);
  if (!match) return null;
  const type = match[1].toLowerCase();
  const base64 = /;base64/i.test(match[2] || '');
  try {
    let body;
    if (base64) {
      const binary = atob(match[3]);
      body = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) body[i] = binary.charCodeAt(i);
    } else {
      body = new TextEncoder().encode(decodeURIComponent(match[3]));
    }
    if (!body.length || body.length > MAX_ICON_BYTES) return null;
    const cleanType = sniffImage(body, type);
    return cleanType ? { body, type: cleanType } : null;
  } catch {
    return null;
  }
}

async function findFavicon(origin) {
  const candidates = [];
  const site = await fetchSite(origin);
  if (site) candidates.push(...parseIcons(site.html, site.url));
  candidates.push({ url: origin + '/favicon.ico', score: 0 });

  for (const candidate of candidates) {
    const image = candidate.data ? decodeDataUrl(candidate.data) : await fetchImage(candidate.url);
    if (image) return image;
  }
  return null;
}

function imageResponse(entry, found, method) {
  const ttl = found ? FOUND_TTL_SECS : MISS_TTL_SECS;
  const headers = {
    'Content-Type': entry.type,
    'Cache-Control': `public, max-age=${ttl}, s-maxage=${ttl}`,
    'Access-Control-Allow-Origin': '*',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  };
  if (method === 'HEAD') {
    headers['Content-Length'] = String(entry.body.length);
    return new Response(null, { status: 200, headers });
  }
  return new Response(entry.body, { status: 200, headers });
}

export async function handle(request, env, url, path) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail('Method not allowed', 405);
  if (path && path !== '/') return fail('Not found', 404);

  const raw = (url.searchParams.get('url') || url.searchParams.get('domain') || '').trim();
  if (!raw) return fail('url parameter is required', 400);
  if (raw.length > 2048) return fail('URL is too long', 400);

  const origin = originOf(raw);
  if (!origin) return fail('Invalid or private URL', 400);

  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const cacheKey = new Request(`${url.origin}/favicon?cache=${encodeURIComponent(origin)}`, { method: 'GET' });

  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        if (request.method === 'HEAD') {
          return new Response(null, { status: hit.status, headers: hit.headers });
        }
        return hit;
      }
    } catch {
    }
  }

  const icon = await findFavicon(origin);
  const entry = icon || {
    body: new TextEncoder().encode(FALLBACK_SVG),
    type: 'image/svg+xml',
  };
  const response = imageResponse(entry, !!icon, request.method);

  if (cache && request.method === 'GET') {
    try {
      await cache.put(cacheKey, response.clone());
    } catch {
    }
  }
  return response;
}
