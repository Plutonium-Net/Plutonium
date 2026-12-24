import { json, fail, corsHeaders } from '../lib/responses.js';
import { rtdbGet, rtdbPut } from '../lib/firebase-admin.js';

/*
 * Wallpaper Engine backend for Plutonium.
 *
 *   GET /wallpaper/search?q=&batch=   50 Wallhaven wallpapers per batch
 *   GET /wallpaper/names?ids=a,b,c    wallpaper names (Firebase cache first)
 *   GET /wallpaper/image?url=...      Wallhaven image proxy
 *
 * Wallhaven does not send CORS headers, so the browser asks this Worker. Names
 * are cached in Firebase Realtime Database under /wallpaper_names/<id>, so a
 * wallpaper name is fetched from Wallhaven only once for every user. Users read
 * the cached names from Firebase first, then only the missing names go to
 * Wallhaven. Search and image answers use the edge cache, and a module memory
 * cache keeps the Wallhaven rate budget low.
 */

const USER_AGENT = 'PlutoniumWallpaperEngine/1.0'
const WH_PER_PAGE = 24
const BATCH_SIZE = 50
const PAGE_TTL_MS = 300 * 1000
const MAX_IMAGE_BYTES = 40 * 1024 * 1024
const IMAGE_TTL_SECONDS = 3600
const SEARCH_TTL_SECONDS = 300
const NAMES_PATH = '/wallpaper_names'
const NAMES_REFRESH_MS = 60 * 1000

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

/* ------------------------------------------------------------------ names */

/** @type {Map<string, {name: string, size: string}>} */
const NAMES = new Map()
let namesLoadedAt = 0
let namesLoad = null

/* One Firebase read fills the local map with every cached name. */
async function refreshNamesFromFirebase(env) {
  if (Date.now() - namesLoadedAt < NAMES_REFRESH_MS) return;
  if (namesLoad) return namesLoad;
  namesLoad = (async () => {
    try {
      const raw = await rtdbGet(env, NAMES_PATH);
      if (raw && typeof raw === 'object') {
        for (const [id, detail] of Object.entries(raw)) {
          if (detail && typeof detail.name === 'string' && detail.name) NAMES.set(id, detail);
        }
      }
    } catch (_) {
      // Keep the memory cache when Firebase is not reachable.
    }
    namesLoadedAt = Date.now();
  })().finally(() => {
    namesLoad = null;
  });
  return namesLoad;
}

async function fetchJson(url, bucket, waitMs) {
  if (bucket) {
    const ok = waitMs > 0 ? await bucket.acquire(waitMs) : bucket.tryAcquire()
    if (!ok) throw new Error('rate budget used up')
  }
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } })
  if (!res.ok) {
    const err = new Error('Wallhaven HTTP ' + res.status)
    err.status = res.status
    const retryAfter = Number(res.headers.get('retry-after'))
    if (Number.isFinite(retryAfter) && retryAfter > 0) err.retryAfterMs = Math.min(retryAfter, 20) * 1000
    throw err
  }
  return res.json()
}

function formatSize(bytes) {
  if (!bytes) return ''
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

async function saveCachedName(env, wid, detail) {
  NAMES.set(wid, detail)
  try {
    await rtdbPut(env, `${NAMES_PATH}/${wid}`, detail)
  } catch (_) {
  }
}

/** Name for one Wallhaven id, from Firebase first, then the detail API. */
async function resolveName(env, wid) {
  await refreshNamesFromFirebase(env)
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
    if (detail.name) await saveCachedName(env, wid, detail)
    return detail
  } catch (_) {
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
  // Wallhaven shares its rate limit with every Cloudflare Worker on the same
  // egress address, so a 429 can come and go. Wait it out.
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      raw = await fetchJson(url, PAGE_BUCKET, 65_000)
      break
    } catch (error) {
      lastError = error
      if (error.status === 429) {
        const wait = error.retryAfterMs || 1500 + attempt * 2000
        await new Promise((resolve) => setTimeout(resolve, wait))
        continue
      }
      throw error
    }
  }
  if (!raw) {
    // Wallhaven rate limit: an older page is better than no wallpapers.
    if (cached) return cached.entry
    throw lastError || new Error('Wallhaven request failed')
  }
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

function keyFor(query, batchNo) {
  return query + '|' + batchNo
}

