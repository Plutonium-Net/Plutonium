import type { MusicTrack } from './api'

/*
 * Word-timed lyrics come from SyncLRC (karaoke LRC, CORS open, so the browser
 * calls it directly); LRCLIB backs it up with line-synced and plain text for
 * tracks SyncLRC has not timed word by word.
 */
const SYNCLRC = 'https://api.synclrc.dev'
const LRCLIB = 'https://lrclib.net/api'

export type LyricWord = { time: number; text: string }

export type LyricLine = {
  time: number
  text: string
  /* Per-word start times; null when the entry is only line-synced. */
  words: LyricWord[] | null
}

export type Lyrics = {
  plain: string | null
  synced: LyricLine[]
}

type LrclibEntry = {
  plainLyrics?: string | null
  syncedLyrics?: string | null
}

type SynclrcEntry = {
  karaoke?: string | null
  synced?: string | null
  plain?: string | null
}

const LINE_STAMP = /\[(\d{1,2}):(\d{2}(?:\.\d{1,3})?)\]/g
const WORD_STAMP = /<(\d{1,2}):(\d{2}(?:\.\d{1,3})?)>/g

function cleanArtist(track: MusicTrack): string {
  return (track.artist ?? '').split(',')[0].replace(/\s+feat\.?.*$/i, '').trim()
}

function cleanTitle(title: string): string {
  return title.replace(/\s*\((?:feat|ft)\.?[^)]*\)/i, '').trim()
}

function seconds(minutes: string, rest: string): number {
  return Number(minutes) * 60 + Number(rest)
}

/* `<mm:ss.xx>` tags inside a line mark the start of each word. */
function parseWords(rawLine: string): LyricWord[] | null {
  const marks = [...rawLine.matchAll(WORD_STAMP)]
  if (!marks.length) return null

  const words: LyricWord[] = []

  for (let i = 0; i < marks.length; i += 1) {
    const mark = marks[i]
    const from = (mark.index ?? 0) + mark[0].length
    const to = i + 1 < marks.length ? (marks[i + 1].index ?? rawLine.length) : rawLine.length
    const text = rawLine
      .slice(from, to)
      .replace(/\[[^\]]*\]/g, '')
      .trim()
    if (!text) continue
    words.push({ time: seconds(mark[1], mark[2]), text })
  }

  return words.length ? words : null
}

/* LRC lines look like `[00:12.34] words`, karaoke adds a tag before each word. */
function parseSynced(raw: string): LyricLine[] {
  const lines: LyricLine[] = []

  for (const rawLine of raw.split('\n')) {
    const stamps = [...rawLine.matchAll(LINE_STAMP)]
    if (!stamps.length) continue

    const words = parseWords(rawLine)
    /* Spelling the line from its words keeps characters and timings aligned. */
    const text = words
      ? words.map((word) => word.text).join(' ')
      : rawLine
          .replace(/\[[^\]]*\]/g, '')
          .replace(/<[^>]*>/g, '')
          .trim()
    if (!text) continue

    for (const stamp of stamps) {
      lines.push({ time: seconds(stamp[1], stamp[2]), text, words })
    }
  }

  return lines.sort((a, b) => a.time - b.time)
}

function hasWords(lyrics: Lyrics | null): boolean {
  return Boolean(lyrics?.synced.some((line) => line.words?.length))
}

function fromLrclib(entry: LrclibEntry | null | undefined): Lyrics | null {
  if (!entry) return null

  const synced = typeof entry.syncedLyrics === 'string' ? parseSynced(entry.syncedLyrics) : []
  const plain =
    typeof entry.plainLyrics === 'string' && entry.plainLyrics.trim()
      ? entry.plainLyrics.trim()
      : null

  if (!synced.length && !plain) return null
  return { plain, synced }
}

function fromSynclrc(entry: SynclrcEntry | null | undefined): Lyrics | null {
  if (!entry) return null

  const plain =
    typeof entry.plain === 'string' && entry.plain.trim() ? entry.plain.trim() : null

  /* Karaoke first: it is the same lines with a tag on every word. */
  for (const raw of [entry.karaoke, entry.synced]) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    const synced = parseSynced(raw)
    if (synced.length) return { plain, synced }
  }

  return plain ? { plain, synced: [] } : null
}

function ignored(error: unknown): boolean {
  return (error as Error)?.name === 'AbortError'
}

async function fetchSynclrc(track: MusicTrack, signal?: AbortSignal): Promise<Lyrics | null> {
  const artist = cleanArtist(track)
  const title = cleanTitle(track.title)
  if (!artist || !title) return null

  const params = new URLSearchParams({ track: title, artist })
  if (track.album) params.set('album', cleanTitle(track.album))
  if (track.duration) params.set('duration', String(Math.round(track.duration)))

  try {
    const res = await fetch(`${SYNCLRC}/lyrics?${params.toString()}`, { signal })
    if (!res.ok) return null
    return fromSynclrc((await res.json()) as SynclrcEntry)
  } catch (error) {
    if (ignored(error)) return null
    return null
  }
}

async function fetchLrclib(track: MusicTrack, signal?: AbortSignal): Promise<Lyrics | null> {
  const artist = cleanArtist(track)
  const title = cleanTitle(track.title)
  if (!artist || !title) return null

  const params = new URLSearchParams({ artist_name: artist, track_name: title })
  if (track.album) params.set('album_name', cleanTitle(track.album))
  if (track.duration) params.set('duration', String(Math.round(track.duration)))

  try {
    const exact = await fetch(`${LRCLIB}/get?${params.toString()}`, { signal })
    if (exact.ok) {
      const lyrics = fromLrclib((await exact.json()) as LrclibEntry)
      if (lyrics) return lyrics
    }
  } catch (error) {
    if (ignored(error)) return null
  }

  /* Titles carry features and edits, so fall back to a looser search. */
  try {
    const search = await fetch(
      `${LRCLIB}/search?${new URLSearchParams({ artist_name: artist, track_name: title }).toString()}`,
      { signal },
    )
    if (!search.ok) return null

    const list = (await search.json()) as LrclibEntry[]
    if (!Array.isArray(list)) return null

    let fallback: Lyrics | null = null
    for (const entry of list) {
      const lyrics = fromLrclib(entry)
      if (!lyrics) continue
      if (lyrics.synced.length) return lyrics
      if (!fallback) fallback = lyrics
    }
    return fallback
  } catch (error) {
    if (ignored(error)) return null
    return null
  }
}

/*
 * Both sources are asked at once: SyncLRC usually has word timings, LRCLIB is
 * the safety net. Word-timed lines win, then any timed lines, then plain text.
 */
export async function fetchLyrics(track: MusicTrack, signal?: AbortSignal): Promise<Lyrics | null> {
  if (!cleanArtist(track) || !cleanTitle(track.title)) return null

  const [wordSynced, timed] = await Promise.all([
    fetchSynclrc(track, signal),
    fetchLrclib(track, signal),
  ])

  if (hasWords(wordSynced)) return wordSynced
  if (timed?.synced.length) return timed
  if (wordSynced?.synced.length) return wordSynced
  return wordSynced ?? timed
}
