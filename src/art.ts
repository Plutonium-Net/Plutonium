import { BROWSER_UA, fetchWithTimeout } from './util'

const MAX_ART_BYTES = Number(process.env.ART_MAX_BYTES) || 8 * 1024 * 1024
const MAX_ENTRIES = 300
const MAX_CACHE_BYTES = 64 * 1024 * 1024
const TIMEOUT_MS = Number(process.env.ART_FETCH_TIMEOUT_MS) || 10000

export type CachedArt = { body: Buffer; contentType: string }

const cache = new Map<string, CachedArt>()
let cacheBytes = 0

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return true
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true
  }
  if (host === '::1' || host === '::' || host.startsWith('::ffff:') || /^f[cd]/i.test(host) || /^fe[89ab]/i.test(host)) {
    return true
  }
  // IPv4 private, loopback, link-local, CGNAT and reserved ranges.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const [a, b] = host.split('.').map(Number)
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a === 198 && (b === 18 || b === 19)) return true
    if (a >= 224) return true
  }
  return false
}

/** Only plain http(s) URLs to public hosts may be fetched by the art proxy. */
export function parseArtUrl(raw: string): URL | null {
  if (!raw || raw.length > 2048) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username || url.password) return null
  if (isBlockedHost(url.hostname)) return null
  return url
}

async function readLimited(res: Response, maxBytes: number): Promise<Buffer> {
  const reader = res.body?.getReader()
  if (!reader) return Buffer.alloc(0)
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new Error('Image is larger than the cache limit')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)))
}

function remember(url: string, art: CachedArt): void {
  const existing = cache.get(url)
  if (existing) {
    cache.delete(url)
    cacheBytes -= existing.body.length
  }
  cache.set(url, art)
  cacheBytes += art.body.length
  while (cache.size > MAX_ENTRIES || cacheBytes > MAX_CACHE_BYTES) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    const entry = cache.get(oldest)
    cache.delete(oldest)
    if (entry) cacheBytes -= entry.body.length
  }
}

function recall(url: string): CachedArt | undefined {
  const hit = cache.get(url)
  if (!hit) return undefined
  // Refresh insertion order for the LRU cap.
  cache.delete(url)
  cache.set(url, hit)
  return hit
}

async function fetchImage(start: URL): Promise<CachedArt> {
  let current = start
  for (let hop = 0; hop < 4; hop += 1) {
    const res = await fetchWithTimeout(
      current.toString(),
      {
        redirect: 'manual',
        headers: { accept: 'image/*,*/*;q=0.8', 'user-agent': BROWSER_UA },
      },
      TIMEOUT_MS,
    )
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      res.body?.cancel().catch(() => {})
      if (!location) throw new Error('Artwork redirect had no location')
      const next = parseArtUrl(new URL(location, current).toString())
      if (!next) throw new Error('Artwork redirect host is not allowed')
      current = next
      continue
    }
    if (!res.ok) {
      res.body?.cancel().catch(() => {})
      throw new Error(`Artwork host answered ${res.status}`)
    }
    const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (!contentType.startsWith('image/')) {
      res.body?.cancel().catch(() => {})
      throw new Error('Upstream did not return an image')
    }
    const body = await readLimited(res, MAX_ART_BYTES)
    if (!body.length) throw new Error('Upstream returned an empty image')
    return { body, contentType }
  }
  throw new Error('Too many artwork redirects')
}

export async function getArt(rawUrl: string): Promise<CachedArt> {
  const hit = recall(rawUrl)
  if (hit) return hit
  const url = parseArtUrl(rawUrl)
  if (!url) throw new Error('Artwork URL is not allowed')
  const art = await fetchImage(url)
  remember(rawUrl, art)
  return art
}

export function artCacheSize(): number {
  return cache.size
}
