import { getMusicServerBase, type MusicTrack } from './api'

/*
 * Lyrics come from SyncLRC (api.synclrc.dev), which returns word-by-word
 * karaoke LRC, line-synced LRC or plain text. If SyncLRC has no entry, the
 * MAPI server (LRCLIB) is asked instead. This module parses the LRC text.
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

type SyncLrcResponse = {
  karaoke?: string | null
  synced?: string | null
  plain?: string | null
  instrumental?: boolean
}

const SYNCLRC_BASE = 'https://api.synclrc.dev'

const LINE_STAMP = /\[(\d{1,2}):(\d{2}(?:\.\d{1,3})?)\]/g
const WORD_STAMP = /<(\d{1,2}):(\d{2}(?:\.\d{1,3})?)>/g

/* Same track asked from several views at once shares one request result. */
const cache = new Map<string, Promise<Lyrics | null>>()

function cleanArtist(track: MusicTrack): string {
  return (track.artist ?? '').split(',')[0].replace(/\s+feat\.?.*$/i, '').trim()
}

function cleanTitle(title: string): string {
  return title.replace(/\s*\((?:feat|ft)\.?[^)]*\)/i, '').trim()
}

function seconds(minutes: string, rest: string): number {
  return Number(minutes) * 60 + Number(rest)
}

/* `<mm:ss.xx>` tags inside a line mark the start of each word (or letter). */
function parseWords(rawLine: string): LyricWord[] | null {
  const marks = [...rawLine.matchAll(WORD_STAMP)]
  if (!marks.length) return null

  const words: LyricWord[] = []

  for (let i = 0; i < marks.length; i += 1) {
    const mark = marks[i]
    const from = (mark.index ?? 0) + mark[0].length
    const to = i + 1 < marks.length ? (marks[i + 1].index ?? rawLine.length) : rawLine.length
    /* Keep spaces as they are: karaoke tags can split one word into letters. */
    const text = rawLine
      .slice(from, to)
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\{(?:agent:[^}]*|bg)\}/g, '')
    if (!text.trim()) continue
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
      ? words.map((word) => word.text).join('')
      : rawLine
          .replace(/\[[^\]]*\]/g, '')
          .replace(/<[^>]*>/g, '')
          .replace(/\{(?:agent:[^}]*|bg)\}/g, '')
          .trim()
    if (!text.trim()) continue

    for (const stamp of stamps) {
      lines.push({ time: seconds(stamp[1], stamp[2]), text, words })
    }
  }

  return lines.sort((a, b) => a.time - b.time)
}

/*
 * Plain-only lyrics still get a karaoke timeline: lines are spread across the
 * track by length, so every lyric view keeps the same synced layout even when
 * no LRC timestamps exist for the song.
 */
function estimateSynced(plain: string, duration?: number): LyricLine[] {
  const texts = plain
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (!texts.length) return []

  const total = duration && duration > 4 ? duration : texts.length * 4
  const intro = Math.min(2, total * 0.05)
  const outro = Math.min(2, total * 0.05)
  const span = Math.max(1, total - intro - outro)
  const weights = texts.map((text) => Math.max(1, Array.from(text).length))
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0)

  const lines: LyricLine[] = []
  let cursor = intro
  texts.forEach((text, index) => {
    lines.push({ time: cursor, text, words: null })
    cursor += (span * weights[index]) / weightSum
  })
  return lines
}

function buildLyrics(lrc: string | null, plain: string | null, duration?: number): Lyrics | null {
  const parsed = lrc ? parseSynced(lrc) : []
  const cleanPlain = plain && plain.trim() ? plain.trim() : null
  if (!parsed.length && !cleanPlain) return null
  const synced = parsed.length ? parsed : estimateSynced(cleanPlain ?? '', duration)
  return { plain: cleanPlain, synced }
}

function timeoutSignal(ms: number): AbortSignal | undefined {
  try {
    return AbortSignal.timeout(ms)
  } catch {
    return undefined
  }
}

/* SyncLRC default response carries karaoke, synced and plain variants. */
async function fetchFromSyncLrc(params: URLSearchParams, duration: number | undefined): Promise<Lyrics | null> {
  try {
    const response = await fetch(`${SYNCLRC_BASE}/lyrics?${params.toString()}`, {
      signal: timeoutSignal(9000),
    })
    if (!response.ok) return null
    const body = (await response.json()) as SyncLrcResponse
    const lrc =
      (typeof body.karaoke === 'string' && body.karaoke) ||
      (typeof body.synced === 'string' && body.synced) ||
      null
    const plain = typeof body.plain === 'string' ? body.plain : null
    return buildLyrics(lrc, plain, duration)
  } catch {
    return null
  }
}

async function fetchFromMapi(params: URLSearchParams, duration: number | undefined): Promise<Lyrics | null> {
  try {
    const response = await fetch(`${getMusicServerBase()}/api/music/lyrics?${params.toString()}`, {
      signal: timeoutSignal(9000),
    })
    if (!response.ok) return null
    const body = (await response.json()) as LyricsResponse
    const lrc = typeof body.synced === 'string' ? body.synced : null
    const plain = typeof body.plain === 'string' ? body.plain : null
    return buildLyrics(lrc, plain, duration)
  } catch {
    return null
  }
}

/*
 * One shared request to SyncLRC first, then the MAPI server. Timed lines win
 * over plain text, and word timings win over line timings. A caller that
 * closes its view only stops waiting; the shared request still finishes.
 */
export function fetchLyrics(track: MusicTrack, signal?: AbortSignal): Promise<Lyrics | null> {
  const artist = cleanArtist(track)
  const title = cleanTitle(track.title)
  if (!artist || !title) return Promise.resolve(null)

  const params = new URLSearchParams({ track: title, artist })
  if (track.album) params.set('album', cleanTitle(track.album))
  if (track.duration) params.set('duration', String(Math.round(track.duration)))
  const key = params.toString()

  let request = cache.get(key)
  if (!request) {
    request = (async () => {
      const found = await fetchFromSyncLrc(params, track.duration)
      if (found) return found
      return fetchFromMapi(params, track.duration)
    })()
    cache.set(key, request)
    /* Failed requests can be tried again on the next open. */
    request.then((result) => {
      if (!result) cache.delete(key)
    }, () => {
      cache.delete(key)
    })
  }

  if (!signal) return request
  return new Promise<Lyrics | null>((resolve) => {
    const finish = (value: Lyrics | null) => {
      signal.removeEventListener('abort', onAbort)
      resolve(value)
    }
    const onAbort = () => finish(null)
    if (signal.aborted) {
      finish(null)
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    request.then(finish, () => finish(null))
  })
}
