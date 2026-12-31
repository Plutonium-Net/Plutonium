import { useSyncExternalStore } from 'react'
import { isSignedIn, onAuthChange } from './cloud-store'
import { getPref, loadPrefs, setPref, subscribePrefs } from './prefs'

/* Home screen widgets: the catalogue of 16, which ones are on the desktop,
   their sizes, and the small saved settings of the notes and timer widgets.
   Stored locally and synced through the cloud preferences copy. */

export type WidgetId =
  | 'clock'
  | 'calendar'
  | 'weather'
  | 'now-playing'
  | 'system'
  | 'profile'
  | 'quick-apps'
  | 'search'
  | 'launcher'
  | 'presence'
  | 'recent'
  | 'notes'
  | 'timer'
  | 'drive'
  | 'playables'
  | 'cloak'

export type WidgetSize = 'sm' | 'md' | 'lg'

export type WidgetMeta = {
  id: WidgetId
  name: string
  description: string
  icon: string
  defaultSize: WidgetSize
}

export const WIDGETS: WidgetMeta[] = [
  { id: 'clock', name: 'Clock', description: 'Time, date and greeting at a glance.', icon: 'schedule', defaultSize: 'sm' },
  { id: 'calendar', name: 'Calendar', description: 'Month grid with today marked.', icon: 'calendar_month', defaultSize: 'md' },
  { id: 'weather', name: 'Weather', description: 'Current temperature, condition and wind.', icon: 'partly_cloudy_day', defaultSize: 'sm' },
  { id: 'now-playing', name: 'Now playing', description: 'Music or radio art, title and controls.', icon: 'music_note', defaultSize: 'md' },
  { id: 'system', name: 'System monitor', description: 'CPU threads, memory and battery.', icon: 'monitor_heart', defaultSize: 'md' },
  { id: 'profile', name: 'Profile', description: 'Your avatar, name and sync state.', icon: 'account_circle', defaultSize: 'sm' },
  { id: 'quick-apps', name: 'Quick apps', description: 'Shortcuts to popular web apps.', icon: 'grid_view', defaultSize: 'md' },
  { id: 'search', name: 'Search', description: 'Search the web or type an address.', icon: 'search', defaultSize: 'sm' },
  { id: 'launcher', name: 'Launcher', description: 'Open the full launcher and recent pages.', icon: 'apps', defaultSize: 'sm' },
  { id: 'presence', name: 'Online', description: 'Friends online now and pending requests.', icon: 'sensors', defaultSize: 'md' },
  { id: 'recent', name: 'Recent', description: 'Your latest visited pages and searches.', icon: 'history', defaultSize: 'md' },
  { id: 'notes', name: 'Notes', description: 'A quick note saved to your account.', icon: 'sticky_note_2', defaultSize: 'md' },
  { id: 'timer', name: 'Timer', description: 'Countdown with a short alert.', icon: 'timer', defaultSize: 'sm' },
  { id: 'drive', name: 'Drive', description: 'Recent Drive files and storage used.', icon: 'folder', defaultSize: 'md' },
  { id: 'playables', name: 'Playables', description: 'Jump into a game and invite a friend.', icon: 'casino', defaultSize: 'md' },
  { id: 'cloak', name: 'Cloak', description: 'Shows the current disguise and toggle.', icon: 'visibility_off', defaultSize: 'sm' },
]

export const WIDGET_BY_ID = new Map(WIDGETS.map((widget) => [widget.id, widget]))

/* Grid spans in square cells: 1x1 is a square, 1x2 is landscape 2 wide by
   1 tall, and 2x3 is landscape 3 wide by 2 tall. */
export const SIZE_SPAN: Record<WidgetSize, { w: number; h: number }> = {
  sm: { w: 1, h: 1 },
  md: { w: 2, h: 1 },
  lg: { w: 3, h: 2 },
}

export const SIZE_LABEL: Record<WidgetSize, string> = {
  sm: '1×1',
  md: '1×2',
  lg: '2×3',
}

const SIZE_ORDER: WidgetSize[] = ['sm', 'md', 'lg']

export type WidgetPlacement = { id: WidgetId; size: WidgetSize; x: number; y: number }

export type GridRect = { x: number; y: number; w: number; h: number }

export type WidgetsState = {
  placements: WidgetPlacement[]
  notes: string
  timerEndsAt: number | null
}

const STORAGE_KEY = 'plu_v4_widgets'
const PREF = 'v4Widgets'
const DEFAULT_COLS = 6

const DEFAULTS: WidgetsState = {
  placements: [
    { id: 'clock', size: 'sm', x: 0, y: 0 },
    { id: 'weather', size: 'sm', x: 1, y: 0 },
    { id: 'now-playing', size: 'md', x: 2, y: 0 },
    { id: 'quick-apps', size: 'md', x: 4, y: 0 },
  ],
  notes: '',
  timerEndsAt: null,
}