async function wallhavenSearch(env, query, batch) {
  const batchNo = Math.max(1, batch)
  const key = keyFor(query, batchNo)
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
  // Names come from the Firebase cache only. Unknown names stay blank here and
  // the client asks /wallpaper/names for them in small groups, so one search
  // does not spend the whole Wallhaven rate budget on 50 detail calls.
  await refreshNamesFromFirebase(env)
  const details = batchItems.map((item) => NAMES.get(String(item.id)) || { name: '', size: '' })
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

function allowedImageHost(hostname) {
  const host = String(hostname || '').toLowerCase()
  return host === 'wallhaven.cc' || host.endsWith('.wallhaven.cc')
}

function edgeCache() {
  try {
    return caches.default
  } catch (_) {
    return null
  }
}

/* --------------------------------------------------------------- handler */

export async function handle(request, env, url, path) {
  const rest = String(path || '').replace(/^\/+/, '').replace(/\/+$/, '')

  if (rest === 'search') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 64)
    const rawBatch = url.searchParams.get('batch') || url.searchParams.get('page') || '1'
    const batch = Math.max(1, parseInt(rawBatch, 10) || 1)
    const cache = edgeCache()
    const cacheKey = new Request(`https://api.plutoniumnet.work/wallpaper/search?q=${encodeURIComponent(q)}&batch=${batch}`, { method: 'GET' })
    if (cache) {
      const hit = await cache.match(cacheKey).catch(() => null)
      if (hit) return hit
    }
    try {
      const payload = await wallhavenSearch(env, q, batch)
      const response = json(payload, 200, { 'Cache-Control': `public, max-age=${SEARCH_TTL_SECONDS}` })
      if (cache) await cache.put(cacheKey, response.clone()).catch(() => {})
      return response
    } catch (error) {
      // Keep a good answer in front of users when Wallhaven is rate limited.
      const stale = SEARCH_CACHE.get(keyFor(q, batch))
      if (stale) return json(stale.payload, 200, { 'Cache-Control': 'no-store' })
      return json({ error: 'Wallhaven request failed', detail: String(error?.message || error) }, 502)
    }
  }

  if (rest === 'names') {
    const ids = (url.searchParams.get('ids') || '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => /^[a-z0-9]{6}$/i.test(id))
      .slice(0, 100)
    // Read the cached names from Firebase first; only the missing ones go to
    // Wallhaven.
    await refreshNamesFromFirebase(env)
    const out = {}
    const missing = []
    for (const id of ids) {
      const hit = NAMES.get(id)
      if (hit && hit.name) out[id] = hit.name
      else missing.push(id)
    }
    await mapLimit(missing, 6, async (id) => {
      const detail = await resolveName(env, id)
      if (detail.name) out[id] = detail.name
    })
    return json({ names: out }, 200, { 'Cache-Control': 'no-store' })
  }

  if (rest === 'image') {
    const target = url.searchParams.get('url') || ''
    if (!target) return fail('Missing url parameter', 400)
    let parsed
    try {
      parsed = new URL(target)
    } catch (_) {
      return fail('Bad url', 400)
    }
    if (!/^https?:$/.test(parsed.protocol) || !allowedImageHost(parsed.hostname)) {
      return fail('Only Wallhaven image URLs are allowed', 400)
    }
    const cache = edgeCache()
    const cacheKey = new Request(`https://api.plutoniumnet.work/wallpaper/image?url=${encodeURIComponent(target)}`, { method: 'GET' })
    if (cache) {
      const hit = await cache.match(cacheKey).catch(() => null)
      if (hit) return hit
    }
    try {
      const upstream = await fetch(target, { headers: { 'User-Agent': USER_AGENT } })
      if (!upstream.ok) return fail('Image request failed', 502)
      const type = (upstream.headers.get('content-type') || '').split(';')[0].trim()
      if (!type.startsWith('image/')) return fail('Not an image', 502)
      const body = await upstream.arrayBuffer()
      if (body.byteLength > MAX_IMAGE_BYTES) return fail('Image is too large', 413)
      const response = new Response(body, {
        status: 200,
        headers: corsHeaders({
          'Content-Type': type,
          'Content-Length': String(body.byteLength),
          'Cache-Control': `public, max-age=${IMAGE_TTL_SECONDS}`,
        }),
      })
      if (cache) await cache.put(cacheKey, response.clone()).catch(() => {})
      return response
    } catch (error) {
      return fail(String(error?.message || 'Image request failed'), 502)
    }
  }

  return fail('Not found', 404)
}
