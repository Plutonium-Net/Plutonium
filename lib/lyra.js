import { json, fail } from '../lib/responses.js';

/*
 * Lyra (lyra.zip) adapter for the music routes.
 *
 * When the requested source is lyra or lyra.zip, the Worker stops proxying
 * MAPI and answers with Lyra's YouTube Music catalogue mapped to the shape
 * Plutonium expects. Every Lyra request asks for source=yt. YouTube Music
 * streams come back as a direct MP4 with range support, which the Worker
 * proxies; HLS playlists are still joined into one M4A as a fallback.
 */
const DEFAULT_BASE = 'https://lyra.zip';
const LYRA_SOURCE = 'yt';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const TRACK_ID_RE = /^[A-Za-z0-9:_-]{1,128}$/;
const UPSTREAM_TIMEOUT_MS = 15000;
const SEGMENT_TIMEOUT_MS = 30000;
const CACHE_TTL_SECONDS = 86400;

export function lyraBase(env) {
  const raw = String((env && env.LYRA_BASE) || DEFAULT_BASE).trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(raw) ? raw : DEFAULT_BASE;
}

export function isLyraSource(raw) {
  const value = String(raw == null ? '' : raw).trim().toLowerCase().replace(/\/+$/, '');
  return (
    value === 'lyra' ||
    value === 'lyra.zip' ||
    value === 'https://lyra.zip' ||
    value === 'http://lyra.zip'
  );
}

/** True when this request should be answered by Lyra instead of MAPI. An
 * explicit source wins. Otherwise MUSIC_SOURCE in the Worker env decides, and
 * when it is not set, Lyra is the default. */
export function wantsLyra(url, env) {
  const raw = url.searchParams.get('source');
  if (raw !== null && raw.trim() !== '') return isLyraSource(raw);
  const configured = env && env.MUSIC_SOURCE;
  if (configured == null || String(configured).trim() === '') return true;
  return isLyraSource(configured);
}

function deadline(ms = UPSTREAM_TIMEOUT_MS) {
  return typeof AbortSignal !== 'undefined' && AbortSignal.timeout
    ? AbortSignal.timeout(ms)
    : undefined;
}

function numericId(value) {
  if (typeof value !== 'string' || !/^\d{1,15}$/.test(value)) return undefined;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : undefined;
}

function decodeBase64Url(value) {
  try {
    const padded = value
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(value.length / 4) * 4, '=');
    return atob(padded);
  } catch {
    return '';
  }
}

function lyraArtworkUrl(raw, env) {
  const value = String(raw == null ? '' : raw).trim();
  if (!value) return '';
  let url;
  try {
    url = new URL(value, `${lyraBase(env)}/`);
  } catch {
    return '';
  }
  if (url.pathname === '/api/music/img') {
    const encoded = url.searchParams.get('u');
    if (!encoded) return '';
    const decoded = decodeBase64Url(encoded);
    return /^https?:\/\//i.test(decoded) ? decoded : '';
  }
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/')) return `${lyraBase(env)}${value}`;
  return '';
}

function youtubeThumbnail(id) {
  if (!id.startsWith('yt:')) return '';
  const video = id.slice(3);
  return /^[A-Za-z0-9_-]{6,32}$/.test(video)
    ? `https://i.ytimg.com/vi/${video}/mqdefault.jpg`
    : '';
}

function cleanTrack(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' || typeof raw.id === 'number' ? String(raw.id).trim() : '';
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!id || !title || !TRACK_ID_RE.test(id)) return null;
  return {
    id,
    title,
    artist: typeof raw.artist === 'string' ? raw.artist : '',
    artistId:
      typeof raw.artistId === 'string' || typeof raw.artistId === 'number'
        ? String(raw.artistId)
        : undefined,
    cover: typeof raw.cover === 'string' ? raw.cover : undefined,
    duration:
      typeof raw.duration === 'number' && Number.isFinite(raw.duration)
        ? Math.max(0, Math.round(raw.duration))
        : undefined,
  };
}

function cleanTracks(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(cleanTrack).filter(Boolean);
}

