/*
 * Client for BAPI, the books and manga backend on the BAPI branch of the repo.
 * Calls go straight to one of the five BAPI servers; the API Worker is not in
 * the path. By default the client probes all five and keeps the fastest.
 * A manual choice is stored in localStorage and survives reloads.
 */

export type BookServer = {
  id: string
  label: string
  base: string
}

export const BOOK_SERVERS: BookServer[] = [
  { id: 'us-east-1', label: 'US East 1', base: 'https://bapi-us-east-1.plutoniumnet.work' },
  { id: 'us-east-2', label: 'US East 2', base: 'https://bapi-us-east-2.plutoniumnet.work' },
  { id: 'us-west', label: 'US West', base: 'https://bapi-us-west.plutoniumnet.work' },
  { id: 'europe', label: 'Europe', base: 'https://bapi-europe.plutoniumnet.work' },
  { id: 'asia', label: 'Asia', base: 'https://bapi-asia.plutoniumnet.work' },
]

export const DEFAULT_BOOK_SERVER_ID = 'us-east-1'

const SERVER_KEY = 'pluto:books:server'
const AUTO_KEY = 'pluto:books:auto'
const PROBE_TIMEOUT_MS = 3500

function readStore(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStore(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* the choice just does not survive a reload */
  }
}

export function booksServerById(id: string): BookServer {
  return (
    BOOK_SERVERS.find((server) => server.id === id) ??
    BOOK_SERVERS.find((server) => server.id === DEFAULT_BOOK_SERVER_ID)!
  )
}

const savedPreference = readStore(SERVER_KEY)
let preference: string =
  savedPreference && BOOK_SERVERS.some((server) => server.id === savedPreference)
    ? savedPreference
    : 'auto'

const savedAuto = readStore(AUTO_KEY)
let activeId: string =
  preference !== 'auto'
    ? preference
    : savedAuto && BOOK_SERVERS.some((server) => server.id === savedAuto)
      ? savedAuto
      : DEFAULT_BOOK_SERVER_ID

const serverListeners = new Set<() => void>()
let probeToken = 0

function publishServer(id: string) {
  if (id === activeId) return
  activeId = id
  serverListeners.forEach((listener) => listener())
}

export function getBooksServerId(): string {
  return activeId
}

export function getBooksServerPreference(): string {
  return preference
}

export function getBooksServerBase(): string {
  return booksServerById(activeId).base
}

export function subscribeBooksServer(listener: () => void) {
  serverListeners.add(listener)
  return () => {
    serverListeners.delete(listener)
  }
}

/* Probe every server and keep the one that answers first. */
export async function autoSelectBooksServer(): Promise<string> {
  if (preference !== 'auto') return activeId
  const token = ++probeToken

  const probes = BOOK_SERVERS.map(async (server) => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
    const started = performance.now()
    try {
      const response = await fetch(`${server.base}/api/books/source`, {
        signal: controller.signal,
        cache: 'no-store',
      })
      if (!response.ok) return null
      response.body?.cancel().catch(() => {})
      return { id: server.id, ms: performance.now() - started }
    } catch {
      return null
    } finally {
      window.clearTimeout(timer)
    }
  })

  const results = await Promise.all(probes)
  if (token !== probeToken || preference !== 'auto') return activeId

  const fastest = results
    .filter((result): result is { id: string; ms: number } => result !== null)
    .sort((a, b) => a.ms - b.ms)[0]
  const chosen = fastest?.id ?? DEFAULT_BOOK_SERVER_ID
  writeStore(AUTO_KEY, chosen)
  publishServer(chosen)
  return chosen
}

/* Pass 'auto' to let the client pick, or a server id to pin one. */
export function setBooksServerPreference(value: string) {
  if (value === 'auto') {
    preference = 'auto'
    writeStore(SERVER_KEY, null)
    void autoSelectBooksServer()
    return
  }
  if (!BOOK_SERVERS.some((server) => server.id === value)) return
  preference = value
  writeStore(SERVER_KEY, value)
  probeToken += 1
  publishServer(value)
}

export type BookServerPing = { ok: boolean; latency: number | null }

