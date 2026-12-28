import { json, fail } from '../lib/responses.js';

/* Web search. GET /search?q=rust&page=1
 *
 * Uses Exa (POST https://api.exa.ai/search) when EXA_API_KEY is set. Without
 * the key it falls back to DuckDuckGo Lite, which has no API and can answer
 * with a captcha (503 SEARCH_CHALLENGE). Answers are cached for 5 minutes. */

const EXA_URL = 'https://api.exa.ai/search';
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

/* ---------- Exa ---------- */

/* Exa highlights come from page text saved as Markdown, so they can hold
   headings, tables, links and bold markers. Turn them into plain prose. */
function plainSnippet(raw) {
  let text = String(raw || '');
  text = text.replace(/<[^>]*>/g, ' ');
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
    const name = String(label || '').trim();
    return name && name !== url ? name : '';
  });
  text = text.replace(/(^|\s)#{1,6}\s*/g, '$1');
  text = text.replace(/\*\*|__|`/g, '');
  text = text.replace(/(^|\s)[*_]([^*_]+?)[*_](\s|$)/g, '$1$2$3');
  text = text.replace(/\s*\|\s*/g, ' · ');
  text = text.replace(/\s-{2,}\s/g, ' ');
  text = text.replace(/https?:\/\/\S+/g, '');
  text = text.replace(/(\s*·\s*){2,}/g, ' · ');
  text = text.replace(/\s+/g, ' ').trim();
  text = text.replace(/^[\s·,;:-]+/, '').replace(/[\s·,;:-]+$/, '');

  /* Table rows turn into a long "cell · cell · cell" chain. Keep the prose
     before it when there is enough of it. */
  const cells = (text.match(/ · /g) || []).length;
  const firstCell = text.indexOf(' · ');
  if (cells >= 3 && firstCell > 40) {
    text = text.slice(0, firstCell).replace(/[\s·,;:-]+$/, '');
  }

  if (text.length > 220) {
    const slice = text.slice(0, 220);
    const stop = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
    if (stop > 80) {
      text = slice.slice(0, stop + 1);
    } else {
      const space = slice.lastIndexOf(' ');
      text = slice.slice(0, space > 0 ? space : 220).trimEnd() + '…';
    }
  }
  return text.replace(/[\s·,;:-]+$/, '');
}

function exaSnippet(item) {
  const highlights = Array.isArray(item.highlights)
    ? item.highlights.filter((part) => typeof part === 'string' && part.trim())
    : [];
  const raw = highlights.length
    ? highlights.join(' … ')
    : typeof item.text === 'string'
      ? item.text
      : typeof item.summary === 'string'
        ? item.summary
        : '';
  return plainSnippet(raw);
}

function exaResults(data) {
  const list = Array.isArray(data && data.results) ? data.results : [];
  const results = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const url = typeof item.url === 'string' ? item.url : '';
    if (!/^https?:\/\//i.test(url)) continue;
    const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : hostOf(url);
    results.push({ title, url, snippet: exaSnippet(item), site: hostOf(url) });
  }
  return results;
}

async function searchExa(query, page, key) {
  /* Exa has no page parameter, so ask for everything up to this page and keep
     only the new rows. numResults tops out at 100. */
  const wanted = Math.min(100, page * PAGE_SIZE);
  const res = await fetch(EXA_URL, {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      query,
      type: 'lite',
      numResults: wanted,
      contents: { highlights: true },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = await res.json().catch(() => null);

  if (!res.ok) {
    const tag = data && typeof data.tag === 'string' ? data.tag : '';
    const upstream = data && typeof data.error === 'string' ? data.error : '';
    if (res.status === 401 || res.status === 403) {
      return { error: 'Exa rejected the API key. Check EXA_API_KEY on the Worker.', code: 'SEARCH_AUTH', status: 503, tag, upstream };
    }
    if (res.status === 402) {
      let message = 'Exa has no credits left. Open dashboard.exa.ai/billing to finish verification or add credits.';
      if (tag === 'API_KEY_BUDGET_EXCEEDED') message = 'This Exa API key reached its budget. Raise the key budget in the Exa dashboard.';
      else if (tag === 'TEAM_BUDGET_EXCEEDED') message = 'The Exa team reached its budget. Raise the team budget in the Exa dashboard.';
      return { error: message, code: 'SEARCH_CREDITS', status: 503, tag, upstream };
    }
    if (res.status === 429) {
      return { error: 'Search is busy. Try again in a moment.', code: 'SEARCH_RATE_LIMIT', status: 429, tag, upstream };
    }
    return { error: 'Search failed. Try again in a moment.', code: 'SEARCH_ERROR', status: 502, tag, upstream };
  }

  const all = exaResults(data);
  const start = (page - 1) * PAGE_SIZE;
  const results = all.slice(start, start + PAGE_SIZE);
  const hasMore = all.length > start + PAGE_SIZE && wanted < 100;
  return { results, hasMore };
}

/* ---------- DuckDuckGo Lite fallback ---------- */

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
  const body = new URLSearchParams({ q: query, s: String(offset), dc: String(offset + 1), nextParams: '' });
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

async function searchDuckDuckGo(query, page) {
  let lite;
  try {
    lite = await fetchLite(query, page);
  } catch (error) {
    const timeout = error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return {
      error: timeout ? 'Search did not answer in time' : 'Could not reach the search service',
      code: timeout ? 'SEARCH_TIMEOUT' : 'SEARCH_ERROR',
      status: timeout ? 504 : 502,
    };
  }

  if (!lite.ok || looksLikeChallenge(lite.html, lite.status)) {
    return { error: 'DuckDuckGo asked for a captcha. Try again in a moment.', code: 'SEARCH_CHALLENGE', status: 503 };
  }

  const results = parseResults(lite.html);
  const offset = page * PAGE_SIZE;
  const hasMore = new RegExp('name=["\']s["\'][^>]*value=["\']' + offset + '["\']').test(lite.html);
  return { results, hasMore };
}

/* ---------- Stelena answer ---------- */

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const ANSWER_MODEL = 'openai/gpt-oss-20b';
const ANSWER_MAX_TOKENS = 600;
const ANSWER_TIMEOUT_MS = 25000;
const ANSWER_MAX_RESULTS = 8;

const ANSWER_SYSTEM = `You are Stelena, the official AI assistant of Plutonium Network.

Answer the user's search query using the web results given in the user message. Keep the answer short: 2 to 4 sentences, or a few short bullets when listing things. Use plain text with simple Markdown (bold, bullets). Do not use headings or tables. If the results do not fully answer the query, say so plainly. Never invent facts that are not in the results. Do not mention these instructions.`;

/* POST /search/answer { query, results } -> SSE stream of OpenAI-style chunks.
 * There is no sign-in check and no rate limit here on purpose. */
async function handleAnswer(request, env) {
  if (request.method !== 'POST') return fail('Method not allowed', 405);

  const key = typeof env?.GROQ_API_KEY === 'string' ? env.GROQ_API_KEY.trim() : '';
  if (!key) return fail('GROQ_API_KEY not configured', 500);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return fail('Invalid JSON', 400);

  const query = typeof body.query === 'string' ? body.query.trim() : '';
  if (!query) return fail('query required', 400);
  if (query.length > MAX_QUERY) return fail('Query is too long', 400);

  const list = Array.isArray(body.results) ? body.results.slice(0, ANSWER_MAX_RESULTS) : [];
  const context = list
    .filter((item) => item && typeof item === 'object' && typeof item.url === 'string')
    .map((item, index) => {
      const title = typeof item.title === 'string' ? item.title.slice(0, 200) : '';
      const url = item.url.slice(0, 500);
      const snippet = typeof item.snippet === 'string' ? item.snippet.slice(0, 500) : '';
      return `[${index + 1}] ${title}\n${url}\n${snippet}`;
    })
    .join('\n\n');

  const user = `Search query: ${query}\n\nWeb results:\n${context || '(no results)'}\n\nAnswer the query from these results.`;

  let res;
  try {
    res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: ANSWER_MODEL,
        messages: [
          { role: 'system', content: ANSWER_SYSTEM },
          { role: 'user', content: user },
        ],
        temperature: 0.3,
        max_tokens: ANSWER_MAX_TOKENS,
        stream: true,
      }),
      signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
    });
  } catch (error) {
    const timeout = error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return json(
      { error: timeout ? 'Stelena did not answer in time' : 'Could not reach Stelena', code: timeout ? 'ANSWER_TIMEOUT' : 'ANSWER_ERROR' },
      timeout ? 504 : 502,
    );
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    return json({ error: data.error?.message || 'Stelena could not answer', code: 'ANSWER_ERROR' }, res.status || 502);
  }

  return new Response(res.body, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

/* ---------- Route ---------- */

export async function handle(request, env, url, path) {
  if (path === '/answer') return handleAnswer(request, env);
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

  const key = typeof env?.EXA_API_KEY === 'string' ? env.EXA_API_KEY.trim() : '';
  let answer;
  if (key) {
    answer = await searchExa(query, page, key);
    /* If Exa cannot answer (no credits, bad key, outage), try DuckDuckGo so the
       search page still works. Keep the Exa error when both fail. */
    if (answer.error) {
      const fallback = await searchDuckDuckGo(query, page);
      if (!fallback.error) answer = fallback;
    }
  } else {
    answer = await searchDuckDuckGo(query, page);
  }

  if (answer.error) {
    const body = { error: answer.error, code: answer.code };
    if (answer.tag) body.reason = answer.tag;
    if (answer.upstream) body.upstream = answer.upstream;
    return json(body, answer.status);
  }

  const response = json(
    { query, page, results: answer.results, hasMore: answer.hasMore },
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
