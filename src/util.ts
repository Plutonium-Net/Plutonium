export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return 'upstream'
  }
}

/** Fetch with a hard timeout. Wraps network errors with the upstream host. */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000,
  outerSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  if (outerSignal) {
    if (outerSignal.aborted) controller.abort()
    else outerSignal.addEventListener('abort', onAbort, { once: true })
  }
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (err) {
    throw new Error(`request to ${hostOf(url)} failed: ${errMessage(err)}`)
  } finally {
    clearTimeout(timer)
    outerSignal?.removeEventListener('abort', onAbort)
  }
}

export async function fetchJson<T>(
  url: string,
  opts: { timeoutMs?: number; headers?: Record<string, string>; signal?: AbortSignal } = {},
): Promise<T> {
  const res = await fetchWithTimeout(url, { headers: opts.headers }, opts.timeoutMs ?? 8000, opts.signal)
  if (!res.ok) {
    res.body?.cancel().catch(() => {})
    throw new Error(`GET ${hostOf(url)} answered ${res.status}`)
  }
  try {
    return (await res.json()) as T
  } catch {
    throw new Error(`GET ${hostOf(url)} returned invalid JSON`)
  }
}

export function normaliseText(value: string): string {
  return value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokens(value: string): Set<string> {
  return new Set(normaliseText(value).split(' ').filter(Boolean))
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let shared = 0
  for (const token of a) if (b.has(token)) shared += 1
  return shared / (a.size + b.size - shared)
}

export function firstArtist(artist: string): string {
  return (
    artist
      .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b/i)[0]
      ?.trim() || artist
  )
}

export function titleSimilarity(candidate: string, wanted: string): number {
  const c = normaliseText(candidate)
  const w = normaliseText(wanted)
  if (!c || !w) return 0
  if (c === w) return 1
  if (c.includes(w) || w.includes(c)) {
    const shorter = Math.min(c.length, w.length)
    const longer = Math.max(c.length, w.length)
    return 0.7 + 0.25 * (shorter / longer)
  }
  return jaccard(tokens(candidate), tokens(wanted)) * 0.85
}

export function artistSimilarity(candidate: string, wanted: string): number {
  const c = normaliseText(firstArtist(candidate))
  const w = normaliseText(firstArtist(wanted))
  if (!c || !w) return 0
  if (c === w || c.includes(w) || w.includes(c)) return 1
  return jaccard(tokens(c), tokens(w))
}

const BAD_VARIANT = /\b(cover|live|remix|karaoke|instrumental|8d|sped up|nightcore|slowed|reverb|acoustic|demo)\b/i

export type MatchTarget = { title: string; artist?: string; duration?: number }
export type MatchCandidate = { title: string; artist?: string; duration?: number }

export function scoreMatch(candidate: MatchCandidate, wanted: MatchTarget): number {
  let score = titleSimilarity(candidate.title, wanted.title) * 0.62
  if (wanted.artist) score += artistSimilarity(candidate.artist ?? '', wanted.artist) * 0.28
  else score += 0.28
  if (wanted.duration && candidate.duration) {
    const diff = Math.abs(candidate.duration - wanted.duration)
    const closeness = diff <= 3 ? 1 : diff <= 8 ? 0.6 : diff <= 20 ? 0.25 : 0
    score += closeness * 0.1
  } else {
    score += 0.05
  }
  if (BAD_VARIANT.test(candidate.title) && !BAD_VARIANT.test(wanted.title)) score *= 0.55
  return score
}

/** Best candidates first, dropping anything under the threshold. */
export function pickBest<T extends MatchCandidate>(candidates: T[], wanted: MatchTarget, minScore = 0.45): T[] {
  return candidates
    .map((candidate) => ({ candidate, score: scoreMatch(candidate, wanted) }))
    .filter((entry) => entry.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.candidate)
}

/** ISO 8601 duration such as PT3M42S, or a plain number of seconds. */
export function parseIsoDuration(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.round(value) : undefined
  if (typeof value !== 'string') return undefined
  const match = /^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/i.exec(value.trim())
  if (!match) {
    const seconds = Number(value)
    return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : undefined
  }
  const total =
    Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0)
  return Number.isFinite(total) && total > 0 ? Math.round(total) : undefined
}

export function positiveNumber(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) && number > 0 ? number : undefined
}

export function trimString(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}
