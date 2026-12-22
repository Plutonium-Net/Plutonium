import type { SearchBundle, Track } from '../types'
import { fetchJson, positiveNumber } from '../util'

const API_BASE = (process.env.AUDIUS_API_BASE || 'https://api.audius.co/v1').replace(/\/+$/, '')
const TIMEOUT_MS = Number(process.env.AUDIUS_TIMEOUT_MS) || 8000

type AudiusArtwork = Record<string, string | string[] | undefined>

type AudiusTrack = {
  id?: string
  track_id?: number
  title?: string
  duration?: number
  isrc?: string | null
  is_streamable?: boolean
  is_stream_gated?: boolean
  is_delete?: boolean
  artwork?: AudiusArtwork | null
  user?: { id?: string; name?: string; profile_picture?: AudiusArtwork | null }
  artists?: Array<{ name?: string }>
}

type AudiusSearchResponse = { data?: AudiusTrack[] }

function imageUrl(art: AudiusArtwork | null | undefined): string | undefined {
  if (!art) return undefined
  for (const size of ['1000x1000', '480x480', '150x150', '640x480']) {
    const value = art[size]
    if (typeof value === 'string' && value) return value
  }
  return undefined
}

function toTrack(raw: AudiusTrack): Track | null {
  if (!raw || raw.is_delete === true || raw.is_streamable === false || raw.is_stream_gated === true) return null
  const id = raw.track_id ?? raw.id
  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (!id || !title) return null
  const artist =
    raw.user?.name?.trim() ||
    raw.artists
      ?.map((entry) => entry.name?.trim())
      .filter(Boolean)
      .join(', ') ||
    'Unknown artist'
  return {
    id,
    title,
    artist,
    artwork: imageUrl(raw.artwork) ?? imageUrl(raw.user?.profile_picture),
    duration: positiveNumber(raw.duration),
    isrc: typeof raw.isrc === 'string' && raw.isrc ? raw.isrc : undefined,
    source: 'audius',
  }
}

export async function audiusSearch(query: string, limit: number): Promise<SearchBundle> {
  const url = new URL(`${API_BASE}/tracks/search`)
  url.searchParams.set('query', query)
  url.searchParams.set('limit', String(Math.min(Math.max(limit, 1), 50)))
  const body = await fetchJson<AudiusSearchResponse>(url.toString(), { timeoutMs: TIMEOUT_MS })
  const tracks = (Array.isArray(body.data) ? body.data : [])
    .map(toTrack)
    .filter((track): track is Track => track !== null)
  return { tracks, albums: [], artists: [] }
}

export function isAudiusId(id: string | number): boolean {
  return /^\d+$/.test(String(id))
}

export function audiusStreamUrl(id: string | number): string {
  return `${API_BASE}/tracks/${encodeURIComponent(String(id))}/stream`
}
