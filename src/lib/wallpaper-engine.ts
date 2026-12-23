/* Wallpaper Engine controller for Plutonium.

   - Cloud sync (per user, Firestore doc "wallpaper-engine"): the installed
     list and the wallpaper the user is using. Only small references are
     synced, never the image bytes.
   - IndexedDB: every installed wallpaper is stored here with its image.
     On load every cloud-installed wallpaper is checked and downloaded when
     the image is missing on this device.
   - Desktop wallpaper + UI theme: setting a wallpaper applies the image to
     the Plutonium desktop and sets the generated 5-colour theme as CSS
     variables on <html>.
   - Also exposes window.WallpaperEngineHost for the embedded clone UI. */

import { currentSession, getDoc, onAuthChange, setDoc } from './cloud-store'
import {
  dbDeleteBlob,
  dbDeleteItem,
  dbDeleteMeta,
  dbGetBlob,
  dbGetItems,
  dbGetMeta,
  dbPutBlob,
  dbPutItem,
  dbSetMeta,
  type WallpaperRef,
} from './wallpaper-db'
import { generateThemeFromBlob, THEME_TOKEN_KEYS, type GeneratedTheme } from './wallpaper-theme'

export type { WallpaperRef }

export type WallpaperEngineState = {
  installed: WallpaperRef[]
  current: WallpaperRef | null
  wallpaperUrl: string | null
  theme: GeneratedTheme | null
  ready: boolean
}

export type WallpaperHostState = {
  installed: WallpaperRef[]
  current: WallpaperRef | null
}

type HostResult = { ok: true } | { ok: false; error: string }

export type WallpaperEngineHost = {
  loadState: () => Promise<WallpaperHostState>
  subscribe: (listener: (state: WallpaperHostState) => void) => () => void
  install: (item: Partial<WallpaperRef>) => Promise<HostResult>
  uninstall: (id: string) => Promise<HostResult>
  use: (item: Partial<WallpaperRef>) => Promise<HostResult>
  /** Disable the Wallpaper Engine wallpaper and go back to the preset theme. */
  disable: () => Promise<HostResult>
}

declare global {
  interface Window {
    WallpaperEngineHost?: WallpaperEngineHost
  }
}

const CLOUD_DOC = 'wallpaper-engine'
const CURRENT_META_KEY = 'current'

let state: WallpaperEngineState = {
  installed: [],
  current: null,
  wallpaperUrl: null,
  theme: null,
  ready: false,
}
const listeners = new Set<() => void>()

export function getWallpaperEngineState() {
  return state
}

export function subscribeWallpaperEngine(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function update(patch: Partial<WallpaperEngineState>) {
  state = { ...state, ...patch }
  listeners.forEach((listener) => {
    try {
      listener()
    } catch {
    }
  })
}

/* ------------------------------------------------------------- references */

function str(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback
}

export function normalizeWallpaperRef(raw: unknown): WallpaperRef | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const id = str(item.id).trim()
  if (!id) return null
  let wallhavenId = str(item.wallhavenId).trim()
  if (!wallhavenId && id.startsWith('wh-')) wallhavenId = id.slice(3)
  const preview = str(item.preview)
  const full = str(item.full) || preview
  return {
    id,
    wallhavenId,
    title: str(item.title) || 'Wallhaven #' + wallhavenId || id,
    preview,
    full,
    resolution: str(item.resolution),
    quality: str(item.quality),
    size: str(item.size),
    type: str(item.type) || 'scene',
  }
}

function normalizeRefList(value: unknown): WallpaperRef[] {
  if (!Array.isArray(value)) return []
  const out: WallpaperRef[] = []
  const seen = new Set<string>()
  value.forEach((entry) => {
    const ref = normalizeWallpaperRef(entry)
    if (!ref || seen.has(ref.id)) return
    seen.add(ref.id)
    out.push(ref)
  })
  return out
}

/* ------------------------------------------------------------------ theme */

let appliedThemeId: string | null = null

function applyThemeVars(tokens: Record<string, string>, id: string) {
  const root = document.documentElement
  THEME_TOKEN_KEYS.forEach((key) => {
    const value = tokens[key]
    if (value) root.style.setProperty('--' + key, value)
  })
  root.dataset.wallpaperTheme = id
  appliedThemeId = id
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta && tokens.bg) meta.setAttribute('content', tokens.bg)
}

/** Remove the custom wallpaper theme variables (used when a preset scheme is picked). */
export function clearWallpaperThemeOverride() {
  if (!appliedThemeId) return
  const root = document.documentElement
  THEME_TOKEN_KEYS.forEach((key) => root.style.removeProperty('--' + key))
  delete root.dataset.wallpaperTheme
  appliedThemeId = null
}

