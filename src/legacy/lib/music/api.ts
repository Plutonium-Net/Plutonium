/*
 * Client for MAPI, the music backend on the Music branch of the repo.
 * Calls go straight to one of the five MAPI servers; the API Worker is not
 * in the path. By default the client probes all five and keeps the fastest.
 * A manual choice is stored in localStorage and survives reloads.
 */

export type MusicServer = {
  id: string
  label: string
  base: string
}

export const MUSIC_SERVERS: MusicServer[] = [
  { id: 'us-east-1', label: 'US East 1', base: 'https://mapi-us-east-1.plutoniumnet.work' },
  { id: 'us-east-2', label: 'US East 2', base: 'https://mapi-us-east-2.plutoniumnet.work' },
  { id: 'us-west', label: 'US West', base: 'https://mapi-us-west.plutoniumnet.work' },
  { id: 'europe', label: 'Europe', base: 'https://mapi-europe.plutoniumnet.work' },
  { id: 'asia', label: 'Asia', base: 'https://mapi-asia.plutoniumnet.work' },
]

export const DEFAULT_MUSIC_SERVER_ID = 'us-east-1'

const SERVER_KEY = 'pluto:music:server'
const AUTO_KEY = 'pluto:music:auto'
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

export function musicServerById(id: string): MusicServer {
  return (
    MUSIC_SERVERS.find((server) => server.id === id) ??
    MUSIC_SERVERS.find((server) => server.id === DEFAULT_MUSIC_SERVER_ID)!
  )
}

const savedPreference = readStore(SERVER_KEY)
let preference: string =
  savedPreference && MUSIC_SERVERS.some((server) => server.id === savedPreference)
    ? savedPreference
    : 'auto'

const savedAuto = readStore(AUTO_KEY)
let activeId: string =
  preference !== 'auto'
    ? preference
    : savedAuto && MUSIC_SERVERS.some((server) => server.id === savedAuto)
      ? savedAuto
      : DEFAULT_MUSIC_SERVER_ID

const serverListeners = new Set<() => void>()
let probeToken = 0

function publishServer(id: string) {
  if (id === activeId) return
  activeId = id
  serverListeners.forEach((listener) => listener())
}

export function getMusicServerId(): string {
  return activeId
}

export function getMusicServerPreference(): string {
  return preference
}

export function getMusicServerBase(): string {
  return musicServerById(activeId).base
}

export function subscribeMusicServer(listener: () => void) {
  serverListeners.add(listener)
  return () => {
    serverListeners.delete(listener)
  }
}

