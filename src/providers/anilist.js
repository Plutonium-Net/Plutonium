import { cache } from '../cache.js'
import { config } from '../config.js'
import { fetchJson, UpstreamError } from '../http.js'
import { Throttle, trimString } from '../util.js'

/* AniList allows about 30 requests per minute. One throttle and a 2-5 minute
   cache keep the search page well under that. */
const throttle = new Throttle(600)

const FIELDS = `
  id
  title { romaji english native }
  description(asHtml: false)
  coverImage { extraLarge large medium }
  bannerImage
  genres
  chapters
  volumes
  status
  startDate { year month day }
  endDate { year month day }
  siteUrl
  averageScore
  meanScore
  popularity
  favourites
  isAdult
  format
  source
  countryOfOrigin
`

const STATUS = {
  FINISHED: 'completed',
  RELEASING: 'ongoing',
  NOT_YET_RELEASED: 'upcoming',
  HIATUS: 'hiatus',
  CANCELLED: 'cancelled',
}

export function mapMedia(media) {
  if (!media) return null
  const title = trimString(media.title?.english || media.title?.romaji || media.title?.native, 300) || 'Untitled'
  const altTitles = [...new Set(
    [media.title?.romaji, media.title?.english, media.title?.native]
      .map((value) => trimString(value, 300))
      .filter(Boolean),
  )]
  return {
    id: String(media.id),
    source: 'anilist',
    title,
    altTitles,
    description: trimString(media.description, 4000) || null,
    cover: media.coverImage?.extraLarge || media.coverImage?.large || media.coverImage?.medium || null,
    banner: media.bannerImage || null,
    status: STATUS[media.status] || (media.status ? String(media.status).toLowerCase() : null),
    year: media.startDate?.year ?? null,
    chapters: Number.isFinite(media.chapters) ? media.chapters : null,
    volumes: Number.isFinite(media.volumes) ? media.volumes : null,
    genres: Array.isArray(media.genres) ? media.genres : [],
    authors: [],
    score: Number.isFinite(media.averageScore) ? media.averageScore : null,
    url: media.siteUrl || `https://anilist.co/manga/${media.id}`,
    format: media.format ?? null,
    rating: media.isAdult
      ? 'adult'
      : Array.isArray(media.genres) && media.genres.includes('Ecchi')
        ? 'suggestive'
        : 'safe',
  }
}

async function graphql(query, variables = {}) {
  const data = await throttle.run(() =>
    fetchJson(config.anilistBase, {
      provider: 'AniList',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      timeoutMs: config.timeouts.provider,
      retries: 1,
    }),
  )
  if (Array.isArray(data?.errors) && data.errors.length) {
    throw new UpstreamError('AniList returned an error', { detail: data.errors[0]?.message ?? null })
  }
  return data?.data
}

const SEARCH = `query ($search: String, $perPage: Int, $page: Int, $isAdult: Boolean, $sort: [MediaSort]) {
  Page(page: $page, perPage: $perPage) {
    pageInfo { total currentPage lastPage hasNextPage }
    media(search: $search, type: MANGA, isAdult: $isAdult, sort: $sort) { ${FIELDS} }
  }
}`

const BY_ID = `query ($id: Int) {
  Media(id: $id, type: MANGA) { ${FIELDS} }
}`

async function pageOf(query, variables, adult = 'off') {
  const data = await graphql(query, variables)
  const media = (data?.Page?.media ?? []).filter(
    (entry) => entry && (adult === 'only' ? entry.isAdult : !entry.isAdult),
  )
  return {
    items: media.map(mapMedia).filter(Boolean),
    total: Number.isFinite(data?.Page?.pageInfo?.total) ? data.Page.pageInfo.total : media.length,
  }
}

export const anilist = {
  id: 'anilist',
  async search(queryText, { limit = 12, page = 1, adult = 'off' } = {}) {
    const text = trimString(queryText, 120)
    if (!text) return { items: [], total: 0 }
    return cache.wrap(`anilist:search:${text}:${limit}:${page}:${adult}`, config.ttl.search, () =>
      pageOf(
        SEARCH,
        { search: text, perPage: limit, page, isAdult: adult === 'only', sort: ['SEARCH_MATCH'] },
        adult,
      ),
    )
  },

  async trending({ limit = 12, page = 1 } = {}) {
    return cache.wrap(`anilist:trending:${limit}:${page}`, config.ttl.search, () =>
      pageOf(SEARCH, { perPage: limit, page, isAdult: false, sort: ['TRENDING_DESC'] }, 'off'),
    )
  },

  async browse({ limit = 24, page = 1, adult = 'off' } = {}) {
    return cache.wrap(`anilist:browse:${limit}:${page}:${adult}`, config.ttl.search, () =>
      pageOf(
        SEARCH,
        { perPage: limit, page, isAdult: adult === 'only', sort: ['POPULARITY_DESC'] },
        adult,
      ),
    )
  },

  async getManga(id) {
    const numeric = Number(id)
    if (!Number.isInteger(numeric) || numeric <= 0) {
      throw new UpstreamError('AniList manga id is not valid', { status: 400 })
    }
    return cache.wrap(`anilist:manga:${numeric}`, config.ttl.manga, async () => {
      const data = await graphql(BY_ID, { id: numeric })
      const manga = mapMedia(data?.Media)
      if (!manga) throw new UpstreamError('AniList manga was not found', { status: 404 })
      return manga
    })
  },

  async ping() {
    const data = await graphql('query { Page(perPage: 1) { media(type: MANGA, sort: TRENDING_DESC) { id } } }')
    return { ok: Array.isArray(data?.Page?.media), count: data?.Page?.media?.length ?? 0 }
  },
}
