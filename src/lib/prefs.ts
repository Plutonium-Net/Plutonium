import { getDoc, onAuthChange, setDoc } from './cloud-store'

const DOC = 'preferences'
const WRITE_DELAY_MS = 600
const SYNC_INTERVAL_MS = 10_000

type Prefs = Record<string, unknown>

let cache: Prefs = {}
let hydrated = false
let loading: Promise<void> | null = null
let timer: number | null = null
let lastRemote: string | null = null
let syncTimer: number | null = null
let syncing = false

const syncListeners = new Set<() => void>()

/* Called when a background pull brings new account preferences. Modules that
   keep their own state adopt the new values from this. */
export function subscribePrefs(listener: () => void) {
  syncListeners.add(listener)
  return () => {
    syncListeners.delete(listener)
  }
}

function notify() {
  syncListeners.forEach((listener) => {
    try {
      listener()
    } catch {
    }
  })
}

export function loadPrefs(): Promise<void> {
  if (loading) return loading
  loading = getDoc(DOC)
    .then((doc) => {
      lastRemote = JSON.stringify(doc || {})
      cache = { ...(doc || {}), ...cache }
    })
    .catch(() => {
    })
    .finally(() => {
      hydrated = true
    })
  return loading
}

export function getPref<T>(key: string): T | undefined {
  return cache[key] as T | undefined
}

export function setPref(key: string, value: unknown) {
  cache = { ...cache, [key]: value }
  if (timer !== null) window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    timer = null
    void flush()
  }, WRITE_DELAY_MS)
}

/* Send a pending save when the page closes or moves to the background, so a
   quick change is not lost before the write delay ends. */
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (timer === null) return
    window.clearTimeout(timer)
    timer = null
    void flush()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden' || timer === null) return
    window.clearTimeout(timer)
    timer = null
    void flush()
  })
}

let lastUid: string | null = null
onAuthChange((user) => {
  const uid = user?.uid ?? null
  if (uid === lastUid) return
  lastUid = uid
  loading = null
  hydrated = false
  cache = {}
  lastRemote = null
  if (syncTimer !== null) {
    window.clearInterval(syncTimer)
    syncTimer = null
  }
  if (!uid) return
  void loadPrefs()
  if (typeof window !== 'undefined') {
    syncTimer = window.setInterval(() => {
      void syncFromRemote()
    }, SYNC_INTERVAL_MS)
  }
})

/* Pull the preferences document from the server. Other documents are left
   alone. A pending local save waits for the next pull. */
async function syncFromRemote() {
  const uid = lastUid
  if (!uid || syncing || timer !== null) return
  syncing = true
  try {
    if (!hydrated) await loadPrefs()
    if (lastUid !== uid) return
    const doc = await getDoc(DOC)
    if (lastUid !== uid) return
    const remote = doc || {}
    const serialized = JSON.stringify(remote)
    if (serialized === lastRemote) return
    lastRemote = serialized
    cache = { ...remote }
    hydrated = true
    notify()
  } catch {
  } finally {
    syncing = false
  }
}

async function flush() {
  if (!hydrated) await loadPrefs()
  try {
    await setDoc(DOC, cache)
    lastRemote = JSON.stringify(cache)
  } catch {
  }
}
