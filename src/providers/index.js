import { config } from '../config.js'
import { UpstreamError } from '../http.js'
import { anilist } from './anilist.js'
import { anisearch } from './anisearch.js'
import { mangadex } from './mangadex.js'

export const PROVIDERS = { mangadex, anilist, anisearch }
export const SEARCHABLE = ['mangadex', 'anilist']

const ADULT_RATING = /(pornographic|hentai|\badult\b|erotica)/i
const ADULT_GENRES = /^(hentai|erotica|pornographic)$/i

/* True for adult-only ratings or genres from any source. */
export function isAdultItem(item) {
  if (!item || typeof item !== 'object') return false
  if (item.isAdult === true) return true
  if (ADULT_RATING.test(String(item.rating || ''))) return true
  return Array.isArray(item.genres) && item.genres.some((genre) => ADULT_GENRES.test(String(genre)))
}

function matchesAdultMode(item, adult) {
  return adult === 'only' ? isAdultItem(item) : !isAdultItem(item)
}

export const ATTRIBUTION = {
  mangadex: 'Chapters, covers and metadata from MangaDex. Credit MangaDex and the scanlation groups. No ads or paid access.',
  anilist: 'Metadata from AniList.',
  anisearch: 'Metadata from aniSearch. Link the aniSearch entry next to any synopsis you show.',
}

export function providerStatus() {
  return {
    mangadex: true,
    anilist: true,
    anisearch: true,
    anisearchToken: Boolean(config.anisearchToken),
    images: true,
  }
}

function interleave(lists) {
  const out = []
  const most = Math.max(0, ...lists.map((list) => list.length))
  for (let index = 0; index < most; index += 1) {
    for (const list of lists) {
      if (list[index]) out.push(list[index])
    }
  }
  return out
}

export async function searchAll(text, { limit = 12, source, adult = 'off' } = {}) {
  const query = String(text || '').trim()
  if (!query) throw new UpstreamError('Missing q', { status: 400 })
  const adultMode = adult === 'only' ? 'only' : 'off'
  const name = source ? String(source).toLowerCase() : 'all'
  if (name !== 'all' && !PROVIDERS[name]) {
    throw new UpstreamError(`Unknown source "${source}". Use mangadex, anilist, anisearch or all.`, { status: 400 })
  }

  if (name === 'anisearch') {
    if (!/^\d+$/.test(query)) {
      throw new UpstreamError('aniSearch has no title search. Send a numeric aniSearch ID.', { status: 400 })
    }
    const manga = await anisearch.getManga(query)
    const items = matchesAdultMode(manga, adultMode) ? [manga] : []
    return { items, total: items.length, providers: { anisearch: { ok: true, count: items.length } } }
  }

  const names = name === 'all' ? SEARCHABLE : [name]
  const settled = await Promise.allSettled(
    names.map((key) => PROVIDERS[key].search(query, { limit, adult: adultMode })),
  )
  const providers = {}
  const lists = []
  names.forEach((key, index) => {
    const result = settled[index]
    if (result.status === 'fulfilled') {
      const items = (result.value.items ?? []).filter((item) => matchesAdultMode(item, adultMode))
      lists.push(items)
      providers[key] = { ok: true, count: items.length }
    } else {
      providers[key] = { ok: false, error: result.reason?.message || 'failed' }
    }
  })
  const items = interleave(lists)
  return { items, total: items.length, providers }
}

export async function getManga(source, id, options = {}) {
  const name = String(source || '').toLowerCase()
  const adultMode = options.adult === 'only' ? 'only' : 'off'
  const provider = PROVIDERS[name]
  if (!provider) {
    throw new UpstreamError(`Unknown source "${source}". Use mangadex, anilist or anisearch.`, { status: 400 })
  }
  if (name === 'mangadex') {
    const limit = options.limit ?? 30
    const offset = options.offset ?? 0
    const [manga, chapters] = await Promise.all([
      mangadex.getManga(id),
      mangadex.getChapters(id, { limit, offset, lang: options.lang, adult: adultMode }),
    ])
    if (adultMode !== 'only' && isAdultItem(manga)) {
      throw new UpstreamError('Adult titles are not available', { status: 403 })
    }
    return { source: name, manga, chapters }
  }
  const manga = await provider.getManga(id, options)
  if (adultMode !== 'only' && isAdultItem(manga)) {
    throw new UpstreamError('Adult titles are not available', { status: 403 })
  }
  return { source: name, manga }
}

export async function trending({ limit = 12 } = {}) {
  return anilist.trending({ limit })
}

export const BROWSABLE = ['mangadex', 'anilist']

/* A list of popular titles for one source, or for all browse sources mixed
 * together. Each source carries its own page and total. */
export async function browseAll({ source, limit = 24, page = 1, adult = 'off' } = {}) {
  const name = source ? String(source).toLowerCase() : 'all'
  const adultMode = adult === 'only' ? 'only' : 'off'
  if (name !== 'all' && !BROWSABLE.includes(name)) {
    throw new UpstreamError(`Unknown browse source "${source}". Use mangadex, anilist or all.`, { status: 400 })
  }

  const names = name === 'all' ? BROWSABLE : [name]
  const settled = await Promise.allSettled(
    names.map((key) =>
      PROVIDERS[key].browse({ limit, page, offset: (page - 1) * limit, adult: adultMode }),
    ),
  )
  const providers = {}
  const lists = []
  let hasMore = false
  names.forEach((key, index) => {
    const result = settled[index]
    if (result.status === 'fulfilled') {
      const raw = result.value.items ?? []
      const items = raw.filter((item) => matchesAdultMode(item, adultMode))
      const upstreamTotal = Number.isFinite(result.value.total) ? result.value.total : raw.length
      const total = Math.max(items.length, upstreamTotal - (raw.length - items.length))
      lists.push(items)
      providers[key] = { ok: true, count: items.length, total }
      if (page * limit < total) hasMore = true
    } else {
      providers[key] = { ok: false, error: result.reason?.message || 'failed' }
    }
  })
  const items = name === 'all' ? interleave(lists) : lists[0] ?? []
  const total = Object.values(providers).reduce((sum, entry) => sum + (entry.total ?? 0), 0)
  return { source: name, page, limit, items, total, hasMore, providers }
}

export async function pingAll() {
  const names = Object.keys(PROVIDERS)
  const settled = await Promise.allSettled(names.map(async (name) => {
    const started = Date.now()
    const result = await PROVIDERS[name].ping()
    return { ok: Boolean(result?.ok), ms: Date.now() - started, ...result }
  }))
  const providers = {}
  names.forEach((name, index) => {
    const result = settled[index]
    providers[name] = result.status === 'fulfilled'
      ? result.value
      : { ok: false, error: result.reason?.message || 'failed' }
  })
  return providers
}
