/**
 * Media library: watchlist, continue watching, and watched episodes.
 * Saved in localStorage so it works without an account. Listeners update
 * through useSyncExternalStore.
 */
import type { MediaItem, MediaSeason } from './media'

export type WatchlistEntry = { item: MediaItem; cert?: string; addedAt: number }
export type ContinueEntry = {
  item: MediaItem
  cert?: string
  season: number
  episode: number
  seasons: MediaSeason[]
  at: number
}
export type WatchedEpisode = { season: number; episode: number; at: number }

export type MediaLibrary = {
  watchlist: WatchlistEntry[]
  continueWatching: ContinueEntry[]
  watched: Record<string, WatchedEpisode[]>
}

const STORAGE_KEY = 'pluto:media:library'
const VERSION = 1
const MAX_WATCHLIST = 100
const MAX_CONTINUE = 30
const MAX_WATCHED_PER_TITLE = 3000

const EMPTY: MediaLibrary = { watchlist: [], continueWatching: [], watched: {} }

let state: MediaLibrary = EMPTY
let loaded = false
const listeners = new Set<() => void>()

export function mediaKey(item: Pick<MediaItem, 'kind' | 'id'>) {
  return `${item.kind}:${item.id}`
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const num = (value: unknown, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

function sanitizeItem(raw: unknown): MediaItem | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const id = text(record.id)
  const name = text(record.name)
  const kind = record.kind === 'movie' || record.kind === 'tv' || record.kind === 'anime' ? record.kind : null
  if (!id || !name || !kind) return null
  return {
    id,
    name,
    kind,
    year: text(record.year) || 'N/A',
    rating: text(record.rating) || 'N/A',
    posterPath: typeof record.posterPath === 'string' ? record.posterPath : null,
    overview: text(record.overview),
  }
}

function sanitizeSeasons(raw: unknown): MediaSeason[] {
  if (!Array.isArray(raw)) return []
  const list: MediaSeason[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const season = entry as Record<string, unknown>
    const number = num(season.number)
    if (number <= 0) continue
    list.push({
      number,
      name: text(season.name) || `Season ${number}`,
      episodes: Math.max(0, Math.trunc(num(season.episodes))),
    })
  }
  return list
}

function sanitize(raw: unknown): MediaLibrary {
  if (!raw || typeof raw !== 'object') return EMPTY
  const record = raw as Record<string, unknown>
  if (record.version !== VERSION) return EMPTY

  const watchlist: WatchlistEntry[] = []
  if (Array.isArray(record.watchlist)) {
    for (const entry of record.watchlist) {
      if (!entry || typeof entry !== 'object') continue
      const row = entry as Record<string, unknown>
      const item = sanitizeItem(row.item)
      if (!item) continue
      watchlist.push({ item, cert: text(row.cert) || undefined, addedAt: num(row.addedAt) })
    }
  }

  const continueWatching: ContinueEntry[] = []
  if (Array.isArray(record.continueWatching)) {
    for (const entry of record.continueWatching) {
      if (!entry || typeof entry !== 'object') continue
      const row = entry as Record<string, unknown>
      const item = sanitizeItem(row.item)
      if (!item) continue
      continueWatching.push({
        item,
        cert: text(row.cert) || undefined,
        season: Math.max(0, Math.trunc(num(row.season))),
        episode: Math.max(0, Math.trunc(num(row.episode))),
        seasons: sanitizeSeasons(row.seasons),
        at: num(row.at),
      })
    }
  }

  const watched: Record<string, WatchedEpisode[]> = {}
  if (record.watched && typeof record.watched === 'object') {
    for (const [key, value] of Object.entries(record.watched as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue
      const list: WatchedEpisode[] = []
      for (const entry of value) {
        if (!entry || typeof entry !== 'object') continue
        const row = entry as Record<string, unknown>
        const season = Math.trunc(num(row.season))
        const episode = Math.trunc(num(row.episode))
        if (season < 0 || episode <= 0) continue
        list.push({ season, episode, at: num(row.at) })
      }
      if (list.length) watched[key] = list.slice(-MAX_WATCHED_PER_TITLE)
    }
  }

  return {
    watchlist: watchlist.slice(0, MAX_WATCHLIST),
    continueWatching: continueWatching.sort((a, b) => b.at - a.at).slice(0, MAX_CONTINUE),
    watched,
  }
}

function load() {
  if (loaded) return
  loaded = true
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw) state = sanitize(JSON.parse(raw) as unknown)
  } catch {
    state = EMPTY
  }
}

function publish(next: MediaLibrary) {
  state = next
  loaded = true
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: VERSION, ...next }))
  } catch {
    // Storage can be blocked in private mode; the session copy still works.
  }
  listeners.forEach((listener) => listener())
}

