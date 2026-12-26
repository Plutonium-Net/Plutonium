import { cache } from './cache.js'
import { config } from './config.js'
import { fetchImage, isAllowedImageUrl, sendImage } from './image.js'
import {
  ATTRIBUTION,
  BROWSABLE,
  PROVIDERS,
  SEARCHABLE,
  browseAll,
  getManga,
  pingAll,
  providerStatus,
  searchAll,
  trending,
} from './providers/index.js'
import { isMangaId, mangadex } from './providers/mangadex.js'
import { clampInt, trimString } from './util.js'

const started = Date.now()

function json(res, status, body, headers = {}) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  })
  res.end(text)
}

function fail(res, status, message, detail) {
  json(res, status, detail ? { error: message, detail } : { error: message })
}

export function originFor(req) {
  if (config.publicBase) return config.publicBase
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()
  const proto = forwarded === 'https' ? 'https' : 'http'
  const host = req.headers.host || `${config.host}:${config.port}`
  return `${proto}://${host}`
}

const statusPage = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>BAPI</title>
<style>
  body { background: #0b0c0d; color: #eef0f2; font: 15px/1.6 system-ui, sans-serif; margin: 0; padding: 48px 24px; }
  main { max-width: 820px; margin: 0 auto; }
  h1 { font-size: 28px; margin: 0 0 4px; }
  h2 { font-size: 16px; margin: 28px 0 10px; color: #c8ccd2; }
  p { color: #a9b0b8; margin: 0 0 18px; }
  code { background: #1a1d20; border-radius: 6px; padding: 2px 6px; color: #eef0f2; }
  ul { padding-left: 18px; margin: 0; }
  li { margin: 4px 0; }
  .pills { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 8px; }
  .pill { border: 1px solid #262b30; background: #131619; border-radius: 999px; padding: 4px 11px; font-size: 12px; color: #949ca5; }
  .pill.on { border-color: #35553f; color: #b5e3c0; }
  .pill.off { border-color: #5a332d; color: #ffb3a6; }
</style>
</head>
<body>
<main>
  <h1>BAPI</h1>
  <p>Books and manga backend for Plutonium. <span id="state">Checking providers…</span></p>
  <div id="providers" class="pills"></div>
  <h2>Routes</h2>
  <ul>
    <li><code>GET /api/books/search?q=&amp;limit=&amp;source=&amp;adult=</code> — search manga. <code>source</code>: mangadex, anilist or all. <code>adult=only</code> returns adult titles only; leave it out for the safe list</li>
    <li><code>GET /api/books/trending?limit=</code> — trending manga from AniList</li>
    <li><code>GET /api/books/browse?source=&amp;limit=&amp;page=&amp;adult=</code> — popular titles per source (mangadex, anilist or all). <code>adult=only</code> returns adult titles only</li>
    <li><code>GET /api/books/manga/:source/:id</code> — details; MangaDex also returns its chapters</li>
    <li><code>GET /api/books/chapter/:id</code> — MangaDex chapter pages with proxy links</li>
    <li><code>GET /api/books/image?u=</code> — image proxy for covers and pages</li>
    <li><code>GET /api/books/source</code> — configured providers</li>
    <li><code>POST /api/books/ping</code> — live provider check</li>
    <li><code>GET /health</code> — health JSON</li>
  </ul>
  <h2>State</h2>
  <p>JSON health: <a href="/health" style="color:#eef0f2">/health</a></p>
</main>
<script>
  fetch('/health').then(function (r) { return r.json(); }).then(function (h) {
    document.getElementById('state').textContent = 'Service up for ' + Math.round(h.uptime_s / 60) + ' min.';
    var box = document.getElementById('providers');
    Object.keys(h.configured || {}).forEach(function (name) {
      var on = !!h.configured[name];
      var pill = document.createElement('span');
      pill.className = 'pill ' + (on ? 'on' : 'off');
      pill.textContent = name + ': ' + (on ? 'on' : 'off');
      box.appendChild(pill);
    });
  }).catch(function () {
    document.getElementById('state').textContent = 'Health check failed.';
  });
</script>
</body>
</html>`

export async function handleRequest(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
  const path = url.pathname
  const method = req.method || 'GET'
  const params = url.searchParams

  if (path === '/' && method === 'GET') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' })
    res.end(statusPage)
    return
  }

  if (path === '/health' && method === 'GET') {
    json(res, 200, {
      status: 'ok',
      service: 'books',
      time: new Date().toISOString(),
      uptime_s: Math.floor((Date.now() - started) / 1000),
      configured: providerStatus(),
      cache: { entries: cache.size },
      attribution: ATTRIBUTION,
    })
    return
  }

  if (path === '/api/books/source' && method === 'GET') {
    json(res, 200, {
      current: 'all',
      configured: providerStatus(),
      providers: Object.keys(PROVIDERS),
      searchable: SEARCHABLE,
      browsable: BROWSABLE,
      attribution: ATTRIBUTION,
    })
    return
  }

  if (path === '/api/books/search' && method === 'GET') {
    const q = trimString(params.get('q'), 120)
    if (!q) {
      fail(res, 400, 'Missing q')
      return
    }
    const limit = clampInt(params.get('limit'), { min: 1, max: 25, fallback: 12 })
    const source = trimString(params.get('source'), 20).toLowerCase() || undefined
    const adult = params.get('adult') === 'only' ? 'only' : 'off'
    const result = await searchAll(q, { limit, source, adult })
    json(res, 200, { query: q, limit, ...result, attribution: ATTRIBUTION })
    return
  }

  if (path === '/api/books/browse' && method === 'GET') {
    const limit = clampInt(params.get('limit'), { min: 1, max: 25, fallback: 24 })
    const page = clampInt(params.get('page'), { min: 1, max: 1000, fallback: 1 })
    const source = trimString(params.get('source'), 20).toLowerCase() || undefined
    const adult = params.get('adult') === 'only' ? 'only' : 'off'
    const result = await browseAll({ source, limit, page, adult })
    json(res, 200, { ...result, attribution: ATTRIBUTION })
    return
  }

  if (path === '/api/books/trending' && method === 'GET') {
    const limit = clampInt(params.get('limit'), { min: 1, max: 25, fallback: 12 })
    const result = await trending({ limit })
    json(res, 200, { source: 'anilist', limit, ...result, attribution: ATTRIBUTION })
    return
  }

  if (path.startsWith('/api/books/manga/') && method === 'GET') {
    const parts = path.slice('/api/books/manga/'.length).split('/').filter(Boolean)
    if (parts.length !== 2) {
      fail(res, 400, 'Use /api/books/manga/:source/:id')
      return
    }
    const source = decodeURIComponent(parts[0]).toLowerCase()
    const id = decodeURIComponent(parts[1])
    const options = {
      lang: trimString(params.get('lang'), 12) || undefined,
      limit: clampInt(params.get('limit'), { min: 1, max: 100, fallback: 30 }),
      offset: clampInt(params.get('offset'), { min: 0, max: 100000, fallback: 0 }),
      adult: params.get('adult') === 'only' ? 'only' : 'off',
    }
    const result = await getManga(source, id, options)
    json(res, 200, { ...result, attribution: ATTRIBUTION })
    return
  }

  if (path.startsWith('/api/books/chapter/') && method === 'GET') {
    const id = decodeURIComponent(path.slice('/api/books/chapter/'.length).split('/')[0] || '')
    if (!isMangaId(id)) {
      fail(res, 400, 'MangaDex chapter id is not valid')
      return
    }
    const saver = params.get('quality') === 'saver' || params.get('dataSaver') === '1'
    const result = await mangadex.getChapterPages(id, { saver })
    const origin = originFor(req)
    json(res, 200, {
      ...result,
      pages: result.pages.map((page) => ({
        ...page,
        proxy: `${origin}/api/books/image?u=${encodeURIComponent(page.url)}`,
      })),
    })
    return
  }

  if (path === '/api/books/image' && method === 'GET') {
    const target = params.get('u') || ''
    if (!target) {
      fail(res, 400, 'Missing u')
      return
    }
    if (!isAllowedImageUrl(target)) {
      fail(res, 403, 'Image host is not allowed')
      return
    }
    const image = await fetchImage(target)
    sendImage(res, image)
    return
  }

  if (path === '/api/books/ping' && method === 'POST') {
    const providers = await pingAll()
    json(res, 200, { time: new Date().toISOString(), providers })
    return
  }

  fail(res, 404, 'Not found')
}
