import { cache } from '../cache.js'
import { config } from '../config.js'
import { fetchJson, UpstreamError } from '../http.js'
import { Throttle, trimString } from '../util.js'

/* MangaDex allows about 5 requests per second per client. Requests are queued
   through one throttle and every read is cached. */
const throttle = new Throttle(280)
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isMangaId(value) {
  return UUID_RE.test(String(value || ''))
}

/* Safe by default. Adult-only requests return erotica and pornographic only. */
function ratingsFor(adult) {
  return adult === 'only' ? ['erotica', 'pornographic'] : ['safe', 'suggestive']
}

export function pickTitle(title = {}, altTitles = []) {
  const titles = title && typeof title === 'object' ? title : {}
  const alts = Array.isArray(altTitles) ? altTitles.filter((alt) => alt && typeof alt === 'object') : []
  const valueOf = (value) => trimString(value, 300)

  const directEnglish = valueOf(titles.en)
  if (directEnglish) return directEnglish
  for (const alt of alts) {
    const value = valueOf(alt.en)
    if (value) return value
  }
  for (const key of ['ja-ro', 'ja']) {
    const value = valueOf(titles[key])
    if (value) return value
  }
  for (const key of Object.keys(titles)) {
    const value = valueOf(titles[key])
    if (value) return value
  }
  for (const alt of alts) {
    const value = valueOf(alt['ja-ro'] || Object.values(alt)[0])
    if (value) return value
  }
  return 'Untitled'
}

export function pickDescription(description = {}) {
  if (typeof description === 'string') return trimString(description, 4000) || null
  if (!description || typeof description !== 'object') return null
  const value = description.en ?? Object.values(description).find((item) => typeof item === 'string' && item.trim())
  return value ? trimString(value, 4000) : null
}

function altTitleList(attributes) {
  const seen = new Set()
  const out = []
  const add = (value) => {
    const text = trimString(value, 300)
    if (text && !seen.has(text)) {
      seen.add(text)
      out.push(text)
    }
  }
  for (const value of Object.values(attributes?.title ?? {})) add(value)
  for (const alt of attributes?.altTitles ?? []) {
    if (alt && typeof alt === 'object') for (const value of Object.values(alt)) add(value)
  }
  return out
}

export function mapManga(data) {
  const attributes = data?.attributes ?? {}
  const relationships = Array.isArray(data?.relationships) ? data.relationships : []
  const cover = relationships.find((rel) => rel?.type === 'cover_art')
  const fileName = cover?.attributes?.fileName
  const authors = relationships
    .filter((rel) => rel?.type === 'author' || rel?.type === 'artist')
    .map((rel) => rel?.attributes?.name)
    .filter(Boolean)
  const genres = (attributes.tags ?? []).map((tag) => tag?.attributes?.name?.en).filter(Boolean)
  const lastChapter = Number(attributes.lastChapter)
  const lastVolume = Number(attributes.lastVolume)
  return {
    id: data?.id ?? '',
    source: 'mangadex',
    title: pickTitle(attributes.title, attributes.altTitles),
    altTitles: altTitleList(attributes),
    description: pickDescription(attributes.description),
    cover: fileName ? `https://uploads.mangadex.org/covers/${data.id}/${fileName}.512.jpg` : null,
    status: attributes.status ?? null,
    year: Number.isFinite(attributes.year) ? attributes.year : null,
    chapters: Number.isFinite(lastChapter) ? lastChapter : null,
    volumes: Number.isFinite(lastVolume) ? lastVolume : null,
    genres,
    authors: [...new Set(authors)],
    score: null,
    url: `https://mangadex.org/title/${data.id}`,
    originalLanguage: attributes.originalLanguage ?? null,
    rating: attributes.contentRating ?? null,
  }
}

export function mapChapter(data) {
  const attributes = data?.attributes ?? {}
  const relationships = Array.isArray(data?.relationships) ? data.relationships : []
  const group = relationships.find((rel) => rel?.type === 'scanlation_group')
  return {
    id: data?.id ?? '',
    source: 'mangadex',
    chapter: attributes.chapter ?? null,
    volume: attributes.volume ?? null,
    title: trimString(attributes.title, 300) || null,
    language: attributes.translatedLanguage ?? null,
    pages: Number.isFinite(attributes.pages) ? attributes.pages : 0,
    publishAt: attributes.publishAt ?? null,
    group: group?.attributes?.name ?? null,
    externalUrl: attributes.externalUrl ?? null,
  }
}

function toQuery(params) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value)) value.forEach((item) => search.append(key, String(item)))
    else search.set(key, String(value))
  }
  return search.toString()
}