export async function probeBooksServers(timeoutMs = 5000): Promise<Record<string, BookServerPing>> {
  const results = await Promise.all(
    BOOK_SERVERS.map(async (server) => {
      const controller = new AbortController()
      const timer = window.setTimeout(() => controller.abort(), timeoutMs)
      const started = performance.now()
      try {
        const response = await fetch(`${server.base}/api/books/source`, {
          signal: controller.signal,
          cache: 'no-store',
        })
        if (!response.ok) return { ok: false, latency: null }
        response.body?.cancel().catch(() => {})
        return { ok: true, latency: Math.max(1, Math.round(performance.now() - started)) }
      } catch {
        return { ok: false, latency: null }
      } finally {
        window.clearTimeout(timer)
      }
    }),
  )

  const map: Record<string, BookServerPing> = {}
  BOOK_SERVERS.forEach((server, index) => {
    map[server.id] = results[index]
  })
  return map
}

export type BookItem = {
  id: string
  source: string
  title: string
  altTitles?: string[]
  description?: string | null
  cover?: string | null
  banner?: string | null
  status?: string | null
  year?: number | null
  chapters?: number | null
  volumes?: number | null
  genres?: string[]
  authors?: string[]
  score?: number | null
  url?: string | null
  format?: string | null
  originalLanguage?: string | null
  rating?: string | null
}

export type BookChapter = {
  id: string
  source?: string
  chapter?: string | null
  volume?: string | null
  title?: string | null
  language?: string | null
  pages?: number
  publishAt?: string | null
  group?: string | null
  externalUrl?: string | null
}

export type BookDetails = {
  source: string
  manga: BookItem
  chapters?: {
    items: BookChapter[]
    total: number
    limit: number
    offset: number
  }
}

export type BookPage = {
  index: number
  url: string
  proxy: string
}

export type BookChapterPages = {
  chapterId: string
  hash?: string
  quality?: string
  pages: BookPage[]
}

/* Covers come from the sources' own CDNs; BAPI proxies them so a grid of
 * artwork does not walk into the sources' rate limits. */
export function coverUrl(cover: string | null | undefined): string | null {
  if (!cover) return null
  const base = getBooksServerBase()
  if (cover.startsWith(base) || cover.startsWith('data:')) return cover
  return `${base}/api/books/image?u=${encodeURIComponent(cover)}`
}

function normaliseItem(raw: unknown): BookItem | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Partial<BookItem>
  if (typeof item.id !== 'string' || !item.id) return null
  if (typeof item.source !== 'string' || !item.source) return null
  if (typeof item.title !== 'string' || !item.title) return null
  return {
    id: item.id,
    source: item.source,
    title: item.title,
    altTitles: Array.isArray(item.altTitles) ? item.altTitles.filter((title): title is string => typeof title === 'string') : [],
    description: typeof item.description === 'string' ? item.description : null,
    cover: typeof item.cover === 'string' && item.cover ? item.cover : null,
    banner: typeof item.banner === 'string' && item.banner ? item.banner : null,
    status: typeof item.status === 'string' ? item.status : null,
    year: typeof item.year === 'number' ? item.year : null,
    chapters: typeof item.chapters === 'number' ? item.chapters : null,
    volumes: typeof item.volumes === 'number' ? item.volumes : null,
    genres: Array.isArray(item.genres) ? item.genres.filter((genre): genre is string => typeof genre === 'string') : [],
    authors: Array.isArray(item.authors) ? item.authors.filter((author): author is string => typeof author === 'string') : [],
    score: typeof item.score === 'number' ? item.score : null,
    url: typeof item.url === 'string' ? item.url : null,
    format: typeof item.format === 'string' ? item.format : null,
    originalLanguage: typeof item.originalLanguage === 'string' ? item.originalLanguage : null,
    rating: typeof item.rating === 'string' && item.rating ? item.rating : null,
  }
}

function itemsFrom(body: { items?: unknown }): BookItem[] {
  return Array.isArray(body.items)
    ? body.items.map(normaliseItem).filter((item): item is BookItem => item !== null)
    : []
}

