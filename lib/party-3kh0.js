/*
 * Workaround for 3kh0 games on Chirp (for example Basket Random).
 *
 * Chirp's court page for these games keeps the 3kh0 site script
 * <script src="/js/main.js">. On our origin that root path is the site, not
 * the game. Chirp also returns 404 for the game files under
 * /game-assets/3kh0-assets--*. This module removes the broken root script and
 * serves the missing files from a public copy of the 3kh0 assets.
 */

const ASSET_PATH = /^\/game-assets\/(3kh0-assets--[a-z0-9-]+)\/game\/(.+)$/;
const ASSET_REQUEST = /\/play\/asset\/([A-Za-z0-9_-]+)$/;
const COURT_PAGE = /\/play\/[A-Z2-9]{8}\/(?:court|wait)$/;
const BASE_3KH0 = /<base href="\/game-assets\/3kh0-assets--[a-z0-9-]+\/game\/">/i;
const ROOT_MAIN = /<script\b[^>]*\bsrc=["']\/js\/main\.js["'][^>]*>\s*<\/script>\s*/gi;
const MIRRORS = [
  'https://cdn.jsdelivr.net/gh/GalacticNetwork/3kh0-assets@main/',
  'https://raw.githubusercontent.com/GalacticNetwork/3kh0-assets/main/',
];

const TYPES = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'application/javascript; charset=utf-8',
  mjs: 'application/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  wasm: 'application/wasm',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  xml: 'application/xml',
  txt: 'text/plain; charset=utf-8',
};

function contentType(file, fallback) {
  const ext = (/([^./?#]+)$/.exec(file)?.[1] || '').toLowerCase();
  if (TYPES[ext]) return TYPES[ext];
  if (fallback && !/^text\/plain\b/i.test(fallback)) return fallback;
  return 'application/octet-stream';
}

function decodeBase64url(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '==='.slice((base64.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

// Remove the 3kh0 site shell script. Chirp already injects the game runtime.
export function fix3kh0Html(html) {
  if (!BASE_3KH0.test(html)) return html;
  return html.replace(ROOT_MAIN, '');
}

// Return the path in the public mirror for a Chirp asset request, or ''.
export function mirrorAssetFor(url) {
  const match = ASSET_REQUEST.exec(url.pathname);
  if (!match) return '';

  let path;
  try {
    path = decodeBase64url(match[1]);
  } catch {
    return '';
  }

  const asset = ASSET_PATH.exec(path);
  if (!asset) return '';
  const folder = asset[1].slice('3kh0-assets--'.length);
  const rest = asset[2];
  if (!folder || rest.length > 1500) return '';

  const parts = rest.split('/');
  if (parts.some(part => !part || part === '.' || part === '..')) return '';
  return folder + '/' + parts.map(encodeURIComponent).join('/');
}

export async function serveMirrorAsset(file, fetchImpl = fetch) {
  if (!file) return null;
  for (const base of MIRRORS) {
    let response;
    try {
      response = await fetchImpl(base + file, { method: 'GET' });
    } catch {
      continue;
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {});
      continue;
    }
    const headers = new Headers();
    headers.set('Content-Type', contentType(file, response.headers.get('content-type')));
    headers.set('Cache-Control', 'public, max-age=86400');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(response.body, { status: 200, headers });
  }
  return null;
}

export function createPartySend(fetchImpl = fetch) {
  return async function send(input, init = {}) {
    const options = init.redirect === 'error' ? { ...init, redirect: 'manual' } : init;
    const url = new URL(String(input));
    const response = await fetchImpl(input, options);

    if (response.status === 404) {
      const file = mirrorAssetFor(url);
      const fallback = await serveMirrorAsset(file, fetchImpl);
      if (fallback) {
        console.error('[party] 3kh0 mirror', file);
        return fallback;
      }
    }

    if (!response.ok) {
      console.error('[party] upstream', url.pathname, response.status);
      return response;
    }

    if (COURT_PAGE.test(url.pathname) && (response.headers.get('content-type') || '').includes('text/html')) {
      const html = await response.text();
      const fixed = fix3kh0Html(html);
      if (fixed !== html) {
        const headers = new Headers(response.headers);
        headers.delete('content-length');
        headers.delete('content-encoding');
        console.error('[party] fixed 3kh0 court page', url.pathname);
        return new Response(fixed, { status: response.status, statusText: response.statusText, headers });
      }
      return new Response(html, { status: response.status, statusText: response.statusText, headers: response.headers });
    }

    return response;
  };
}