async function request(path, params) {
  const query = toQuery(params)
  const url = `${config.mangadexBase}${path}${query ? `?${query}` : ''}`
  const response = await throttle.run(() =>
    fetchJson(url, { provider: 'MangaDex', timeoutMs: config.timeouts.provider, retries: 1 }),
  )
  if (response?.result === 'error') {
    const detail = response.errors?.[0]?.detail ?? response.errors?.[0]?.title ?? null
    throw new UpstreamError('MangaDex returned an error', { detail })
  }
  return response
}

export const mangadex = {
  id: 'mangadex',
  async search(queryText, { limit = 12, offset = 0, lang, adult = 'off' } = {}) {
    const text = trimString(queryText, 120)
    if (!text) return { items: [], total: 0 }
    const key = `mangadex:search:${text}:${limit}:${offset}:${lang || ''}:${adult}`
    return cache.wrap(key, config.ttl.search, async () => {
      const response = await request('/manga', {
        title: text,
        limit,
        offset,
        'order[relevance]': 'desc',
        'includes[]': ['cover_art', 'author', 'artist'],
        'contentRating[]': ratingsFor(adult),
        hasAvailableChapters: 'true',
      })
      const items = (response.data ?? []).map(mapManga)
      return { items, total: Number.isFinite(response.total) ? response.total : items.length }
    })
  },

  async browse({ limit = 24, offset = 0, adult = 'off' } = {}) {
    const key = `mangadex:browse:${limit}:${offset}:${adult}`
    return cache.wrap(key, config.ttl.search, async () => {
      const response = await request('/manga', {
        limit,
        offset,
        'order[followedCount]': 'desc',
        'includes[]': ['cover_art', 'author', 'artist'],
        'contentRating[]': ratingsFor(adult),
        hasAvailableChapters: 'true',
      })
      const items = (response.data ?? []).map(mapManga)
      return { items, total: Number.isFinite(response.total) ? response.total : items.length }
    })
  },

  async getManga(id) {
    if (!isMangaId(id)) throw new UpstreamError('MangaDex manga id is not valid', { status: 400 })
    return cache.wrap(`mangadex:manga:${id}`, config.ttl.manga, async () => {
      const response = await request(`/manga/${id}`, { 'includes[]': ['cover_art', 'author', 'artist'] })
      return mapManga(response.data)
    })
  },

  async getChapters(id, { limit = 30, offset = 0, lang, adult = 'off' } = {}) {
    if (!isMangaId(id)) throw new UpstreamError('MangaDex manga id is not valid', { status: 400 })
    const languages = lang ? [lang] : config.languages
    const key = `mangadex:chapters:${id}:${limit}:${offset}:${languages.join(',')}:${adult}`
    return cache.wrap(key, config.ttl.chapters, async () => {
      const response = await request(`/manga/${id}/feed`, {
        limit,
        offset,
        'translatedLanguage[]': languages,
        'order[volume]': 'asc',
        'order[chapter]': 'asc',
        'contentRating[]': ratingsFor(adult),
        'includes[]': ['scanlation_group'],
      })
      const items = (response.data ?? []).map(mapChapter)
      return {
        items,
        total: Number.isFinite(response.total) ? response.total : items.length,
        limit,
        offset,
      }
    })
  },

  async getChapterPages(id, { saver = false } = {}) {
    if (!isMangaId(id)) throw new UpstreamError('MangaDex chapter id is not valid', { status: 400 })
    const key = `mangadex:pages:${id}:${saver ? 'saver' : 'data'}`
    return cache.wrap(key, config.ttl.pages, async () => {
      const response = await request(`/at-home/server/${id}`, {})
      const files = saver ? response.chapter?.dataSaver : response.chapter?.data
      const hash = response.chapter?.hash
      if (!response.baseUrl || !hash || !Array.isArray(files) || files.length === 0) {
        throw new UpstreamError('MangaDex chapter pages are missing')
      }
      const folder = saver ? 'data-saver' : 'data'
      return {
        chapterId: id,
        hash,
        quality: saver ? 'saver' : 'data',
        pages: files.map((file, index) => ({
          index: index + 1,
          url: `${response.baseUrl}/${folder}/${hash}/${file}`,
        })),
      }
    })
  },

  async ping() {
    const response = await throttle.run(() =>
      fetchJson(`${config.mangadexBase}/manga?limit=1&title=one`, {
        provider: 'MangaDex',
        timeoutMs: config.timeouts.provider,
        retries: 0,
      }),
    )
    return { ok: response?.result === 'ok', count: response?.data?.length ?? 0 }
  },
}
