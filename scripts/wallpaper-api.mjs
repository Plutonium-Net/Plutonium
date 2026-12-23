/* Wallpaper Engine backend for Plutonium (dev and preview servers).
 *
 * Serves:
 *   GET /api/wallhaven/search?q=&batch=   50 Wallhaven wallpapers per batch
 *   GET /api/wallhaven/names?ids=a,b,c    names for ids (global cache first)
 *   GET /api/image?url=...                Wallhaven image proxy (same origin)
 *
 * Names are cached in one global file (wallpaper-engine-clone/wallhaven-names.json)
 * plus memory. Once a wallpaper id has a name, no other user or request ever
 * fetches its detail from Wallhaven again.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const NAMES_FILE = path.join(ROOT, 'wallpaper-engine-clone', 'wallhaven-names.json')
const USER_AGENT = 'PlutoniumWallpaperEngine/1.0'

const WH_PER_PAGE = 24
const BATCH_SIZE = 50
const PAGE_TTL_MS = 300 * 1000
const MAX_IMAGE_BYTES = 40 * 1024 * 1024
const IMAGE_TTL_MS = 3600 * 1000
const IMAGE_CACHE_BYTES = 96 * 1024 * 1024

/* ------------------------------------------------------------ rate limits */

class RateBucket {
  constructor(limit, windowMs = 60_000) {
    this.limit = limit
    this.windowMs = windowMs
    this.stamps = []
  }
  tryAcquire() {
    const now = Date.now()
    this.stamps = this.stamps.filter((t) => now - t <= this.windowMs)
    if (this.stamps.length < this.limit) {
      this.stamps.push(now)
      return true
    }
    return false
  }
  async acquire(maxWaitMs) {
    const deadline = Date.now() + maxWaitMs
    for (;;) {
      if (this.tryAcquire()) return true
      if (Date.now() >= deadline) return false
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
  }
}

// Wallhaven allows about 45 calls a minute. Search pages keep most of it;
// detail calls (names) use what is left.
const PAGE_BUCKET = new RateBucket(24)
const DETAIL_BUCKET = new RateBucket(21)

/* ----------------------------------------------------------- global names */

/** @type {Map<string, {name: string, size: string}>} */
const NAMES = new Map()
let saveTimer = null

function loadNames() {
  try {
    const raw = JSON.parse(fs.readFileSync(NAMES_FILE, 'utf8'))
    for (const [id, detail] of Object.entries(raw || {})) {
      if (detail && typeof detail.name === 'string' && detail.name) NAMES.set(id, detail)
    }
  } catch {
  }
}

function saveNamesSoon() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    try {
      const out = {}
      for (const [id, detail] of NAMES) out[id] = detail
      fs.mkdirSync(path.dirname(NAMES_FILE), { recursive: true })
      fs.writeFileSync(NAMES_FILE, JSON.stringify(out, null, 0))
    } catch {
    }
  }, 800)
}

loadNames()

async function fetchJson(url, bucket, waitMs) {
  if (bucket) {
    const ok = waitMs > 0 ? await bucket.acquire(waitMs) : bucket.tryAcquire()
    if (!ok) throw new Error('rate budget used up')
  }
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } })
  if (!res.ok) {
    const err = new Error('Wallhaven HTTP ' + res.status)
    err.status = res.status
    throw err
  }
  return res.json()
}

