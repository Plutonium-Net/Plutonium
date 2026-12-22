import type { SearchBundle, Track } from '../types'
import { BROWSER_UA, fetchJson, fetchWithTimeout, positiveNumber } from '../util'

const API_BASE = (process.env.NETEASE_API_BASE || 'https://music.163.com').replace(/\/+$/, '')
const METING_BASE = process.env.METING_BASE || 'https://api.qijieya.cn/meting/'
const TIMEOUT_MS = Number(process.env.NETEASE_TIMEOUT_MS) || 8000

const NET_HEADERS: Record<string, string> = {
  accept: 'application/json, text/plain, */*',
  'accept-language': 'en-US,en;q=0.9',
  referer: 'https://music.163.com/',
  'user-agent': BROWSER_UA,
}

type NeteaseArtist = { id?: number; name?: string }

type NeteaseSong = {
  id?: number
  name?: string
  duration?: number
  fee?: number
  artists?: NeteaseArtist[]
  album?: { id?: number; name?: string; picUrl?: string }
}

type NeteaseSearchResponse = {
  result?: { songs?: NeteaseSong[]; songCount?: number }
  code?: number
}

type NeteaseDetailResponse = {
  songs?: Array<{ id?: number; album?: { picUrl?: string } }>
}

function toTrack(raw: NeteaseSong): Track | null {
  if (!raw || raw.id === undefined || !raw.name) return null
  const artist =
    raw.artists
      ?.map((entry) => entry.name?.trim())
      .filter(Boolean)
      .join(', ') || 'Unknown artist'
  return {
    id: raw.id,
    title: raw.name.trim(),
    artist,
    artistId: raw.artists?.[0]?.id,
    album: raw.album?.name?.trim() || undefined,
    albumId: raw.album?.id,
    artwork: raw.album?.picUrl || undefined,
    duration: raw.duration ? positiveNumber(Math.round(raw.duration / 1000)) : undefined,
    source: 'netease',
  }
}

async function addCovers(tracks: Track[]): Promise<void> {
  const missing = tracks.filter((track) => !track.artwork && /^\d+$/.test(String(track.id)))
  if (!missing.length) return
  const ids = missing.map((track) => Number(track.id))
  try {
    const url = `${API_BASE}/api/song/detail/?ids=${encodeURIComponent(JSON.stringify(ids))}`
    const body = await fetchJson<NeteaseDetailResponse>(url, { headers: NET_HEADERS, timeoutMs: 6000 })
    const covers = new Map<string, string>()
    for (const song of body.songs ?? []) {
      const pic = song.album?.picUrl
      if (song.id !== undefined && typeof pic === 'string' && pic) covers.set(String(song.id), pic)
    }
    for (const track of missing) {
      const cover = covers.get(String(track.id))
      if (cover) track.artwork = cover
    }
  } catch {
    // Covers are optional; the track list still works without them.
  }
}

export async function neteaseSearch(query: string, limit: number): Promise<SearchBundle> {
  const url = new URL(`${API_BASE}/api/search/get`)
  url.searchParams.set('s', query)
  url.searchParams.set('type', '1')
  url.searchParams.set('limit', String(Math.min(Math.max(limit, 1), 50)))
  url.searchParams.set('offset', '0')
  const body = await fetchJson<NeteaseSearchResponse>(url.toString(), {
    headers: NET_HEADERS,
    timeoutMs: TIMEOUT_MS,
  })
  const songs = Array.isArray(body.result?.songs) ? body.result.songs : []
  const tracks = songs.map(toTrack).filter((track): track is Track => track !== null)
  await addCovers(tracks)
  return { tracks, albums: [], artists: [] }
}

function usableUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    // NetEase answers dead or unlicensed tracks with a redirect to /404.
    if (/(^|\.)music\.163\.com$/i.test(url.hostname) && /^\/404(\/|$|\.)/.test(url.pathname)) return null
    return url.toString()
  } catch {
    return null
  }
}

async function metingUrl(id: string): Promise<string | null> {
  const meting = new URL(METING_BASE)
  meting.searchParams.set('server', 'netease')
  meting.searchParams.set('type', 'url')
  meting.searchParams.set('id', id)
  meting.searchParams.set('br', '320')
  try {
    const res = await fetchWithTimeout(
      meting.toString(),
      { redirect: 'manual', headers: { accept: '*/*', 'user-agent': BROWSER_UA } },
      8000,
    )
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      res.body?.cancel().catch(() => {})
      const url = usableUrl(location ? new URL(location, meting).toString() : null)
      if (url) return url
    } else {
      const contentType = res.headers.get('content-type') || ''
      if (res.ok && contentType.includes('application/json')) {
        const body = (await res.json()) as { url?: unknown }
        if (typeof body.url === 'string') {
          const url = usableUrl(body.url)
          if (url) return url
        }
      } else if (res.ok && contentType.startsWith('audio/')) {
        res.body?.cancel().catch(() => {})
        return meting.toString()
      } else {
        res.body?.cancel().catch(() => {})
      }
    }
  } catch {
    // Fall through to the direct NetEase URL.
  }
  return null
}

async function outerUrl(id: string): Promise<string | null> {
  const outer = `${API_BASE}/song/media/outer/url?id=${id}.mp3`
  try {
    const res = await fetchWithTimeout(outer, { redirect: 'manual', headers: NET_HEADERS }, 6000)
    const location = res.headers.get('location')
    res.body?.cancel().catch(() => {})
    if (res.status >= 300 && res.status < 400) {
      return usableUrl(location ? new URL(location, outer).toString() : null)
    }
    if (res.ok && (res.headers.get('content-type') || '').startsWith('audio/')) return outer
  } catch {
    // No direct URL.
  }
  return null
}

/** Resolve a NetEase song id to a playable audio URL. */
export async function resolveNeteaseUrl(id: string | number): Promise<string | null> {
  const songId = String(id)
  if (!/^\d+$/.test(songId)) return null
  return (await metingUrl(songId)) ?? (await outerUrl(songId))
}
