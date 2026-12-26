import { cache } from '../cache.js'
import { config } from '../config.js'
import { fetchJson, UpstreamError } from '../http.js'
import { Throttle, trimString } from '../util.js'

/* Jikan mirrors MyAnimeList and allows about 3 requests per second and 60 per
   minute. Requests are spaced out and retried on 429. */
const throttle = new Throttle(450)
const STATUS = {
  publishing: 'ongoing',
  finished: 'completed',
  'on hiatus': 'hiatus',
  discontinued: 'cancelled',
  'not yet published': 'upcoming',
}

export function mapManga(data) {
  if (!data || typeof data !== 'object') return null
  const genres = [
    ...(Array.isArray(data.genres) ? data.genres : []),
    ...(Array.isArray(data.themes) ? data.themes : []),
    ...(Array.isArray(data.demographics) ? data.demographics : []),
  ]
    .map((genre) => genre?.name)
    .filter(Boolean)
  const authors = (Array.isArray(data.authors) ? data.authors : []).map((person) => person?.name).filter(Boolean)
  const status = data.status ? STATUS[String(data.status).toLowerCase()] || String(data.status).toLowerCase() : null
  return {
    id: String(data.mal_id),
    source: 'jikan',
    malId: data.mal_id ?? null,
    title: trimString(data.title_english || data.title, 300) || 'Untitled',
    altTitles: [...new Set([data.title, data.title_english, data.title_japanese].map((value) => trimString(value, 300)).filter(Boolean))],
    description: trimString(data.synopsis, 4000) || null,
    cover: data.images?.jpg?.large_image_url || data.images?.jpg?.image_url || null,
    status,
    year: data.published?.prop?.from?.year ?? null,
    chapters: Number.isFinite(data.chapters) ? data.chapters : null,
    volumes: Number.isFinite(data.volumes) ? data.volumes : null,
    genres,
    authors,
    score: Number.isFinite(data.score) ? data.score * 10 : null,
    url: data.url || `https://myanimelist.net/manga/${data.mal_id}`,
    format: data.type ?? null,
    rating: trimString(data.rating, 60) || null,
  }
}

async function request(path, params = {}) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const query = search.toString()
  const url = `${config.jikanBase}${path}${query ? `?${query}` : ''}`
  return throttle.run(() =>
    fetchJson(url, { provider: 'Jikan', timeoutMs: config.timeouts.jikan, retries: 2 }),
  )
}

export const jikan = {
  id: 'jikan',
  async search(queryText, { limit = 12, page = 1 } = {}) {
    const text = trimString(queryText, 120)
    if (!text) return { items: [], total: 0 }
    return cache.wrap(`jikan:search:${text}:${limit}:${page}`, config.ttl.search, async () => {
      const response = await request('/manga', { q: text, limit, page, sfw: 'true' })
      const items = (response.data ?? []).map(mapManga).filter(Boolean)
      const total = response.pagination?.items?.total
      return { items, total: Number.isFinite(total) ? total : items.length }
    })
  },

  async browse({ limit = 24, page = 1 } = {}) {
    return cache.wrap(`jikan:browse:${limit}:${page}`, config.ttl.search, async () => {
      const response = await request('/top/manga', { limit, page, sfw: 'true' })
      const items = (response.data ?? []).map(mapManga).filter(Boolean)
      const total = response.pagination?.items?.total
      return { items, total: Number.isFinite(total) ? total : items.length }
    })
  },

  async getManga(id) {
    const numeric = Number(id)
    if (!Number.isInteger(numeric) || numeric <= 0) {
      throw new UpstreamError('Jikan manga id is not valid', { status: 400 })
    }
    return cache.wrap(`jikan:manga:${numeric}`, config.ttl.manga, async () => {
      const response = await request(`/manga/${numeric}/full`)
      const manga = mapManga(response.data)
      if (!manga) throw new UpstreamError('Jikan manga was not found', { status: 404 })
      return manga
    })
  },

  async ping() {
    const response = await request('/manga', { q: 'one', limit: 1, sfw: 'true' })
    return { ok: Array.isArray(response?.data), count: response?.data?.length ?? 0 }
  },
}