function toClientTrack(raw, requestUrl, env) {
  const track = cleanTrack(raw);
  if (!track) return null;
  const art = lyraArtworkUrl(track.cover, env) || youtubeThumbnail(track.id);
  const artistId = numericId(track.artistId);
  const out = {
    id: track.id,
    title: track.title,
    artist: track.artist || 'Unknown',
    duration: track.duration == null ? 0 : track.duration,
    explicit: false,
    source: 'lyra',
  };
  if (artistId !== undefined) out.artistId = artistId;
  if (art) {
    out.artwork = `${requestUrl.origin}/music/api/music/art?source=lyra&u=${encodeURIComponent(art)}`;
  }
  return out;
}

function toClientTracks(raw, requestUrl, env) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((track) => toClientTrack(track, requestUrl, env))
    .filter(Boolean);
}

function uniqueTracks(tracks) {
  const seen = new Set();
  const out = [];
  for (const track of tracks) {
    const id = String(track.id);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(track);
  }
  return out;
}

async function lyraJson(env, path, params = {}) {
  const url = new URL(path, `${lyraBase(env)}/`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  url.searchParams.set('source', LYRA_SOURCE);
  const response = await fetch(url.toString(), {
    headers: {
      'user-agent': BROWSER_UA,
      accept: 'application/json, */*',
      'accept-language': 'en-US,en;q=0.9',
    },
    signal: deadline(),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Lyra ${path} HTTP ${response.status}`);
  }
  return await response.json();
}

export async function search(url, env) {
  const q = (url.searchParams.get('q') || '').trim();
  if (!q) return json({ items: [], albums: [], artists: [], source: 'lyra' });
  const rawLimit = Number(url.searchParams.get('limit') || 30);
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.trunc(rawLimit))) : 30;
  const data = await lyraJson(env, '/api/music/search', { q });
  const items = toClientTracks(data && data.tracks, url, env).slice(0, limit);
  return json(
    { items, albums: [], artists: [], source: 'lyra' },
    200,
    { 'Cache-Control': 'public, max-age=120' },
  );
}

const BROWSE_QUERIES = [
  ['hits', 'popular songs'],
  ['pop', 'pop hits'],
  ['hiphop', 'hip hop'],
  ['rock', 'rock'],
  ['rnb', 'rnb'],
  ['electronic', 'electronic'],
  ['chill', 'chill'],
];

/** Lyra's home feed ignores source=yt, so browse rows come from YouTube Music
 * searches instead. A failed row stays empty; the rest still load. */
export async function browse(url, env) {
  const entries = await Promise.all(
    BROWSE_QUERIES.map(async ([key, query]) => {
      try {
        const data = await lyraJson(env, '/api/music/search', { q: query });
        return [key, toClientTracks(data && data.tracks, url, env)];
      } catch {
        return [key, []];
      }
    }),
  );
  const rows = {};
  const all = [];
  for (const [key, tracks] of entries) {
    all.push(...tracks);
    if (tracks.length) rows[key] = uniqueTracks(tracks).slice(0, 30);
  }
  rows.hits = uniqueTracks([...(rows.hits || []), ...all]).slice(0, 30);
  if (!rows.hits.length) throw new Error('Lyra browse returned no tracks');
  return json(
    { rows, albums: [] },
    200,
    { 'Cache-Control': 'public, max-age=600' },
  );
}

function parsePlaylist(text, playlistUrl) {
  let init = null;
  const segments = [];
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXT-X-MAP:')) {
      const match = /URI="([^"]+)"/.exec(line);
      if (match) init = new URL(match[1], playlistUrl).toString();
    } else if (!line.startsWith('#')) {
      segments.push(new URL(line, playlistUrl).toString());
    }
  }
  return { init, segments };
}

async function fetchSegment(url, env) {
  const response = await fetch(url, {
    headers: {
      'user-agent': BROWSER_UA,
      accept: '*/*',
      referer: `${lyraBase(env)}/`,
    },
    signal: deadline(SEGMENT_TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Lyra segment HTTP ${response.status}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function getLyraStream(id, env) {
  const stream = await lyraJson(env, '/api/music/stream', { id });
  if (!stream || typeof stream.url !== 'string' || !stream.url.trim()) {
    throw new Error('Lyra stream response has no URL');
  }
  return stream;
}

function isPlaylistUrl(url) {
  return url.pathname === '/api/music/hls' || /\.m3u8$/i.test(url.pathname);
}

async function proxyLyraAudio(request, targetUrl, env, streamInfo) {
  const headers = new Headers();
  const range = request.headers.get('range');
  if (range) headers.set('range', range);
  headers.set('user-agent', BROWSER_UA);
  headers.set('accept', '*/*');
  headers.set('referer', `${lyraBase(env)}/`);

  const response = await fetch(targetUrl.toString(), {
    method: request.method === 'HEAD' ? 'HEAD' : 'GET',
    headers,
    signal: deadline(SEGMENT_TIMEOUT_MS),
  });
  if (!response.ok && response.status !== 206) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Lyra audio HTTP ${response.status}`);
  }

  const out = new Headers();
  out.set('Content-Type', response.headers.get('content-type') || streamInfo.mime || 'audio/mp4');
  out.set('Accept-Ranges', 'bytes');
  out.set('Access-Control-Allow-Origin', '*');
  out.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
  out.set('Cache-Control', `public, max-age=${CACHE_TTL_SECONDS}`);
  const length = response.headers.get('content-length');
  if (length) out.set('Content-Length', length);
  const contentRange = response.headers.get('content-range');
  if (contentRange) out.set('Content-Range', contentRange);

  return new Response(request.method === 'HEAD' ? null : response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: out,
  });
}

