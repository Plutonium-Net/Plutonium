import type { MusicTrack } from './api'

/*
 * Lyrics come from LRCLIB: free, no key, and it answers with CORS open, so the
 * browser can call it directly. Synced lines feed the karaoke view; plain text
 * is the fallback when the entry has no timings.
 */
const LRCLIB = 'https://lrclib.net/api'

export type LyricLine = { time: number; text: string }

export type Lyrics = {
  plain: string | null
  synced: LyricLine[]
}

type LrclibEntry = {
  plainLyrics?: string | null
  syncedLyrics?: string | null
}

function cleanArtist(track: MusicTrack): string {
  return (track.artist ?? '').split(',')[0].replace(/\s+feat\.?.*$/i, '').trim()
}

function cleanTitle(title: string): string {
  return title.replace(/\s*\((?:feat|ft)\.?[^)]*\)/i, '').trim()
}

/* LRC lines look like `[00:12.34] words`, sometimes with word tags too. */
function parseSynced(raw: string): LyricLine[] {
  const lines: LyricLine[] = []

  for (const rawLine of raw.split('\n')) {
    const stamps = [...rawLine.matchAll(/\[(\d{1,2}):(\d{2}(?:\.\d{1,3})?)\]/g)]
    if (!stamps.length) continue

    const text = rawLine
      .replace(/\[[^\]]*\]/g, '')
      .replace(/<[^>]*>/g, '')
      .trim()
    if (!text) continue

    for (const stamp of stamps) {
      lines.push({ time: Number(stamp[1]) * 60 + Number(stamp[2]), text })
    }
  }

  return lines.sort((a, b) => a.time - b.time)
}

function fromEntry(entry: LrclibEntry | null | undefined): Lyrics | null {
  if (!entry) return null

  const synced = typeof entry.syncedLyrics === 'string' ? parseSynced(entry.syncedLyrics) : []
  const plain =
    typeof entry.plainLyrics === 'string' && entry.plainLyrics.trim()
      ? entry.plainLyrics.trim()
      : null

  if (!synced.length && !plain) return null
  return { plain, synced }
}

export async function fetchLyrics(track: MusicTrack, signal?: AbortSignal): Promise<Lyrics | null> {
  const artist = cleanArtist(track)
  const title = cleanTitle(track.title)
  if (!artist || !title) return null

  const params = new URLSearchParams({ artist_name: artist, track_name: title })
  if (track.album) params.set('album_name', cleanTitle(track.album))
  if (track.duration) params.set('duration', String(Math.round(track.duration)))

  try {
    const exact = await fetch(`${LRCLIB}/get?${params.toString()}`, { signal })
    if (exact.ok) {
      const lyrics = fromEntry((await exact.json()) as LrclibEntry)
      if (lyrics?.synced.length) return lyrics
      if (lyrics) return lyrics
    }
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') return null
  }

  /* Titles carry features and edits, so fall back to a looser search. */
  const search = await fetch(
    `${LRCLIB}/search?${new URLSearchParams({ artist_name: artist, track_name: title }).toString()}`,
    { signal },
  )
  if (!search.ok) return null

  const list = (await search.json()) as LrclibEntry[]
  if (!Array.isArray(list)) return null

  let fallback: Lyrics | null = null
  for (const entry of list) {
    const lyrics = fromEntry(entry)
    if (!lyrics) continue
    if (lyrics.synced.length) return lyrics
    if (!fallback) fallback = lyrics
  }
  return fallback
}
