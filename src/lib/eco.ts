import { onAuthChange } from './cloud-store'
import { getPref, loadPrefs, setPref } from './prefs'

/* Eco mode: quiet the costly motion effects. The welcome shimmer is the first
   one, so one switch covers it for now. */

export type EcoState = {
  shimmer: boolean
}

const STORE_KEY = 'plu_eco'
const PREF = 'eco'

function readLocal(): EcoState {
  try {
    const raw = sessionStorage.getItem(STORE_KEY)
    if (!raw) return { shimmer: true }
    const parsed = JSON.parse(raw) as Partial<EcoState>
    return { shimmer: parsed.shimmer !== false }
  } catch {
    return { shimmer: true }
  }
}

let state = readLocal()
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

function commit(next: EcoState) {
  state = next
  cache()
  setPref(PREF, state)
  emit()
}

export function getEco() {
  return state
}

export function subscribeEco(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function setEcoShimmer(shimmer: boolean) {
  if (state.shimmer === shimmer) return
  commit({ ...state, shimmer })
}

/** Adopt what the cloud has without writing it straight back. */
function adopt(value: unknown) {
  // No synced document yet: keep whatever this browser already has.
  if (value === undefined) return
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const next: EcoState = { shimmer: source.shimmer !== false }
  if (next.shimmer === state.shimmer) return
  state = next
  cache()
  emit()
}

void loadPrefs().then(() => adopt(getPref<unknown>(PREF)))
onAuthChange((user) => {
  if (!user) return
  void loadPrefs().then(() => adopt(getPref<unknown>(PREF)))
})
