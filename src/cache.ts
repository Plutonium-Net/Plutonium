/** Small in-memory TTL cache with a maximum entry count. */
export class TtlCache<T> {
  private entries = new Map<string, { value: T; expires: number }>()

  constructor(private readonly maxEntries = 1000) {}

  get(key: string, now = Date.now()): T | undefined {
    const entry = this.entries.get(key)
    if (!entry) return undefined
    if (entry.expires <= now) {
      this.entries.delete(key)
      return undefined
    }
    // Refresh insertion order so the map acts like an LRU.
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry.value
  }

  set(key: string, value: T, ttlMs: number, now = Date.now()): void {
    if (this.entries.has(key)) this.entries.delete(key)
    this.entries.set(key, { value, expires: now + ttlMs })
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.entries.delete(oldest)
    }
  }

  has(key: string, now = Date.now()): boolean {
    return this.get(key, now) !== undefined
  }

  delete(key: string): void {
    this.entries.delete(key)
  }

  clear(): void {
    this.entries.clear()
  }

  get size(): number {
    return this.entries.size
  }
}

/** Shares one in-flight promise per key and drops it when the work settles. */
export function singleFlight<T>(jobs: Map<string, Promise<T>>, key: string, run: () => Promise<T>): Promise<T> {
  const existing = jobs.get(key)
  if (existing) return existing
  const job = run().finally(() => jobs.delete(key))
  jobs.set(key, job)
  return job
}