function formatSize(bytes) {
  if (!bytes) return ''
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** Name for one Wallhaven id, from the global cache or the detail API. */
async function resolveName(wid) {
  const cached = NAMES.get(wid)
  if (cached) return cached
  try {
    const raw = await fetchJson(
      'https://wallhaven.cc/api/v1/w/' + encodeURIComponent(wid),
      DETAIL_BUCKET,
      0,
    )
    const data = raw.data || {}
    const tags = (data.tags || []).map((t) => String(t.name || '').trim()).filter(Boolean)
    const name = tags.slice(0, 2).map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(', ')
    const detail = { name, size: formatSize(data.file_size || 0) }
    if (detail.name) {
      NAMES.set(wid, detail)
      saveNamesSoon()
    }
    return detail
  } catch {
    return { name: '', size: '' }
  }
}

/* --------------------------------------------------------- search + pages */

const PAGE_CACHE = new Map()
const SEARCH_CACHE = new Map()

async function wallhavenPage(query, page) {
  const params = new URLSearchParams({
    sorting: 'toplist',
    categories: '111',
    purity: '100',
    atleast: '1920x1080',
    ratios: '16x9',
    page: String(page),
  })
  if (query) params.set('q', query)
  const url = 'https://wallhaven.cc/api/v1/search?' + params.toString()
  const cached = PAGE_CACHE.get(url)
  if (cached && Date.now() - cached.at < PAGE_TTL_MS) return cached.entry
  let raw = null
  let lastError = null
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      raw = await fetchJson(url, PAGE_BUCKET, 65_000)
      break
    } catch (error) {
      lastError = error
      if (error.status === 429) {
        await new Promise((resolve) => setTimeout(resolve, 1500 + attempt * 1500))
        continue
      }
      throw error
    }
  }
  if (!raw) throw lastError || new Error('Wallhaven request failed')
  const meta = raw.meta || {}
  const entry = {
    page: meta.current_page || page,
    lastPage: meta.last_page || page,
    total: meta.total || 0,
    data: raw.data || [],
  }
  PAGE_CACHE.set(url, { at: Date.now(), entry })
  return entry
}

function simplify(item, detail) {
  const res = String(item.resolution || '')
  let width = 0
  let height = 0
  const parts = res.toLowerCase().split('x')
  if (parts.length === 2) {
    width = parseInt(parts[0], 10) || 0
    height = parseInt(parts[1], 10) || 0
  }
  let quality = 'HD'
  if (height >= 2160) quality = '4K UHD'
  else if (height >= 1400) quality = '1440p QHD'
  else if (height >= 1080) quality = 'Full HD'
  const thumbs = item.thumbs || {}
  const wid = String(item.id)
  return {
    id: wid,
    title: detail.name || 'Wallhaven #' + wid,
    preview: thumbs.large || thumbs.original || item.path,
    full: item.path,
    page: item.url,
    resolution: width && height ? `${width} x ${height}` : res,
    quality,
    size: detail.size || '',
    category: String(item.category || 'general').charAt(0).toUpperCase() + String(item.category || 'general').slice(1),
    purity: String(item.purity || 'sfw').toUpperCase(),
    colors: item.colors || [],
  }
}

