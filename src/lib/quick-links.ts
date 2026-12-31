import { useSyncExternalStore } from 'react'
import { isSignedIn, onAuthChange } from './cloud-store'
import { getPref, loadPrefs, setPref, subscribePrefs } from './prefs'

/* Quick links on the search start page. Users can remove the default links,
   add their own, and the list syncs with the account through preferences. */

export type QuickLink = {
  id: string
  name: string
  url: string
  /* Brand font icon for the default links, used when no favicon loads. */
  icon?: string
  color?: string
}

const STORAGE_KEY = 'plu_quick_links'
const PREF = 'quickLinks'
const MAX_LINKS = 30
const MAX_NAME = 40

const DEFAULTS: QuickLink[] = [
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/', icon: 'fa-brands fa-youtube', color: '#ff0033' },
  { id: 'twitch', name: 'Twitch', url: 'https://www.twitch.tv/', icon: 'fa-brands fa-twitch', color: '#9146ff' },
  { id: 'netflix', name: 'Netflix', url: 'https://www.netflix.com/', icon: 'fa-solid fa-clapperboard', color: '#e50914' },
  { id: 'disneyplus', name: 'Disney+', url: 'https://www.disneyplus.com/', icon: 'fa-solid fa-wand-magic-sparkles', color: '#3b7bff' },
  { id: 'spotify', name: 'Spotify', url: 'https://open.spotify.com/', icon: 'fa-brands fa-spotify', color: '#1db954' },
  { id: 'applemusic', name: 'Apple Music', url: 'https://music.apple.com/', icon: 'fa-brands fa-apple', color: '#fa243c' },
  { id: 'soundcloud', name: 'SoundCloud', url: 'https://soundcloud.com/', icon: 'fa-brands fa-soundcloud', color: '#ff5500' },
  { id: 'discord', name: 'Discord', url: 'https://discord.com/app', icon: 'fa-brands fa-discord', color: '#5865f2' },
]

function clone(links: QuickLink[]) {
  return links.map((link) => ({ ...link }))
}

function cleanUrl(raw: string) {
  let input = raw.trim()
  if (!input) return ''
  if (!/^https?:\/\//i.test(input)) {
    if (!/^[a-z0-9.-]+(?::\d+)?(?:[/?#].*)?$/i.test(input)) return ''
    input = 'https://' + input
  }
  try {
    const parsed = new URL(input)
    if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname.includes('.')) return ''
    return parsed.toString()
  } catch {
    return ''
  }
}

function normalize(value: unknown): QuickLink[] {
  const source = Array.isArray(value) ? value : null
  if (!source) return clone(DEFAULTS)
  const seen = new Set<string>()
  const out: QuickLink[] = []
  for (const item of source) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    const url = cleanUrl(typeof raw.url === 'string' ? raw.url : '')
    if (!url || seen.has(url)) continue
    seen.add(url)
    const id = typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 60) : makeId()
    const name =
      typeof raw.name === 'string' && raw.name.trim()
        ? raw.name.trim().slice(0, MAX_NAME)
        : new URL(url).hostname.replace(/^www\./, '')
    out.push({
      id,
      name,
      url,
      icon: typeof raw.icon === 'string' && raw.icon ? raw.icon.slice(0, 80) : undefined,
      color: typeof raw.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(raw.color) ? raw.color : undefined,
    })
    if (out.length >= MAX_LINKS) break
  }
  return out
}

function makeId() {
  return 'ql-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

function readLocal(): QuickLink[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return clone(DEFAULTS)
    return normalize(JSON.parse(raw))
  } catch {
    return clone(DEFAULTS)
  }
}

let state: QuickLink[] = typeof document === 'undefined' ? clone(DEFAULTS) : readLocal()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function commit(next: QuickLink[]) {
  state = next
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
  }
  setPref(PREF, state)
  emit()
}

export function getQuickLinks() {
  return state
}

export function subscribeQuickLinks(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useQuickLinks() {
  return useSyncExternalStore(subscribeQuickLinks, getQuickLinks, getQuickLinks)
}

/* Adds one link. The name defaults to the host name. Returns false when the
   address is not a web URL or the list is full. */
export function addQuickLink(input: { url: string; name?: string }) {
  const url = cleanUrl(input.url)
  if (!url || state.length >= MAX_LINKS) return false
  if (state.some((link) => link.url === url)) return false
  const host = new URL(url).hostname.replace(/^www\./, '')
  const name = (input.name || '').trim().slice(0, MAX_NAME) || host
  commit([...state, { id: makeId(), name, url }])
  return true
}

export function removeQuickLink(id: string) {
  if (!state.some((link) => link.id === id)) return
  commit(state.filter((link) => link.id !== id))
}

/* Adopt the account copy when it differs; a missing copy starts from the
   browser values so the cloud has something to keep. */
function adopt(value: unknown) {
  if (value === undefined) {
    if (isSignedIn()) setPref(PREF, state)
    return
  }
  const next = normalize(value)
  if (JSON.stringify(next) === JSON.stringify(state)) return
  state = next
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
  }
  emit()
}

function pull() {
  return loadPrefs().then(() => adopt(getPref<unknown>(PREF)))
}

void pull()
onAuthChange((user) => {
  if (!user) return
  void pull()
})
subscribePrefs(() => adopt(getPref<unknown>(PREF)))