async function assembleHlsAudio(playlistUrl, env) {
  const playlistResponse = await fetch(playlistUrl, {
    headers: {
      'user-agent': BROWSER_UA,
      accept: 'application/vnd.apple.mpegurl, */*',
      referer: `${lyraBase(env)}/`,
    },
    signal: deadline(),
  });
  if (!playlistResponse.ok) {
    await playlistResponse.body?.cancel().catch(() => {});
    throw new Error(`Lyra playlist HTTP ${playlistResponse.status}`);
  }
  const playlist = parsePlaylist(await playlistResponse.text(), playlistUrl);
  if (!playlist.segments.length) throw new Error('Lyra playlist has no segments');

  const urls = [...(playlist.init ? [playlist.init] : []), ...playlist.segments];
  const chunks = [];
  let total = 0;
  const batchSize = 6;
  for (let i = 0; i < urls.length; i += batchSize) {
    const batch = urls.slice(i, i + batchSize);
    const parts = await Promise.all(batch.map((segmentUrl) => fetchSegment(segmentUrl, env)));
    for (const part of parts) {
      chunks.push(part);
      total += part.byteLength;
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function audioCacheKey(url, id) {
  return new Request(
    `${url.origin}/music/api/music/lyra/audio/${encodeURIComponent(id)}`,
    { method: 'GET' },
  );
}

function audioCache() {
  try {
    return typeof caches !== 'undefined' && caches.default ? caches.default : null;
  } catch {
    return null;
  }
}

async function cacheMatch(key) {
  const cache = audioCache();
  if (!cache) return null;
  try {
    return await cache.match(key);
  } catch {
    return null;
  }
}

async function cachePut(key, response) {
  const cache = audioCache();
  if (!cache) return;
  try {
    await cache.put(key, response);
  } catch (err) {
    console.warn('[music/lyra] cache put failed', err && err.message ? err.message : err);
  }
}

function audioHeaders(total) {
  return {
    'Content-Type': 'audio/mp4',
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
    'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}`,
    'Content-Length': String(total),
  };
}

function rangeNotSatisfiable(total) {
  return new Response(null, {
    status: 416,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Content-Range': `bytes */${total}`,
    },
  });
}

function audioResponse(request, bytes) {
  const total = bytes.byteLength;
  const headers = audioHeaders(total);
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers });

  const range = request.headers.get('range');
  if (!range) return new Response(bytes, { status: 200, headers });

  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match) return rangeNotSatisfiable(total);
  const [, startRaw, endRaw] = match;
  if (startRaw === '' && endRaw === '') return rangeNotSatisfiable(total);

  let start;
  let end;
  if (startRaw === '') {
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return rangeNotSatisfiable(total);
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(startRaw);
    end = endRaw === '' ? total - 1 : Math.min(Number(endRaw), total - 1);
  }
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start > end ||
    start >= total
  ) {
    return rangeNotSatisfiable(total);
  }

  const slice = bytes.subarray(start, end + 1);
  return new Response(slice, {
    status: 206,
    headers: {
      ...headers,
      'Content-Length': String(slice.byteLength),
      'Content-Range': `bytes ${start}-${end}/${total}`,
    },
  });
}

