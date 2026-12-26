function envNumber(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : fallback
}

function envList(value, fallback) {
  const list = String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  return list.length ? list : fallback
}

function trimSlash(value) {
  return String(value || '').replace(/\/+$/, '')
}

export const config = {
  port: envNumber(process.env.BAPI_PORT ?? process.env.PORT, 2020),
  host: process.env.HOST || '127.0.0.1',
  publicBase: trimSlash(process.env.PUBLIC_BASE),
  userAgent: process.env.USER_AGENT || 'Plutonium-BAPI/1.0 (+https://plutoniumnet.work)',
  mangadexBase: trimSlash(process.env.MANGADEX_BASE || 'https://api.mangadex.org'),
  anilistBase: process.env.ANILIST_BASE || 'https://graphql.anilist.co',
  jikanBase: trimSlash(process.env.JIKAN_BASE || 'https://api.jikan.moe/v4'),
  anisearchBase: trimSlash(process.env.ANISEARCH_BASE || 'https://api.anisearch.com'),
  anisearchToken: process.env.ANISEARCH_TOKEN || '',
  languages: envList(process.env.MANGA_LANGUAGES, ['en']),
  imageHosts: envList(process.env.IMAGE_HOSTS, []).map((host) => host.toLowerCase()),
  imageMaxBytes: envNumber(process.env.IMAGE_MAX_BYTES, 8 * 1024 * 1024),
  timeouts: {
    provider: envNumber(process.env.PROVIDER_TIMEOUT_MS, 12000),
    jikan: envNumber(process.env.JIKAN_TIMEOUT_MS, 7000),
    image: envNumber(process.env.IMAGE_TIMEOUT_MS, 20000),
  },
  ttl: {
    search: envNumber(process.env.SEARCH_TTL_MS, 120000),
    manga: envNumber(process.env.MANGA_TTL_MS, 300000),
    chapters: envNumber(process.env.CHAPTERS_TTL_MS, 120000),
    pages: envNumber(process.env.PAGES_TTL_MS, 120000),
  },
  cacheMax: envNumber(process.env.CACHE_MAX_ENTRIES, 1000),
}
