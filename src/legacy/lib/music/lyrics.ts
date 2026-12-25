import { getMusicServerBase, type MusicTrack } from './api'

/*
 * Lyrics come from the MAPI server, which asks LRCLIB for line-synced and
 * plain text. The server answers with the LRC text and this module parses it.
 */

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

type LyricsResponse = {
  plain?: string | null
  synced?: string | null
  instrumental?: boolean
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

/*
 * One request to the MAPI server. Timed lines win over plain text.
 */
export async function fetchLyrics(track: MusicTrack, signal?: AbortSignal): Promise<Lyrics | null> {
  const artist = cleanArtist(track)
  const title = cleanTitle(track.title)
  if (!artist || !title) return null

  const params = new URLSearchParams({ track: title, artist })
  if (track.album) params.set('album', cleanTitle(track.album))
  if (track.duration) params.set('duration', String(Math.round(track.duration)))

  let body: LyricsResponse
  try {
    const response = await fetch(`${getMusicServerBase()}/api/music/lyrics?${params.toString()}`, { signal })
    if (!response.ok) return null
    body = (await response.json()) as LyricsResponse
  } catch {
    return null
  }

  const synced = typeof body.synced === 'string' ? parseSynced(body.synced) : []
  const plain =
    typeof body.plain === 'string' && body.plain.trim() ? body.plain.trim() : null

  if (!synced.length && !plain) return null
  return { plain, synced }
}
