import { fetchWithTimeout } from '../util'

const API_BASE = (process.env.LRCLIB_API_BASE || 'https://lrclib.net/api').replace(/\/+$/, '')
const USER_AGENT = 'Plutonium-MAPI/1.0 (+https://plutoniumnet.work)'
const TIMEOUT_MS = Number(process.env.LYRICS_TIMEOUT_MS) || 8000

type LrclibEntry = {
  id?: number
  trackName?: string
  artistName?: string
  albumName?: string
  duration?: number
  plainLyrics?: string | null
  syncedLyrics?: string | null
  instrumental?: boolean
}

export type LyricsResult = {
  track: string
  artist: string
  album?: string
  duration?: number
  plain: string | null
  synced: string | null
  instrumental: boolean
  source: 'lrclib'
}

const HEADERS = { 'user-agent': USER_AGENT, accept: 'application/json' }

function pickEntry(
  entry: LrclibEntry | null | undefined,
  params: { track: string; artist: string; album?: string; duration?: number },
): LyricsResult | null {
  if (!entry) return null
  const plain = typeof entry.plainLyrics === 'string' && entry.plainLyrics.trim() ? entry.plainLyrics.trim() : null
  const synced = typeof entry.syncedLyrics === 'string' && entry.syncedLyrics.trim() ? entry.syncedLyrics.trim() : null
  const instrumental = entry.instrumental === true
  if (!plain && !synced && !instrumental) return null
  return {
    track: entry.trackName || params.track,
    artist: entry.artistName || params.artist,
    album: entry.albumName || params.album,
    duration: entry.duration,
    plain,
    synced,
    instrumental,
    source: 'lrclib',
  }
}

/** Ask LRCLIB for an exact match first, then fall back to its search. */
export async function fetchLyrics(params: {
  track: string
  artist: string
  album?: string
  duration?: number
}): Promise<LyricsResult | null> {
  const exact = new URLSearchParams({ track_name: params.track, artist_name: params.artist })
  if (params.album) exact.set('album_name', params.album)
  if (params.duration) exact.set('duration', String(Math.round(params.duration)))

  try {
    const res = await fetchWithTimeout(`${API_BASE}/get?${exact.toString()}`, { headers: HEADERS }, TIMEOUT_MS)
    if (res.ok) {
      const body = (await res.json()) as LrclibEntry
      const picked = pickEntry(body, params)
      if (picked) return picked
    } else {
      res.body?.cancel().catch(() => {})
    }
  } catch {
    // Try the looser search below.
  }

  const search = new URLSearchParams({ track_name: params.track, artist_name: params.artist })
  try {
    const res = await fetchWithTimeout(`${API_BASE}/search?${search.toString()}`, { headers: HEADERS }, TIMEOUT_MS)
    if (!res.ok) {
      res.body?.cancel().catch(() => {})
      return null
    }
    const list = (await res.json()) as LrclibEntry[]
    if (!Array.isArray(list)) return null
    let firstPlain: LyricsResult | null = null
    for (const entry of list) {
      const picked = pickEntry(entry, params)
      if (!picked) continue
      if (picked.synced) return picked
      if (!firstPlain) firstPlain = picked
    }
    return firstPlain
  } catch {
    return null
  }
}