let currentUrl: string | null = null

async function activateWallpaper(item: WallpaperRef, blob: Blob) {
  let theme: GeneratedTheme | null = null
  try {
    theme = await generateThemeFromBlob(blob, item.id)
  } catch {
    theme = null
  }
  const url = URL.createObjectURL(blob)
  if (currentUrl) URL.revokeObjectURL(currentUrl)
  currentUrl = url
  if (theme) applyThemeVars(theme.tokens, item.id)
  else clearWallpaperThemeOverride()
  update({ current: item, wallpaperUrl: url, theme })
}

function deactivateWallpaper() {
  if (currentUrl) {
    URL.revokeObjectURL(currentUrl)
    currentUrl = null
  }
  clearWallpaperThemeOverride()
  update({ current: null, wallpaperUrl: null, theme: null })
}

/** Clear the current wallpaper and its theme (for example when a preset scheme is chosen). */
export async function clearCurrentWallpaper() {
  deactivateWallpaper()
  await dbDeleteMeta(CURRENT_META_KEY)
  await pushCloud()
}

/* ------------------------------------------------------------ downloads */

const IMAGE_API_FALLBACK = 'https://plutoniumnet.work/api/image'

function imageUrl(url: string) {
  if (!/^https?:/i.test(url)) return url
  return '/api/image?url=' + encodeURIComponent(url)
}

async function fetchImageBlob(url: string): Promise<Blob> {
  let res = await fetch(imageUrl(url))
  let type = res.headers.get('content-type') || ''
  // Lite downloads run on another host where /api is not served. Use the main
  // site's proxy as a fallback.
  if ((!res.ok || !type.startsWith('image/')) && /^https?:/i.test(url)) {
    res = await fetch(IMAGE_API_FALLBACK + '?url=' + encodeURIComponent(url))
    type = res.headers.get('content-type') || ''
  }
  if (!res.ok) throw new Error('Image download failed: HTTP ' + res.status)
  // A static host can answer with an HTML page instead of the image. Never
  // store that in IndexedDB.
  if (!type.startsWith('image/')) throw new Error('Image download returned ' + (type || 'unknown type'))
  const blob = await res.blob()
  if (blob.type && !blob.type.startsWith('image/')) throw new Error('Image download returned ' + blob.type)
  return blob
}

/**
 * Make sure the wallpaper's image is stored in IndexedDB. Downloads the full
 * image (or the preview) only when this device does not have it yet.
 */
async function ensureDownloaded(item: WallpaperRef): Promise<Blob> {
  const existing = await dbGetBlob(item.id)
  if (existing && existing.type.startsWith('image/')) {
    await dbPutItem(item)
    return existing
  }
  if (existing) await dbDeleteBlob(item.id)
  const candidates = [item.full, item.preview].filter((url) => typeof url === 'string' && url)
  let lastError: unknown = null
  for (const url of candidates) {
    try {
      const blob = await fetchImageBlob(url)
      await dbPutItem(item)
      await dbPutBlob(item.id, blob)
      return blob
    } catch (error) {
      lastError = error
    }
  }
  throw lastError ?? new Error('No image URL for this wallpaper')
}