export async function trendingBooks(signal?: AbortSignal): Promise<BookItem[]> {
  const response = await fetch(`${getBooksServerBase()}/api/books/trending?limit=24`, { signal })
  if (!response.ok) throw new Error(`Literature server answered ${response.status}`)
  return itemsFrom((await response.json()) as { items?: unknown })
}

export type BookBrowseResult = {
  items: BookItem[]
  total: number
  hasMore: boolean
  page: number
  providers?: Record<string, { ok: boolean; count?: number; total?: number; error?: string }>
}

/* Browse popular titles for one source, or all sources mixed. Each page holds
 * up to 24 titles from each source. */
export async function browseBooks(
  source = 'all',
  page = 1,
  signal?: AbortSignal,
  adultOnly = false,
): Promise<BookBrowseResult> {
  const params = new URLSearchParams({ limit: '24', page: String(page) })
  if (source && source !== 'all') params.set('source', source)
  if (adultOnly) params.set('adult', 'only')
  const response = await fetch(`${getBooksServerBase()}/api/books/browse?${params.toString()}`, { signal })
  if (!response.ok) throw new Error(`Literature server answered ${response.status}`)
  const body = (await response.json()) as {
    items?: unknown
    total?: number
    hasMore?: boolean
    page?: number
    providers?: BookBrowseResult['providers']
  }
  const items = itemsFrom(body)
  return {
    items,
    total: typeof body.total === 'number' ? body.total : items.length,
    hasMore: Boolean(body.hasMore),
    page: typeof body.page === 'number' ? body.page : page,
    providers: body.providers,
  }
}

export async function searchBooks(
  query: string,
  source = 'all',
  signal?: AbortSignal,
  adultOnly = false,
): Promise<BookItem[]> {
  const params = new URLSearchParams({ q: query, limit: '24' })
  if (source && source !== 'all') params.set('source', source)
  if (adultOnly) params.set('adult', 'only')
  const response = await fetch(`${getBooksServerBase()}/api/books/search?${params.toString()}`, { signal })
  if (!response.ok) throw new Error(`Literature server answered ${response.status}`)
  return itemsFrom((await response.json()) as { items?: unknown })
}

export async function loadManga(
  source: string,
  id: string,
  limit = 30,
  signal?: AbortSignal,
  adultOnly = false,
): Promise<BookDetails> {
  const params = new URLSearchParams({ limit: String(limit) })
  if (adultOnly) params.set('adult', 'only')
  const response = await fetch(
    `${getBooksServerBase()}/api/books/manga/${encodeURIComponent(source)}/${encodeURIComponent(id)}?${params.toString()}`,
    { signal },
  )
  if (!response.ok) throw new Error(`Literature server answered ${response.status}`)
  const body = (await response.json()) as { source?: string; manga?: unknown; chapters?: BookDetails['chapters'] }
  const manga = normaliseItem(body.manga)
  if (!manga) throw new Error('Literature server returned no title')
  return {
    source: body.source ?? manga.source,
    manga,
    chapters: body.chapters,
  }
}

export async function loadChapterPages(chapterId: string, signal?: AbortSignal): Promise<BookChapterPages> {
  const response = await fetch(
    `${getBooksServerBase()}/api/books/chapter/${encodeURIComponent(chapterId)}`,
    { signal },
  )
  if (!response.ok) throw new Error(`Literature server answered ${response.status}`)
  const body = (await response.json()) as { chapterId?: string; pages?: unknown }
  const pages = Array.isArray(body.pages)
    ? body.pages
        .map((raw, index): BookPage | null => {
          if (!raw || typeof raw !== 'object') return null
          const page = raw as Partial<BookPage>
          const url = typeof page.url === 'string' ? page.url : ''
          const proxy = typeof page.proxy === 'string' ? page.proxy : ''
          /* Pages may only be viewed through the BAPI image proxy. */
          if (!proxy) return null
          return { index: typeof page.index === 'number' ? page.index : index + 1, url, proxy }
        })
        .filter((page): page is BookPage => page !== null)
    : []
  return { chapterId: body.chapterId ?? chapterId, pages }
}