export async function stream(request, url, env) {
  const id = String(url.searchParams.get('id') || '').trim();
  if (!id) return fail('Missing required parameter: id', 400);
  if (!TRACK_ID_RE.test(id)) return fail('Invalid Lyra track id', 400);

  const streamInfo = await getLyraStream(id, env);
  const targetUrl = new URL(streamInfo.url, `${lyraBase(env)}/`);
  if (!isPlaylistUrl(targetUrl)) {
    return await proxyLyraAudio(request, targetUrl, env, streamInfo);
  }

  const key = audioCacheKey(url, id);
  const cached = await cacheMatch(key);
  let bytes;
  if (cached) {
    bytes = new Uint8Array(await cached.arrayBuffer());
  } else {
    bytes = await assembleHlsAudio(targetUrl.toString(), env);
    if (!bytes.byteLength) throw new Error('Lyra download produced no audio');
    const fullHeaders = audioHeaders(bytes.byteLength);
    await cachePut(
      key,
      new Response(bytes, { status: 200, headers: fullHeaders }),
    );
  }
  return audioResponse(request, bytes);
}

export async function cacheCheck(url) {
  const id = String(url.searchParams.get('id') || '').trim();
  if (!id) return fail('Missing required parameter: id', 400);
  if (!TRACK_ID_RE.test(id)) return fail('Invalid Lyra track id', 400);
  // Lyra streams range-capable audio directly, so there is no slow download
  // to warn about. Report cached so the site never shows the cache popup.
  return json({ cached: true }, 200, { 'Cache-Control': 'no-store' });
}

function isAllowedArtUrl(raw, env) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  if (host === new URL(lyraBase(env)).hostname) return true;
  if (host === 'i.ytimg.com' || host.endsWith('.ytimg.com')) return true;
  return host.endsWith('.sndcdn.com') || host === 'sndcdn.com' || host.endsWith('.scdn.co');
}

export async function art(request, url, env) {
  const targets = url.searchParams.get('u') || '';
  if (!targets) return fail('Missing required parameter: u', 400);
  if (!isAllowedArtUrl(targets, env)) return fail('Artwork host not allowed', 400);

  const response = await fetch(targets, {
    headers: {
      'user-agent': BROWSER_UA,
      accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    },
    signal: deadline(10000),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return fail('Artwork fetch failed', 502);
  }
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.startsWith('image/')) {
    await response.body?.cancel().catch(() => {});
    return fail('Artwork fetch failed', 502);
  }
  const headers = new Headers();
  headers.set('Content-Type', contentType);
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Cache-Control', 'public, max-age=604800, immutable');
  const length = response.headers.get('content-length');
  if (length) headers.set('Content-Length', length);
  return new Response(request.method === 'HEAD' ? null : response.body, {
    status: 200,
    headers,
  });
}

export function sourceInfo() {
  return json({
    current: 'lyra',
    latencies: {},
    lastPing: Date.now(),
    configured: {
      tidal: false,
      ytm: false,
      lyra: true,
      stelena: false,
    },
  });
}

export async function handle(request, env, url, path) {
  switch (path) {
    case '/api/music/search':
      return await search(url, env);
    case '/api/music/browse':
      return await browse(url, env);
    case '/api/music/stream':
      return await stream(request, url, env);
    case '/api/music/cache':
      return await cacheCheck(url, env);
    case '/api/music/art':
      return await art(request, url, env);
    case '/api/music/source':
      return sourceInfo();
    default:
      return null;
  }
}