/* --------------------------------------------------------------- layout */

export function footprint(size: WidgetSize, cols: number): { w: number; h: number } {
  const span = SIZE_SPAN[size]
  return { w: Math.min(span.w, cols), h: span.h }
}

export function rectsOverlap(a: GridRect, b: GridRect) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/** Find the free cell closest to (preferX, preferY) for a w x h widget. */
export function findFreeSpot(
  others: GridRect[],
  w: number,
  h: number,
  cols: number,
  preferX: number,
  preferY: number,
  maxRows?: number,
): { x: number; y: number } | null {
  const maxX = Math.max(0, cols - w)
  const px = Math.min(Math.max(0, Math.round(preferX)), maxX)
  const py = Math.max(0, Math.round(preferY))
  const bottom = others.reduce((max, rect) => Math.max(max, rect.y + rect.h), 0)
  const heightLimit = maxRows ? Math.max(0, maxRows - h) : bottom + h + 4
  const maxY = maxRows ? heightLimit : bottom + h + 4
  let best: { x: number; y: number; dist: number } | null = null
  for (let y = 0; y <= maxY; y += 1) {
    for (let x = 0; x <= maxX; x += 1) {
      const rect = { x, y, w, h }
      if (others.some((other) => rectsOverlap(other, rect))) continue
      const dist = Math.abs(x - px) + Math.abs(y - py)
      if (!best || dist < best.dist) best = { x, y, dist }
      if (dist === 0) return { x, y }
    }
  }
  return best ? { x: best.x, y: best.y } : null
}

/** Keep saved positions when free, or move overlapping widgets to the nearest
   open cell. Used for rendering and for new or resized widgets. */
export function resolveLayout(
  placements: WidgetPlacement[],
  cols: number,
  maxRows?: number,
): Map<WidgetId, GridRect> {
  const placed: GridRect[] = []
  const out = new Map<WidgetId, GridRect>()
  for (const placement of placements) {
    const { w, h } = footprint(placement.size, cols)
    const x = Math.min(Math.max(0, placement.x), Math.max(0, cols - w))
    const maxY = maxRows ? Math.max(0, maxRows - h) : Number.POSITIVE_INFINITY
    const y = Math.min(Math.max(0, placement.y), maxY)
    const wanted: GridRect = { x, y, w, h }
    let spot: GridRect = wanted
    if (placed.some((other) => rectsOverlap(other, wanted))) {
      const free = findFreeSpot(placed, w, h, cols, x, y, maxRows)
      if (free) spot = { x: free.x, y: free.y, w, h }
    }
    spot = { ...spot, x: Math.min(Math.max(0, spot.x), Math.max(0, cols - w)) }
    placed.push(spot)
    out.set(placement.id, spot)
  }
  return out
}

function isWidgetId(value: unknown): value is WidgetId {
  return typeof value === 'string' && WIDGET_BY_ID.has(value as WidgetId)
}

function isSize(value: unknown): value is WidgetSize {
  return value === 'sm' || value === 'md' || value === 'lg'
}

function normalize(value: unknown): WidgetsState {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  if (!source) return { ...DEFAULTS, placements: DEFAULTS.placements.map((item) => ({ ...item })) }
  const seen = new Set<WidgetId>()
  const pending: { base: WidgetPlacement; x: number | null; y: number | null }[] = []
  if (Array.isArray(source.placements)) {
    for (const raw of source.placements) {
      if (!raw || typeof raw !== 'object') continue
      const item = raw as Record<string, unknown>
      if (!isWidgetId(item.id) || seen.has(item.id)) continue
      seen.add(item.id)
      const meta = WIDGET_BY_ID.get(item.id)!
      const hasX = typeof item.x === 'number' && Number.isFinite(item.x)
      const hasY = typeof item.y === 'number' && Number.isFinite(item.y)
      pending.push({
        base: { id: item.id, size: isSize(item.size) ? item.size : meta.defaultSize, x: 0, y: 0 },
        x: hasX ? Math.max(0, Math.round(item.x as number)) : null,
        y: hasY ? Math.max(0, Math.round(item.y as number)) : null,
      })
    }
  }
  // Keep saved grid positions exactly as sent by the board (the live column
  // count changes with screen width). Only placements with no coordinates,
  // such as older saves, are arranged on the default 6-column grid.
  const positioned: WidgetPlacement[] = []
  const placed: GridRect[] = []
  for (const entry of pending) {
    let x = entry.x
    let y = entry.y
    if (x === null || y === null) {
      const { w, h } = footprint(entry.base.size, DEFAULT_COLS)
      const spot = findFreeSpot(placed, w, h, DEFAULT_COLS, 0, 0) ?? { x: 0, y: 0 }
      x = spot.x
      y = spot.y
    }
    positioned.push({ ...entry.base, x, y })
    const { w, h } = footprint(entry.base.size, DEFAULT_COLS)
    placed.push({ x, y, w, h })
  }
  const timer = typeof source.timerEndsAt === 'number' && Number.isFinite(source.timerEndsAt) ? source.timerEndsAt : null
  return {
    placements: positioned,
    notes: typeof source.notes === 'string' ? source.notes.slice(0, 4000) : '',
    timerEndsAt: timer,
  }
}

