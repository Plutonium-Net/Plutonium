import { config } from './config.js'

/* Small in-memory TTL cache. `wrap` also shares one in-flight request between
   callers that ask for the same key at the same time. Rejected work is not
   stored, so a failed request can be retried. */
export class TtlCache {
  constructor({ max = 1000, ttl = 60000 } = {}) {
    this.max = max
    this.ttl = ttl
    this.items = new Map()
    this.pending = new Map()
  }

  get(key) {
    const hit = this.items.get(key)
    if (!hit) return undefined
    if (hit.expires <= Date.now()) {
      this.items.delete(key)
      return undefined
    }
    return hit.value
  }

  set(key, value, ttl = this.ttl) {
    if (this.items.size >= this.max) {
      const now = Date.now()
      for (const [itemKey, hit] of this.items) {
        if (hit.expires <= now) this.items.delete(itemKey)
      }
      if (this.items.size >= this.max) {
        const oldest = this.items.keys().next().value
        if (oldest !== undefined) this.items.delete(oldest)
      }
    }
    this.items.set(key, { value, expires: Date.now() + ttl })
  }

  wrap(key, ttl, factory) {
    const cached = this.get(key)
    if (cached !== undefined) return Promise.resolve(cached)
    const running = this.pending.get(key)
    if (running) return running
    const job = Promise.resolve()
      .then(factory)
      .then((value) => {
        if (value !== undefined) this.set(key, value, ttl)
        return value
      })
      .finally(() => {
        this.pending.delete(key)
      })
    this.pending.set(key, job)
    return job
  }

  clear() {
    this.items.clear()
    this.pending.clear()
  }

  get size() {
    return this.items.size
  }
}

export const cache = new TtlCache({ max: config.cacheMax, ttl: config.ttl.search })
