import type { Album, Artist, SearchBundle, Source, Track } from '../types'
import { errMessage, firstArtist, normaliseText } from '../util'
import { audiusSearch } from './audius'
import { deezerChart, deezerSearch } from './deezer'
import { neteaseSearch } from './netease'
import { tidalSearch } from './tidal'

function trackKey(track: Track): string {
  return `${normaliseText(track.title)}|${normaliseText(firstArtist(track.artist))}`
}

function albumKey(album: Album): string {
  return `${normaliseText(album.title)}|${normaliseText(album.artist?.name ?? '')}`
}

function artistKey(artist: Artist): string {
  return normaliseText(artist.name)
}

export function dedupeTracks(tracks: Track[], limit: number): Track[] {
  const seen = new Set<string>()
  const out: Track[] = []
  for (const track of tracks) {
    const key = trackKey(track)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(track)
    if (out.length >= limit) break
  }
  return out
}

export function dedupeAlbums(albums: Album[], limit: number): Album[] {
  const seen = new Set<string>()
  const out: Album[] = []
  for (const album of albums) {
    const key = albumKey(album)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(album)
    if (out.length >= limit) break
  }
  return out
}

export function dedupeArtists(artists: Artist[], limit: number): Artist[] {
  const seen = new Set<string>()
  const out: Artist[] = []
  for (const artist of artists) {
    const key = artistKey(artist)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(artist)
    if (out.length >= limit) break
  }
  return out
}

export type MusicSearchResponse = {
  items: Track[]
  albums: Album[]
  artists: Artist[]
  source: 'auto'
}

// Audius and Deezer carry many covers and remixes. Drop them unless the query
// itself asks for that kind of version.
const VARIANT = /\b(cover|karaoke|remix|8d|sped up|nightcore|slowed|reverb|instrumental)\b/i

function keepVersion(track: Track, query: string): boolean {
  return VARIANT.test(query) || !VARIANT.test(track.title)
}

export async function searchSource(query: string, limit: number, source: Source): Promise<SearchBundle> {
  const count = Math.min(Math.max(limit, 1), 50)
  const bundle =
    source === 'netease'
      ? await neteaseSearch(query, count)
      : source === 'audius'
        ? await audiusSearch(query, count)
        : source === 'deezer'
          ? await deezerSearch(query, count)
          : await tidalSearch(query, count)
  return {
    tracks: dedupeTracks(
      bundle.tracks.filter((track) => keepVersion(track, query)),
      count,
    ),
    albums: dedupeAlbums(bundle.albums, 12),
    artists: dedupeArtists(bundle.artists, 12),
  }
}

export async function searchAll(query: string, limit: number): Promise<MusicSearchResponse> {
  const count = Math.min(Math.max(limit, 1), 50)
  // Preference order: NetEase first (full playback), then Audius, Deezer, TIDAL.
  const settled = await Promise.allSettled([
    neteaseSearch(query, count),
    audiusSearch(query, count),
    deezerSearch(query, count),
    tidalSearch(query, count),
  ])
  const bundles: SearchBundle[] = []
  for (const result of settled) {
    if (result.status === 'fulfilled') bundles.push(result.value)
    else console.warn('[search] provider failed:', errMessage(result.reason))
  }
  return {
    items: dedupeTracks(
      bundles.flatMap((bundle) => bundle.tracks).filter((track) => keepVersion(track, query)),
      count,
    ),
    albums: dedupeAlbums(bundles.flatMap((bundle) => bundle.albums), 12),
    artists: dedupeArtists(bundles.flatMap((bundle) => bundle.artists), 12),
    source: 'auto',
  }
}

export async function browseAll(limit = 30): Promise<{
  rows: { hits: Track[] }
  albums: Album[]
}> {
  let tracks: Track[] = []
  let albums: Album[] = []
  try {
    const chart = await deezerChart()
    tracks = chart.tracks
    albums = chart.albums
  } catch (err) {
    console.warn('[browse] Deezer chart failed:', errMessage(err))
  }

  if (tracks.length < limit) {
    try {
      const extra = await deezerSearch('top hits', limit + 5)
      tracks = dedupeTracks([...tracks, ...extra.tracks], limit)
      albums = dedupeAlbums([...albums, ...extra.albums], 12)
    } catch (err) {
      console.warn('[browse] Deezer top-up failed:', errMessage(err))
    }
  }

  if (!tracks.length) {
    try {
      const fallback = await searchAll('top hits', limit)
      tracks = fallback.items
      if (!albums.length) albums = fallback.albums
    } catch (err) {
      console.warn('[browse] fallback search failed:', errMessage(err))
    }
  }

  return {
    rows: { hits: tracks.slice(0, limit) },
    albums: dedupeAlbums(albums, 12),
  }
}