/* Probe every server and keep the one that answers first. */
export async function autoSelectMusicServer(): Promise<string> {
  if (preference !== 'auto') return activeId
  const token = ++probeToken

  const probes = MUSIC_SERVERS.map(async (server) => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
    const started = performance.now()
    try {
      const response = await fetch(`${server.base}/api/music/source`, {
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
  const chosen = fastest?.id ?? DEFAULT_MUSIC_SERVER_ID
  writeStore(AUTO_KEY, chosen)
  publishServer(chosen)
  return chosen
}

/* Pass 'auto' to let the client pick, or a server id to pin one. */
export function setMusicServerPreference(value: string) {
  if (value === 'auto') {
    preference = 'auto'
    writeStore(SERVER_KEY, null)
    void autoSelectMusicServer()
    return
  }
  if (!MUSIC_SERVERS.some((server) => server.id === value)) return
  preference = value
  writeStore(SERVER_KEY, value)
  probeToken += 1
  publishServer(value)
}

export type MusicServerPing = { ok: boolean; latency: number | null }

export async function probeMusicServers(timeoutMs = 5000): Promise<Record<string, MusicServerPing>> {
  const results = await Promise.all(
    MUSIC_SERVERS.map(async (server) => {
      const controller = new AbortController()
      const timer = window.setTimeout(() => controller.abort(), timeoutMs)
      const started = performance.now()
      try {
        const response = await fetch(`${server.base}/api/music/source`, {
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

  const map: Record<string, MusicServerPing> = {}
  MUSIC_SERVERS.forEach((server, index) => {
    map[server.id] = results[index]
  })
  return map
}

export type MusicTrack = {
  id: number | string
  title: string
  artist: string
  artistId?: number
  album?: string
  albumId?: number
  artwork?: string
  duration?: number
  explicit?: boolean
  isrc?: string
  source?: 'tidal' | 'ytm' | string
}

export type MusicAlbum = {
  id: number
  title: string
  cover?: string
  artist?: { id: number; name: string }
  releaseDate?: string
  numberOfTracks?: number
}

export type MusicArtist = {
  id: number
  name: string
  picture?: string
}

export type MusicSearchResult = {
  items: MusicTrack[]
  albums: MusicAlbum[]
  artists: MusicArtist[]
}

/* Covers come from the providers' own CDNs; MAPI proxies them so a grid
 * of artwork does not walk into the providers' rate limits. */
export function artUrl(artwork: string | null | undefined): string | null {
  if (!artwork) return null
  const base = getMusicServerBase()
  if (artwork.startsWith(base) || artwork.startsWith('data:')) return artwork
  return `${base}/api/music/art?u=${encodeURIComponent(artwork)}`
}

export function streamUrl(track: MusicTrack): string {
  const params = new URLSearchParams({ id: String(track.id) })
  if (track.source) params.set('source', track.source)
  if (track.title) params.set('title', track.title)
  if (track.artist) params.set('artist', track.artist)
  if (track.duration) params.set('duration', String(track.duration))
  if (track.isrc) params.set('isrc', track.isrc)
  return `${getMusicServerBase()}/api/music/stream?${params.toString()}`
}

export function trackKey(track: MusicTrack): string {
  return `${track.source ?? 'track'}:${track.id}`
}

/* Used when tracks come back from storage as well as from the API. */
export function normaliseTrack(raw: unknown): MusicTrack | null {
  if (!raw || typeof raw !== 'object') return null
  const track = raw as Partial<MusicTrack>
  if (track.id === undefined || track.id === null) return null
  if (typeof track.title !== 'string' || !track.title) return null
  return {
    id: track.id,
    title: track.title,
    artist: typeof track.artist === 'string' ? track.artist : '',
    artistId: typeof track.artistId === 'number' ? track.artistId : undefined,
    album: typeof track.album === 'string' ? track.album : undefined,
    albumId: typeof track.albumId === 'number' ? track.albumId : undefined,
    artwork: typeof track.artwork === 'string' && track.artwork ? track.artwork : undefined,
    duration: typeof track.duration === 'number' ? track.duration : undefined,
    explicit: track.explicit === true,
    isrc: typeof track.isrc === 'string' ? track.isrc : undefined,
    source: typeof track.source === 'string' ? track.source : undefined,
  }
}

/* The backend's own front page: what is popular right now. */
export async function browseMusic(signal?: AbortSignal): Promise<MusicTrack[]> {
  const response = await fetch(`${getMusicServerBase()}/api/music/browse`, { signal })
  if (!response.ok) throw new Error(`Music server answered ${response.status}`)

  const body = (await response.json()) as { rows?: { hits?: unknown } }
  const hits = Array.isArray(body.rows?.hits) ? body.rows.hits : []

  return hits
    .map(normaliseTrack)
    .filter((track): track is MusicTrack => track !== null)
    .slice(0, 30)
}

export async function searchMusic(query: string, signal?: AbortSignal): Promise<MusicSearchResult> {
  const response = await fetch(
    `${getMusicServerBase()}/api/music/search?q=${encodeURIComponent(query)}&limit=24`,
    { signal },
  )
  if (!response.ok) throw new Error(`Music server answered ${response.status}`)

  const body = (await response.json()) as { items?: unknown[]; albums?: unknown; artists?: unknown }

  return {
    items: Array.isArray(body.items)
      ? body.items.map(normaliseTrack).filter((track): track is MusicTrack => track !== null)
      : [],
    albums: Array.isArray(body.albums) ? (body.albums as MusicAlbum[]) : [],
    artists: Array.isArray(body.artists) ? (body.artists as MusicArtist[]) : [],
  }
}
