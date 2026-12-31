import { useSyncExternalStore } from 'react'
import { isSignedIn, onAuthChange } from './cloud-store'
import { getPref, loadPrefs, setPref, subscribePrefs } from './prefs'

/* Shell look and device switches: blur, motion, eco mode, volume, screen
   brightness and night light. They map to the root data attributes and the
   overlay layers. */

export type UiPrefs = {
  blur: boolean
  motion: boolean
  eco: boolean
  volume: number
  brightness: number
  nightLight: boolean
  customCursor: boolean
  searchEngine: string
}

const STORAGE_KEY = 'plu_v4_ui'
const PREF = 'v4Ui'

const DEFAULTS: UiPrefs = {
  blur: true,
  motion: true,
  eco: false,
  volume: 65,
  brightness: 100,
  nightLight: false,
  customCursor: true,
  searchEngine: 'plutonium',
}

function pct(value: unknown, fallback: number) {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(100, Math.max(0, Math.round(number)))
}

function normalize(value: unknown): UiPrefs {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return {
    blur: source.blur !== false,
    motion: source.motion !== false,
    eco: source.eco === true,
    volume: pct(source.volume, DEFAULTS.volume),
    brightness: pct(source.brightness, DEFAULTS.brightness),
    nightLight: source.nightLight === true,
    customCursor: source.customCursor !== false,
    searchEngine: typeof source.searchEngine === 'string' && source.searchEngine ? source.searchEngine : DEFAULTS.searchEngine,
  }
}

function readLocal(): UiPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULTS }
    return normalize(JSON.parse(raw))
  } catch {
    return { ...DEFAULTS }
  }
}

let state: UiPrefs = typeof document === 'undefined' ? { ...DEFAULTS } : readLocal()
const listeners = new Set<() => void>()

function apply(next: UiPrefs) {
  const root = document.documentElement
  root.dataset.blur = next.blur && !next.eco ? 'on' : 'off'
  root.dataset.motion = next.motion ? 'on' : 'off'
  root.dataset.eco = next.eco ? 'on' : 'off'
  root.style.setProperty('--volume', String(next.volume / 100))
}

if (typeof document !== 'undefined') apply(state)

function emit() {
  listeners.forEach((listener) => listener())
}

export function getUiPrefs() {
  return state
}

export function subscribeUiPrefs(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setUiPref<K extends keyof UiPrefs>(key: K, value: UiPrefs[K]) {
  if (state[key] === value) return
  state = { ...state, [key]: value }
  apply(state)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
  }
  setPref(PREF, state)
  emit()
}

export function useUiPrefs() {
  return useSyncExternalStore(subscribeUiPrefs, getUiPrefs, getUiPrefs)
}

function saveLocal(next: UiPrefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
  }
}

/* Pull the shared copy of volume, brightness and night light from the cloud.
   If the account has no copy yet, push the local values up to start it. */
function adopt(value: unknown) {
  if (value === undefined) {
    if (isSignedIn()) setPref(PREF, state)
    return
  }
  const next = normalize(value)
  const same = (Object.keys(next) as (keyof UiPrefs)[]).every((key) => next[key] === state[key])
  if (same) return
  state = next
  apply(state)
  saveLocal(state)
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
