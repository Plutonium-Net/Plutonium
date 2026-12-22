import type { Album, Artist, SearchBundle, Track } from '../types'
import { fetchJson, positiveNumber } from '../util'

const API_BASE = (process.env.DEEZER_API_BASE || 'https://api.deezer.com').replace(/\/+$/, '')
const TIMEOUT_MS = Number(process.env.DEEZER_TIMEOUT_MS) || 8000

type DeezerArtistRef = {
  id?: number
  name?: string
  picture?: string
  picture_medium?: string
  picture_big?: string
  picture_xl?: string
}

type DeezerAlbumRef = {
  id?: number
  title?: string
  cover?: string
  cover_small?: string
  cover_medium?: string
  cover_big?: string
  cover_xl?: string
  nb_tracks?: number
  release_date?: string
  artist?: DeezerArtistRef
}

type DeezerTrack = {
  id?: number
  title?: string
  duration?: number
  explicit_lyrics?: boolean
  isrc?: string
  preview?: string
  artist?: DeezerArtistRef
  album?: DeezerAlbumRef
}

type DeezerList<T> = { data?: T[] }

function coverOf(album: DeezerAlbumRef | undefined): string | undefined {
  if (!album) return undefined
  return album.cover_xl || album.cover_big || album.cover_medium || album.cover
}

function pictureOf(artist: DeezerArtistRef | undefined): string | undefined {
  if (!artist) return undefined
  return artist.picture_xl || artist.picture_big || artist.picture_medium || artist.picture
}

function toTrack(raw: DeezerTrack): Track | null {
  if (!raw || raw.id === undefined || !raw.title) return null
  return {
    id: raw.id,
    title: raw.title.trim(),
    artist: raw.artist?.name?.trim() || 'Unknown artist',
    artistId: raw.artist?.id,
    album: raw.album?.title?.trim() || undefined,
    albumId: raw.album?.id,
    artwork: coverOf(raw.album),
    duration: positiveNumber(raw.duration),
    explicit: raw.explicit_lyrics === true,
    isrc: typeof raw.isrc === 'string' && raw.isrc ? raw.isrc : undefined,
    source: 'deezer',
  }
}

export function toAlbum(raw: DeezerAlbumRef): Album | null {
  if (!raw || raw.id === undefined || !raw.title) return null
  return {
    id: raw.id,
    title: raw.title.trim(),
    cover: coverOf(raw),
    artist: raw.artist?.name
      ? { id: raw.artist.id ?? 0, name: raw.artist.name }
      : undefined,
    releaseDate: raw.release_date,
    numberOfTracks: raw.nb_tracks,
  }
}

function toArtist(raw: DeezerArtistRef): Artist | null {
  if (!raw || raw.id === undefined || !raw.name) return null
  return { id: raw.id, name: raw.name.trim(), picture: pictureOf(raw) }
}

function listOf<T>(body: unknown): T[] {
  if (!body || typeof body !== 'object') return []
  const data = (body as DeezerList<T>).data
  return Array.isArray(data) ? data : []
}

export async function deezerSearchTracks(query: string, limit: number): Promise<Track[]> {
  const url = new URL(`${API_BASE}/search`)
  url.searchParams.set('q', query)
  url.searchParams.set('limit', String(Math.min(Math.max(limit, 1), 100)))
  const body = await fetchJson<unknown>(url.toString(), { timeoutMs: TIMEOUT_MS })
  return listOf<DeezerTrack>(body)
    .map(toTrack)
    .filter((track): track is Track => track !== null)
}

export async function deezerSearch(query: string, limit: number): Promise<SearchBundle> {
  const [tracksRaw, albumsRaw, artistsRaw] = await Promise.allSettled([
    deezerSearchTracks(query, limit),
    (async () => {
      const url = new URL(`${API_BASE}/search/album`)
      url.searchParams.set('q', query)
      url.searchParams.set('limit', '8')
      return fetchJson<unknown>(url.toString(), { timeoutMs: TIMEOUT_MS })
    })(),
    (async () => {
      const url = new URL(`${API_BASE}/search/artist`)
      url.searchParams.set('q', query)
      url.searchParams.set('limit', '8')
      return fetchJson<unknown>(url.toString(), { timeoutMs: TIMEOUT_MS })
    })(),
  ])
  const tracks = tracksRaw.status === 'fulfilled' ? tracksRaw.value : []
  const albums =
    albumsRaw.status === 'fulfilled'
      ? listOf<DeezerAlbumRef>(albumsRaw.value)
          .map(toAlbum)
          .filter((album): album is Album => album !== null)
      : []
  const artists =
    artistsRaw.status === 'fulfilled'
      ? listOf<DeezerArtistRef>(artistsRaw.value)
          .map(toArtist)
          .filter((artist): artist is Artist => artist !== null)
      : []
  return { tracks, albums, artists }
}

export async function deezerChart(): Promise<{ tracks: Track[]; albums: Album[] }> {
  const body = await fetchJson<{ tracks?: DeezerList<DeezerTrack>; albums?: DeezerList<DeezerAlbumRef> }>(
    `${API_BASE}/chart`,
    { timeoutMs: TIMEOUT_MS },
  )
  const tracks = listOf<DeezerTrack>(body.tracks)
    .map(toTrack)
    .filter((track): track is Track => track !== null)
  const albums = listOf<DeezerAlbumRef>(body.albums)
    .map(toAlbum)
    .filter((album): album is Album => album !== null)
  return { tracks, albums }
}

export async function deezerPreviewUrl(id: string | number): Promise<string | null> {
  if (!/^\d+$/.test(String(id))) return null
  try {
    const body = await fetchJson<DeezerTrack>(`${API_BASE}/track/${encodeURIComponent(String(id))}`, {
      timeoutMs: TIMEOUT_MS,
    })
    return typeof body.preview === 'string' && /^https?:\/\//.test(body.preview) ? body.preview : null
  } catch {
    return null
  }
}