async function mapLimit<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
  let next = 0
  async function run() {
    for (;;) {
      const index = next
      next += 1
      if (index >= items.length) return
      await worker(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
}

/* ----------------------------------------------------------- cloud sync */

async function readCloud(): Promise<{ installed: WallpaperRef[]; current: WallpaperRef | null } | null> {
  if (!currentSession()) return null
  try {
    const doc = await getDoc(CLOUD_DOC)
    if (!doc) return null
    return {
      installed: normalizeRefList(doc.installed),
      current: normalizeWallpaperRef(doc.current),
    }
  } catch {
    return null
  }
}

let pushTimer: number | null = null

async function pushCloud() {
  if (!currentSession()) return
  try {
    await setDoc(CLOUD_DOC, {
      installed: state.installed.map((ref) => ({ ...ref })),
      current: state.current ? { ...state.current } : null,
      updatedAt: Date.now(),
    })
  } catch {
  }
}

function queuePush() {
  if (pushTimer !== null) window.clearTimeout(pushTimer)
  pushTimer = window.setTimeout(() => {
    pushTimer = null
    void pushCloud()
  }, 400)
}

async function loadLocalState() {
  const items = await dbGetItems()
  const currentRef = normalizeWallpaperRef(await dbGetMeta(CURRENT_META_KEY))
  const installed = normalizeRefList(items)
  update({ installed })
  if (currentRef) {
    // A saved image can be missing or not a real image (for example an HTML
    // error page saved before the image proxy worked). ensureDownloaded checks
    // the type and downloads it again when needed.
    try {
      const blob = await ensureDownloaded(currentRef)
      await activateWallpaper(currentRef, blob)
    } catch {
    }
  }
}

/**
 * Sync with the user's cloud doc: merge the installed lists, check every
 * installed wallpaper is in IndexedDB (download the missing ones), and apply
 * the cloud "current" wallpaper.
 */
async function syncWithCloud() {
  if (!currentSession()) return
  const cloud = await readCloud()
  if (!cloud) {
    // First sync for this user: upload what is installed on this device.
    await pushCloud()
    return
  }
  const byId = new Map<string, WallpaperRef>()
  cloud.installed.forEach((ref) => byId.set(ref.id, ref))
  state.installed.forEach((ref) => {
    if (!byId.has(ref.id)) byId.set(ref.id, ref)
  })
  const merged = [...byId.values()]
  update({ installed: merged })

  // Every installed wallpaper must exist in IndexedDB; download the missing ones.
  await mapLimit(merged, 4, async (ref) => {
    try {
      await ensureDownloaded(ref)
    } catch {
    }
  })

  if (cloud.current) {
    try {
      const blob = await ensureDownloaded(cloud.current)
      await activateWallpaper(cloud.current, blob)
      await dbSetMeta(CURRENT_META_KEY, cloud.current)
    } catch {
    }
  } else {
    deactivateWallpaper()
    await dbDeleteMeta(CURRENT_META_KEY)
  }
  await pushCloud()
}

/* ----------------------------------------------------------- host bridge */

function hostState(): WallpaperHostState {
  return { installed: state.installed.slice(), current: state.current }
}

function installHost() {
  const host: WallpaperEngineHost = {
    loadState: async () => {
      await readyPromise
      return hostState()
    },
    subscribe: (listener) =>
      subscribeWallpaperEngine(() => {
        try {
          listener(hostState())
        } catch {
        }
      }),
    install: async (raw) => {
      const item = normalizeWallpaperRef(raw)
      if (!item) return { ok: false, error: 'Bad wallpaper data.' }
      try {
        await ensureDownloaded(item)
      } catch {
        return { ok: false, error: 'Could not download this wallpaper.' }
      }
      if (!state.installed.some((ref) => ref.id === item.id)) {
        update({ installed: [item, ...state.installed] })
      } else {
        update({ installed: state.installed.map((ref) => (ref.id === item.id ? item : ref)) })
      }
      await pushCloud()
      return { ok: true }
    },
    uninstall: async (id) => {
      update({ installed: state.installed.filter((ref) => ref.id !== id) })
      await dbDeleteItem(id)
      await dbDeleteBlob(id)
      if (state.current?.id === id) {
        deactivateWallpaper()
        await dbDeleteMeta(CURRENT_META_KEY)
      }
      await pushCloud()
      return { ok: true }
    },
    use: async (raw) => {
      const item = normalizeWallpaperRef(raw)
      if (!item) return { ok: false, error: 'Bad wallpaper data.' }
      try {
        const blob = await ensureDownloaded(item)
        await activateWallpaper(item, blob)
        await dbSetMeta(CURRENT_META_KEY, item)
      } catch {
        return { ok: false, error: 'Could not load this wallpaper.' }
      }
      await pushCloud()
      return { ok: true }
    },
    disable: async () => {
      await clearCurrentWallpaper()
      return { ok: true }
    },
  }
  window.WallpaperEngineHost = host
}

/* ------------------------------------------------------------------ boot */

let initialized = false
let lastUid: string | null = null
let resolveReady: () => void = () => {}
const readyPromise = new Promise<void>((resolve) => {
  resolveReady = resolve
})

export function initWallpaperEngine() {
  if (initialized || typeof window === 'undefined') return
  initialized = true
  installHost()

  void (async () => {
    await loadLocalState()
    update({ ready: true })
    resolveReady()
  })()

  onAuthChange((user) => {
    const uid = user?.uid ?? null
    if (uid === lastUid) return
    lastUid = uid
    if (uid) void syncWithCloud()
  })

  // Keep the cloud doc fresh when the page closes with a pending save.
  window.addEventListener('pagehide', () => {
    if (pushTimer === null) return
    window.clearTimeout(pushTimer)
    pushTimer = null
    void pushCloud()
  })
}

export { queuePush as scheduleWallpaperCloudSync }
