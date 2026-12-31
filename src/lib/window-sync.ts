import { useSyncExternalStore } from 'react'
import { onAuthChange } from './cloud-store'
import { getPref, loadPrefs, setPref, subscribePrefs } from './prefs'
import type { Slot, ThreeLayout } from '@/app/win-geom'

/* Cloud copy of the open windows: which tabs are open, which one is active,
   the three-window layout side, and where each window sits. Rects are stored
   in tab order, because tab ids are made fresh on every load. */

export type SyncedTab = { url: string; title: string }
export type SyncedDesk = {
  tabs: SyncedTab[]
  activeIndex: number
  threeLayout: ThreeLayout
  rects: (Slot | null)[]
}

const PREF = 'v4Windows'

type DeskSync = { cloud: SyncedDesk | null; version: number; ready: boolean }

let cloud: SyncedDesk | null = null
let version = 0
let ready = false
const listeners = new Set<() => void>()

let cached: DeskSync = { cloud: null, version: 0, ready: false }

function publish() {
  cached = { cloud, version, ready }
  listeners.forEach((listener) => listener())
}

function rect(value: unknown): Slot | null {
  if (!value || typeof value !== 'object') return null
  const source = value as Record<string, unknown>
  const x = Number(source.x)
  const y = Number(source.y)
  const w = Number(source.w)
  const h = Number(source.h)
  if (![x, y, w, h].every(Number.isFinite)) return null
  if (w <= 0 || h <= 0) return null
  return { x, y, w, h }
}

function normalize(value: unknown): SyncedDesk | null {
  if (!value || typeof value !== 'object') return null
  const source = value as Record<string, unknown>
  if (!Array.isArray(source.tabs)) return null
  const tabs: SyncedTab[] = []
  for (const item of source.tabs) {
    if (!item || typeof item !== 'object') continue
    const tab = item as Record<string, unknown>
    if (typeof tab.url !== 'string' || !tab.url) continue
    tabs.push({ url: tab.url, title: typeof tab.title === 'string' ? tab.title : '' })
  }
  const rawRects = Array.isArray(source.rects) ? source.rects : []
  const rects = tabs.map((_, index) => rect(rawRects[index]))
  const active = Number(source.activeIndex)
  return {
    tabs,
    activeIndex: Number.isFinite(active) ? Math.max(0, Math.round(active)) : 0,
    threeLayout: source.threeLayout === 'right' ? 'right' : 'left',
    rects,
  }
}

function adopt(value: unknown) {
  const next = normalize(value)
  if (next) {
    cloud = next
    version += 1
  }
  ready = true
  publish()
}

export function getDeskSync() {
  return cached
}

export function subscribeDeskSync(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useDeskSync() {
  return useSyncExternalStore(subscribeDeskSync, getDeskSync, getDeskSync)
}

/** Save the current windows and positions to the cloud prefs. */
export function saveDesk(desk: SyncedDesk) {
  cloud = desk
  try {
    setPref(PREF, desk)
  } catch {
  }
}

function loadCloud() {
  void loadPrefs().then(() => adopt(getPref<unknown>(PREF)))
}

loadCloud()
onAuthChange((user) => {
  if (!user) return
  loadCloud()
})
subscribePrefs(() => adopt(getPref<unknown>(PREF)))