async function mapLimit(items, limit, worker) {
  const out = new Array(items.length)
  let next = 0
  async function run() {
    for (;;) {
      const index = next
      next += 1
      if (index >= items.length) return
      out[index] = await worker(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
  return out
}

async function wallhavenSearch(query, batch) {
  const batchNo = Math.max(1, batch)
  const key = query + '|' + batchNo
  const cached = SEARCH_CACHE.get(key)
  if (cached && Date.now() - cached.at < PAGE_TTL_MS) return cached.payload
  const start = (batchNo - 1) * BATCH_SIZE
  const end = start + BATCH_SIZE
  const firstPage = Math.floor(start / WH_PER_PAGE) + 1
  const lastPage = Math.floor((end - 1) / WH_PER_PAGE) + 1
  const rawItems = []
  let total = 0
  let whLastPage = 1
  for (let page = firstPage; page <= lastPage; page += 1) {
    const entry = await wallhavenPage(query, page)
    total = entry.total || total
    whLastPage = entry.lastPage || whLastPage
    rawItems.push(...entry.data)
  }
  const offset = start - (firstPage - 1) * WH_PER_PAGE
  const batchItems = rawItems.slice(offset, offset + BATCH_SIZE)
  // Names come from the global cache first; only unknown ids hit Wallhaven.
  const details = await mapLimit(batchItems, 6, (item) => resolveName(String(item.id)))
  const payload = {
    batch: batchNo,
    lastPage: total ? Math.max(1, Math.ceil(total / BATCH_SIZE)) : Math.min(batchNo, whLastPage),
    total,
    items: batchItems.map((item, i) => simplify(item, details[i] || { name: '', size: '' })),
  }
  SEARCH_CACHE.set(key, { at: Date.now(), payload })
  return payload
}

/* ----------------------------------------------------------- image proxy */

const IMAGE_CACHE = new Map() // url -> { at, body: Buffer, type }
let imageBytes = 0

function allowedImageHost(hostname) {
  const host = String(hostname || '').toLowerCase()
  return host === 'wallhaven.cc' || host.endsWith('.wallhaven.cc')
}

async function proxyImage(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw Object.assign(new Error('Bad url'), { status: 400 })
  }
  if (!/^https?:$/.test(parsed.protocol) || !allowedImageHost(parsed.hostname)) {
    throw Object.assign(new Error('Only Wallhaven image URLs are allowed'), { status: 400 })
  }
  const hit = IMAGE_CACHE.get(url)
  if (hit && Date.now() - hit.at < IMAGE_TTL_MS) return hit
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } })
  if (!res.ok) throw Object.assign(new Error('Image request failed'), { status: 502 })
  const type = (res.headers.get('content-type') || '').split(';')[0].trim()
  if (!type.startsWith('image/')) throw Object.assign(new Error('Not an image'), { status: 502 })
  const body = Buffer.from(await res.arrayBuffer())
  if (body.length > MAX_IMAGE_BYTES) throw Object.assign(new Error('Image is too large'), { status: 413 })
  if (IMAGE_CACHE.has(url)) imageBytes -= IMAGE_CACHE.get(url).body.length
  const entry = { at: Date.now(), body, type }
  IMAGE_CACHE.set(url, entry)
  imageBytes += body.length
  while (imageBytes > IMAGE_CACHE_BYTES && IMAGE_CACHE.size > 1) {
    const oldestKey = IMAGE_CACHE.keys().next().value
    const old = IMAGE_CACHE.get(oldestKey)
    IMAGE_CACHE.delete(oldestKey)
    imageBytes -= old.body.length
  }
  return entry
}

/* --------------------------------------------------------------- handler */

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

async function handle(req, res) {
  const url = new URL(req.url || '/', 'http://127.0.0.1')
  if (!url.pathname.startsWith('/api/wallhaven/') && url.pathname !== '/api/image') return false

  if (url.pathname === '/api/wallhaven/search') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 64)
    const rawBatch = url.searchParams.get('batch') || url.searchParams.get('page') || '1'
    const batch = Math.max(1, parseInt(rawBatch, 10) || 1)
    try {
      sendJson(res, 200, await wallhavenSearch(q, batch))
    } catch (error) {
      sendJson(res, 502, { error: 'Wallhaven request failed', detail: String(error?.message || error) })
    }
    return true
  }

  if (url.pathname === '/api/wallhaven/names') {
    const ids = (url.searchParams.get('ids') || '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => /^[a-z0-9]{6}$/i.test(id))
      .slice(0, 100)
    const out = {}
    await mapLimit(ids, 6, async (id) => {
      const detail = await resolveName(id)
      if (detail.name) out[id] = detail.name
    })
    sendJson(res, 200, { names: out })
    return true
  }

  if (url.pathname === '/api/image') {
    const target = url.searchParams.get('url') || ''
    if (!target) {
      sendJson(res, 400, { error: 'Missing url parameter' })
      return true
    }
    try {
      const entry = await proxyImage(target)
      res.writeHead(200, {
        'Content-Type': entry.type,
        'Content-Length': entry.body.length,
        'Cache-Control': 'private, max-age=3600',
      })
      res.end(entry.body)
    } catch (error) {
      sendJson(res, error.status || 502, { error: String(error?.message || error) })
    }
    return true
  }
  return false
}

export function wallpaperApi() {
  const middleware = (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    handle(req, res).then(
      (handled) => {
        if (!handled) next()
      },
      (error) => {
        try {
          sendJson(res, 500, { error: String(error?.message || error) })
        } catch {
        }
      },
    )
  }
  return {
    name: 'plutonium-wallpaper-api',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
  }
}
