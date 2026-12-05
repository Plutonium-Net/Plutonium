import { onAuthChange } from './cloud-store'
import { getPref, loadPrefs, setPref } from './prefs'

/** The two reserved home-dock sections, one pill either side of the main groups. */
export type DockSectionId = 'weather' | 'system'

export type DockState = Record<DockSectionId, boolean>

const STORE_KEY = 'plu_dock'

const PREF_KEYS: Record<DockSectionId, string> = {
  weather: 'dockWeather',
  system: 'dockSystem',
}

const SECTION_IDS: DockSectionId[] = ['weather', 'system']

function blank(): DockState {
  return { weather: true, system: true }
}

// Session cache, the same way the accent and seasonal switches keep their value
// across reloads while the account copy is fetched.
function readCached(): DockState {
  try {
    const raw = sessionStorage.getItem(STORE_KEY)
    if (!raw) return blank()
    const parsed = JSON.parse(raw) as Partial<DockState>
    return { weather: parsed.weather !== false, system: parsed.system !== false }
  } catch {
    return blank()
  }
}

let state = readCached()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function cache() {
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify(state))
  } catch {
  }
}

export function getDock() {
  return state
}

export function subscribeDock(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function isDockVisible(id: DockSectionId) {
  return state[id]
}

export function setDockVisible(id: DockSectionId, visible: boolean) {
  if (state[id] === visible) return
  state = { ...state, [id]: visible }
  cache()
  // Synced to the account through the preferences document.
  setPref(PREF_KEYS[id], visible)
  emit()
}

/** Adopt what the account has without writing it straight back. */
function adopt() {
  let changed = false
  const next = { ...state }
  for (const id of SECTION_IDS) {
    const saved = getPref<unknown>(PREF_KEYS[id])
    if (typeof saved !== 'boolean' || saved === next[id]) continue
    next[id] = saved
    changed = true
  }
  if (!changed) return
  state = next
  cache()
  emit()
}

void loadPrefs().then(adopt)
onAuthChange((user) => {
  if (!user) return
  void loadPrefs().then(adopt)
})
