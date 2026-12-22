/*
 * Client for MAPI, the music backend on the Music branch of the repo.
 * Calls go through our own Worker's /music proxy, which forwards them to the
 * instance named by MUSIC_ORIGIN in its environment and answers that
 * instance's /api/music/* routes from /music/api/music/*.
 *
 * Point the app at another instance (or the origin directly) with VITE_MUSIC_API.
 */
const configured = (import.meta.env.VITE_MUSIC_API as string | undefined)?.trim()

export const MUSIC_API_BASE = (configured || 'https://api.plutoniumnet.work/music').replace(/\/+$/, '')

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
  if (artwork.startsWith(MUSIC_API_BASE) || artwork.startsWith('data:')) return artwork
  return `${MUSIC_API_BASE}/api/music/art?u=${encodeURIComponent(artwork)}`
}

export function streamUrl(track: MusicTrack): string {
  const params = new URLSearchParams({ id: String(track.id) })
  if (track.source) params.set('source', track.source)
  if (track.title) params.set('title', track.title)
  if (track.artist) params.set('artist', track.artist)
  if (track.duration) params.set('duration', String(track.duration))
  if (track.isrc) params.set('isrc', track.isrc)
  return `${MUSIC_API_BASE}/api/music/stream?${params.toString()}`
}

export function trackKey(track: MusicTrack): string {
  return `${track.source ?? 'track'}:${track.id}`
}

/* True when the backend has the track on disk or in its Stelena store. Any
 * failed check returns true so the player never shows a false slow-load notice. */
export async function isTrackCached(track: MusicTrack, signal?: AbortSignal): Promise<boolean> {
  const params = new URLSearchParams({ id: String(track.id) })
  if (track.source) params.set('source', track.source)
  if (track.title) params.set('title', track.title)
  if (track.artist) params.set('artist', track.artist)
  if (track.duration) params.set('duration', String(track.duration))
  try {
    const response = await fetch(`${MUSIC_API_BASE}/api/music/cache?${params.toString()}`, { signal })
    if (!response.ok) return true
    const body = (await response.json()) as { cached?: boolean }
    return body.cached !== false
  } catch {
    return true
  }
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
  const response = await fetch(`${MUSIC_API_BASE}/api/music/browse`, { signal })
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
    `${MUSIC_API_BASE}/api/music/search?q=${encodeURIComponent(query)}&limit=24`,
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