function clone(state: WidgetsState): WidgetsState {
  return { ...state, placements: state.placements.map((item) => ({ ...item })) }
}

function readLocal(): WidgetsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return clone(DEFAULTS)
    return normalize(JSON.parse(raw))
  } catch {
    return clone(DEFAULTS)
  }
}

let state: WidgetsState = typeof document === 'undefined' ? clone(DEFAULTS) : readLocal()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function commit(next: WidgetsState) {
  state = next
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
  }
  setPref(PREF, state)
  emit()
}

export function getWidgets() {
  return state
}

export function subscribeWidgets(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useWidgets() {
  return useSyncExternalStore(subscribeWidgets, getWidgets, getWidgets)
}

export function addWidget(id: WidgetId, cols = DEFAULT_COLS) {
  if (state.placements.some((item) => item.id === id)) return
  const meta = WIDGET_BY_ID.get(id)
  if (!meta) return
  const { w, h } = footprint(meta.defaultSize, cols)
  const others = state.placements.map((item) => {
    const { w: ow, h: oh } = footprint(item.size, cols)
    return { x: Math.min(item.x, Math.max(0, cols - ow)), y: item.y, w: ow, h: oh }
  })
  const spot = findFreeSpot(others, w, h, cols, 0, 0) ?? { x: 0, y: 0 }
  commit({ ...state, placements: [...state.placements, { id, size: meta.defaultSize, ...spot }] })
}

export function removeWidget(id: WidgetId) {
  if (!state.placements.some((item) => item.id === id)) return
  commit({ ...state, placements: state.placements.filter((item) => item.id !== id) })
}

export function toggleWidget(id: WidgetId, on: boolean, cols = DEFAULT_COLS) {
  if (on) addWidget(id, cols)
  else removeWidget(id)
}

export function setWidgetSize(id: WidgetId, size: WidgetSize, cols = DEFAULT_COLS) {
  if (!isWidgetId(id) || !isSize(size)) return
  const current = state.placements.find((item) => item.id === id)
  if (!current || current.size === size) return
  const others = state.placements.filter((item) => item.id !== id).map((item) => {
    const { w, h } = footprint(item.size, cols)
    return { x: Math.min(item.x, Math.max(0, cols - w)), y: item.y, w, h }
  })
  const { w, h } = footprint(size, cols)
  const preferred = Math.min(current.x, Math.max(0, cols - w))
  const wanted = { x: preferred, y: current.y, w, h }
  const spot = others.some((other) => rectsOverlap(other, wanted))
    ? (findFreeSpot(others, w, h, cols, preferred, current.y) ?? { x: preferred, y: current.y })
    : { x: preferred, y: current.y }
  const placements = state.placements.map((item) =>
    item.id === id ? { ...item, size, x: spot.x, y: spot.y } : item,
  )
  commit({ ...state, placements })
}

export function cycleWidgetSize(id: WidgetId, cols = DEFAULT_COLS) {
  const current = state.placements.find((item) => item.id === id)
  if (!current) return
  const next = SIZE_ORDER[(SIZE_ORDER.indexOf(current.size) + 1) % SIZE_ORDER.length]
  setWidgetSize(id, next, cols)
}

export function moveWidget(id: WidgetId, x: number, y: number) {
  const index = state.placements.findIndex((item) => item.id === id)
  if (index === -1) return
  const nextX = Math.max(0, Math.round(x))
  const nextY = Math.max(0, Math.round(y))
  const current = state.placements[index]
  if (current.x === nextX && current.y === nextY) return
  const placements = state.placements.map((item, at) => (at === index ? { ...item, x: nextX, y: nextY } : item))
  commit({ ...state, placements })
}

export function clearWidgets() {
  if (!state.placements.length) return
  commit({ ...state, placements: [] })
}

export function setNotes(notes: string) {
  if (state.notes === notes) return
  commit({ ...state, notes: notes.slice(0, 4000) })
}

export function setTimerEndsAt(timerEndsAt: number | null) {
  if (state.timerEndsAt === timerEndsAt) return
  commit({ ...state, timerEndsAt })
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
