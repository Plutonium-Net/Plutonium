import { json, fail } from '../lib/responses.js';

/*
 * Lyrics proxy: the site asks this Worker for a track's words and the Worker
 * asks the lyric services, so the browser never talks to them directly and
 * repeat lookups are answered from the edge cache.
 *
 * SyncLRC carries word-timed karaoke lyrics, LRCLIB the line-synced and plain
 * text. Both answers are returned as they come, and the client picks the best
 * of the two.
 */
const SYNCLRC = 'https://api.synclrc.dev/lyrics';
const LRCLIB = 'https://lrclib.net/api';

/*
 * SyncLRC sits behind a managed challenge that lets browsers through and
 * challenges plain scripts, so ask with a browser-shaped request. LRCLIB asks
 * callers to identify themselves instead.
 */
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const LRCLIB_UA = 'Plutonium Lyrics Proxy/1.0 (+https://plutoniumnet.work)';

const CACHE_TTL = 60 * 60 * 24;
const UPSTREAM_TIMEOUT = 8000;

function deadline() {
  return typeof AbortSignal !== 'undefined' && AbortSignal.timeout
    ? AbortSignal.timeout(UPSTREAM_TIMEOUT)
    : undefined;
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function pickLrclib(entry) {
  if (!entry) return null;
  const synced = typeof entry.syncedLyrics === 'string' ? entry.syncedLyrics : '';
  const plain = typeof entry.plainLyrics === 'string' ? entry.plainLyrics : '';
  if (!synced && !plain) return null;
  return { syncedLyrics: synced || null, plainLyrics: plain || null };
}

async function fetchSynclrc(params, signal) {
  const query = new URLSearchParams({ track: params.track, artist: params.artist });
  if (params.album) query.set('album', params.album);
  if (params.duration) query.set('duration', params.duration);

  try {
    const response = await fetch(`${SYNCLRC}?${query.toString()}`, {
      headers: {
        'user-agent': BROWSER_UA,
        accept: 'application/json',
        'accept-language': 'en',
      },
      signal,
    });
    if (!response.ok) return null;

    const body = await readJson(response);
    if (!body || body.success === false) return null;

    const karaoke = typeof body.karaoke === 'string' && body.karaoke.trim() ? body.karaoke : null;
    const synced = typeof body.synced === 'string' && body.synced.trim() ? body.synced : null;
    const plain = typeof body.plain === 'string' && body.plain.trim() ? body.plain : null;
    if (!karaoke && !synced && !plain) return null;

    return { id: body.id ?? null, karaoke, synced, plain };
  } catch {
    return null;
  }
}

async function fetchLrclib(params, signal) {
  const headers = { 'user-agent': LRCLIB_UA, accept: 'application/json' };

  const exact = new URLSearchParams({ artist_name: params.artist, track_name: params.track });
  if (params.album) exact.set('album_name', params.album);
  if (params.duration) exact.set('duration', params.duration);

  try {
    const response = await fetch(`${LRCLIB}/get?${exact.toString()}`, { headers, signal });
    if (response.ok) {
      const entry = pickLrclib(await readJson(response));
      if (entry) return entry;
    }
  } catch {
    // Fall through to the looser search.
  }

  /* Titles carry features and edits, so a search is the second chance. */
  const search = new URLSearchParams({ artist_name: params.artist, track_name: params.track });
  try {
    const response = await fetch(`${LRCLIB}/search?${search.toString()}`, { headers, signal });
    if (!response.ok) return null;

    const list = await readJson(response);
    if (!Array.isArray(list)) return null;

    let plain = null;
    for (const entry of list) {
      const picked = pickLrclib(entry);
      if (!picked) continue;
      if (picked.syncedLyrics) return picked;
      if (!plain) plain = picked;
    }
    return plain;
  } catch {
    return null;
  }
}

function cacheKey(params) {
  const key = new URL('https://lyrics.cache.plutoniumnet.work/lyrics');
  for (const [name, value] of Object.entries(params)) {
    if (value) key.searchParams.set(name, value);
  }
  return key.toString();
}

function edgeCache() {
  try {
    return typeof caches !== 'undefined' && caches.default ? caches.default : null;
  } catch {
    return null;
  }
}

export async function handle(request, env, url) {
  if (request.method !== 'GET') return fail('Method not allowed', 405);

  const track = (url.searchParams.get('track') || url.searchParams.get('title') || '').trim();
  const artist = (url.searchParams.get('artist') || '').trim();
  if (!track || !artist) return fail('track and artist are required', 400);

  const duration = (url.searchParams.get('duration') || '').trim();
  const params = {
    track,
    artist,
    album: (url.searchParams.get('album') || '').trim(),
    duration: /^\d+$/.test(duration) ? duration : '',
  };

  const cache = edgeCache();
  const key = cacheKey(params);
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }

  const signal = deadline();
  const [synclrc, lrclib] = await Promise.all([
    fetchSynclrc(params, signal),
    fetchLrclib(params, signal),
  ]);

  if (!synclrc && !lrclib) return fail('No lyrics found for this track', 404);

  const response = json(
    { track, artist, synclrc, lrclib },
    200,
    { 'Cache-Control': `public, max-age=${CACHE_TTL}` },
  );

  if (cache) {
    try {
      await cache.put(key, response.clone());
    } catch {
      // A failed cache write still leaves a good answer.
    }
  }

  return response;
}
