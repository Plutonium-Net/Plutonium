import { cache } from '../cache.js'
import { config } from '../config.js'
import { fetchJson, UpstreamError } from '../http.js'
import { Throttle, trimString } from '../util.js'

/* aniSearch has no title search endpoint: it answers by ID. Without a token it
   allows one ID request every 10 seconds, with a token every 5 seconds. */
const throttle = new Throttle(config.anisearchToken ? 5000 : 10000)

function stripTags(text) {
  return String(text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function mapManga(entry) {
  if (!entry || typeof entry !== 'object') return null
  const genres = [
    ...(Array.isArray(entry.genres?.main) ? entry.genres.main : []),
    ...(Array.isArray(entry.genres?.subsidiary) ? entry.genres.subsidiary : []),
  ].filter(Boolean)
  const authors = (Array.isArray(entry.mangaka) ? entry.mangaka : []).map((person) => person?.name).filter(Boolean)
  return {
    id: String(entry.id),
    source: 'anisearch',
    malId: entry.external_ids?.myanimelist ?? null,
    title: trimString(entry.title, 300) || 'Untitled',
    altTitles: [...new Set([entry.title_native, ...(entry.synonyms ?? [])].map((value) => trimString(value, 300)).filter(Boolean))],
    description: trimString(stripTags(entry.synopsis?.text), 4000) || null,
    cover: entry.cover?.large || entry.cover?.medium || null,
    status: entry.status ? String(entry.status).toLowerCase() : null,
    year: Number.isFinite(entry.year) ? entry.year : null,
    chapters: Number.isFinite(entry.chapters) ? entry.chapters : null,
    volumes: Number.isFinite(entry.volumes) ? entry.volumes : null,
    genres,
    authors,
    score: Number.isFinite(entry.score) ? entry.score : null,
    url: entry.url || `https://www.anisearch.com/manga/${entry.id}`,
    format: entry.type ?? null,
    attribution: 'Data from aniSearch.',
  }
}

async function request(path, params = {}) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const query = search.toString()
  const url = `${config.anisearchBase}${path}${query ? `?${query}` : ''}`
  const headers = { ...(config.anisearchToken ? { authorization: `Bearer ${config.anisearchToken}` } : {}) }
  return throttle.run(() =>
    fetchJson(url, { provider: 'aniSearch', headers, timeoutMs: config.timeouts.provider, retries: 0 }),
  )
}

export const anisearch = {
  id: 'anisearch',
  async getManga(id, { lang } = {}) {
    const numeric = Number(id)
    if (!Number.isInteger(numeric) || numeric <= 0) {
      throw new UpstreamError('aniSearch manga id is not valid', { status: 400 })
    }
    const language = trimString(lang, 5) || ''
    const key = `anisearch:manga:${numeric}:${language}`
    return cache.wrap(key, config.ttl.manga, async () => {
      const response = await request(`/v1/manga/${numeric}`, { lang: language || undefined })
      const entry = response?.results?.[0]
      const manga = mapManga(entry)
      if (!manga) throw new UpstreamError('aniSearch manga was not found', { status: 404 })
      return manga
    })
  },

  async ping() {
    const response = await request('/v1/manga/724')
    return { ok: Array.isArray(response?.results), count: response?.results?.length ?? 0 }
  },
}
