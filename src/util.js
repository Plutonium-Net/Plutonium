export function trimString(value, max = 200) {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  return text.length > max ? text.slice(0, max) : text
}

export function clampInt(value, { min = 1, max = 50, fallback = 10 } = {}) {
  const number = Number.parseInt(String(value ?? ''), 10)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, number))
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

/* Runs one task at a time and leaves at least `minIntervalMs` between starts.
   Upstreams such as MangaDex, AniList and aniSearch rate limit by request rate,
   so every call to those hosts goes through one of these. */
export class Throttle {
  constructor(minIntervalMs = 0) {
    this.minIntervalMs = minIntervalMs
    this.chain = Promise.resolve()
    this.lastStarted = 0
  }

  run(task) {
    const next = this.chain.then(async () => {
      const wait = this.lastStarted + this.minIntervalMs - Date.now()
      if (wait > 0) await sleep(wait)
      this.lastStarted = Date.now()
      return task()
    })
    this.chain = next.catch(() => {})
    return next
  }
}
