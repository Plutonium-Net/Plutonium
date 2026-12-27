import { json, fail } from '../lib/responses.js';

const UPSTREAM = 'https://live.glseries.net/api/v1';
const TIMEOUT_MS = 25000;
const FILTER_RE = /^[a-z0-9_-]{1,40}$/i;

// Proxy to the TGLSC LTSLink API. The token lives in the TGLSC_TOKEN secret,
// so it never reaches the browser. Upstream rate limits and weekly limits are
// shared by every caller of this Worker.
export async function handle(request, env, url, path) {
  if (request.method !== 'GET') return fail('Method not allowed', 405);
  if (path === '/check') return handleCheck(request, env, url);
  if (path === '/filters') return handleFilters();
  return fail('Not found', 404);
}

async function upstreamFetch(target, timeoutMs) {
  try {
    const res = await fetch(target, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch (_) {
      body = { error: 'TGLSC returned a response that is not JSON', code: 'BAD_UPSTREAM' };
    }
    return { ok: res.ok, status: res.status, body };
  } catch (err) {
    const timeout = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return {
      ok: false,
      status: timeout ? 504 : 502,
      body: timeout
        ? { error: 'TGLSC API did not answer in time', code: 'UPSTREAM_TIMEOUT' }
        : { error: 'Could not reach the TGLSC API', code: 'UPSTREAM_ERROR' },
    };
  }
}

async function handleCheck(request, env, url) {
  const token = (env.TGLSC_TOKEN || '').trim();
  if (!token) {
    return json({ error: 'TGLSC_TOKEN is not configured on the API server', code: 'NO_TOKEN_CONFIGURED' }, 503);
  }

  const target = (url.searchParams.get('url') || '').trim();
  if (!target) return json({ error: 'url parameter is required', code: 'MISSING_URL' }, 400);
  if (target.length > 2048) return json({ error: 'URL is too long', code: 'URL_TOO_LONG' }, 400);

  const params = new URLSearchParams({ token, url: target });

  // Optional single filter check, for example /checkurl/check?url=...&filter=fortiguard
  const filter = (url.searchParams.get('filter') || '').trim();
  if (filter) {
    if (!FILTER_RE.test(filter)) return json({ error: 'Invalid filter key', code: 'UNKNOWN_FILTER' }, 400);
    params.set('filter', filter);
  }

  const upstream = await upstreamFetch(`${UPSTREAM}/check?${params.toString()}`, TIMEOUT_MS);
  return json(upstream.body, upstream.status);
}

async function handleFilters() {
  const upstream = await upstreamFetch(`${UPSTREAM}/filters`, 10000);
  if (!upstream.ok) return json(upstream.body, upstream.status);
  return json(upstream.body, 200, { 'Cache-Control': 'public, max-age=3600' });
}