export function subscribeMediaLibrary(listener: () => void) {
  load()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getMediaLibrary(): MediaLibrary {
  load()
  return state
}

export function isInWatchlist(item: Pick<MediaItem, 'kind' | 'id'>, library: MediaLibrary = getMediaLibrary()) {
  const key = mediaKey(item)
  return library.watchlist.some((entry) => mediaKey(entry.item) === key)
}

/* Returns true when the title is now in the list. */
export function toggleWatchlist(item: MediaItem & { cert?: string }): boolean {
  load()
  const key = mediaKey(item)
  const exists = state.watchlist.some((entry) => mediaKey(entry.item) === key)
  if (exists) {
    publish({ ...state, watchlist: state.watchlist.filter((entry) => mediaKey(entry.item) !== key) })
    return false
  }
  publish({
    ...state,
    watchlist: [
      {
        item: {
          id: item.id,
          name: item.name,
          kind: item.kind,
          year: item.year,
          rating: item.rating,
          posterPath: item.posterPath,
          overview: item.overview,
        },
        cert: item.cert,
        addedAt: Date.now(),
      },
      ...state.watchlist,
    ].slice(0, MAX_WATCHLIST),
  })
  return true
}

/* The next episode after this one, or null at the end of the known seasons. */
export function nextEpisode(seasons: MediaSeason[], season: number, episode: number) {
  if (!seasons.length) return null
  const current = seasons.find((entry) => entry.number === season)
  if (current && current.episodes > 0 && episode < current.episodes) {
    return { season, episode: episode + 1 }
  }
  const later = seasons
    .filter((entry) => entry.number > season && entry.episodes > 0)
    .sort((a, b) => a.number - b.number)[0]
  if (later) return { season: later.number, episode: 1 }
  return null
}

export function isEpisodeWatched(
  item: Pick<MediaItem, 'kind' | 'id'>,
  season: number,
  episode: number,
  library: MediaLibrary = getMediaLibrary(),
) {
  return (library.watched[mediaKey(item)] ?? []).some(
    (entry) => entry.season === season && entry.episode === episode,
  )
}

/* Saves where the user is now. Newest first, one entry per title. */
export function recordWatch(
  item: MediaItem & { cert?: string },
  season: number,
  episode: number,
  seasons: MediaSeason[] = [],
) {
  load()
  const key = mediaKey(item)
  const entry: ContinueEntry = {
    item: {
      id: item.id,
      name: item.name,
      kind: item.kind,
      year: item.year,
      rating: item.rating,
      posterPath: item.posterPath,
      overview: item.overview,
    },
    cert: item.cert,
    season: Math.max(0, Math.trunc(season)),
    episode: Math.max(0, Math.trunc(episode)),
    seasons: sanitizeSeasons(seasons),
    at: Date.now(),
  }
  const rest = state.continueWatching.filter((row) => mediaKey(row.item) !== key)
  publish({ ...state, continueWatching: [entry, ...rest].slice(0, MAX_CONTINUE) })
}

export function removeContinue(item: Pick<MediaItem, 'kind' | 'id'>) {
  load()
  const key = mediaKey(item)
  if (!state.continueWatching.some((row) => mediaKey(row.item) === key)) return
  publish({ ...state, continueWatching: state.continueWatching.filter((row) => mediaKey(row.item) !== key) })
}

/* Marks an episode seen or unseen. When the episode is the one in Continue
   watching, Continue moves to the next unwatched episode (or leaves when the
   series has no more known episodes). */
export function setEpisodeWatched(
  item: MediaItem & { cert?: string },
  season: number,
  episode: number,
  watched: boolean,
  seasons: MediaSeason[] = [],
) {
  load()
  const key = mediaKey(item)
  const current = state.watched[key] ?? []
  const exists = current.some((entry) => entry.season === season && entry.episode === episode)
  let nextWatched = current
  if (watched && !exists) {
    nextWatched = [...current, { season, episode, at: Date.now() }].slice(-MAX_WATCHED_PER_TITLE)
  } else if (!watched && exists) {
    nextWatched = current.filter((entry) => !(entry.season === season && entry.episode === episode))
  }
  const watchedMap = { ...state.watched }
  if (nextWatched.length) watchedMap[key] = nextWatched
  else delete watchedMap[key]

  let continueWatching = state.continueWatching
  if (watched && seasons.length) {
    const index = continueWatching.findIndex((row) => mediaKey(row.item) === key)
    const entry = index >= 0 ? continueWatching[index] : null
    const isCurrent = !entry || (entry.season === season && entry.episode === episode)
    if (isCurrent) {
      const seen = new Set(nextWatched.map((row) => `${row.season}:${row.episode}`))
      let target = nextEpisode(seasons, season, episode)
      while (target && seen.has(`${target.season}:${target.episode}`)) {
        target = nextEpisode(seasons, target.season, target.episode)
      }
      if (target) {
        const base: ContinueEntry = entry ?? {
          item: {
            id: item.id,
            name: item.name,
            kind: item.kind,
            year: item.year,
            rating: item.rating,
            posterPath: item.posterPath,
            overview: item.overview,
          },
          cert: item.cert,
          season,
          episode,
          seasons: sanitizeSeasons(seasons),
          at: Date.now(),
        }
        const nextEntry: ContinueEntry = {
          ...base,
          season: target.season,
          episode: target.episode,
          seasons: sanitizeSeasons(seasons),
          at: Date.now(),
        }
        continueWatching = [nextEntry, ...continueWatching.filter((row) => mediaKey(row.item) !== key)].slice(
          0,
          MAX_CONTINUE,
        )
      } else if (entry) {
        continueWatching = continueWatching.filter((row) => mediaKey(row.item) !== key)
      }
    }
  }

  publish({ ...state, watched: watchedMap, continueWatching })
}
