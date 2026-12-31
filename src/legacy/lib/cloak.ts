import { onAuthChange } from '@/lib/cloud-store'
import { getPref, loadPrefs, setPref, subscribePrefs } from '@/lib/prefs'

export type CloakScope = 'tab' | 'global'

export type CloakTarget = 'none' | 'drive' | 'classroom' | 'mcgraw' | 'gmail' | 'iready'

export type CloakState = Record<CloakScope, boolean> & { target: CloakTarget }

const STORE_KEY = 'plu_cloak'
const PREF_KEY = 'cloak'
const SCOPES: CloakScope[] = ['tab', 'global']
const TARGETS: CloakTarget[] = ['none', 'drive', 'classroom', 'mcgraw', 'gmail', 'iready']

function blank(): CloakState {
  return { tab: false, global: true, target: 'none' }
}

function isTarget(value: unknown): value is CloakTarget {
  return typeof value === 'string' && (TARGETS as string[]).includes(value)
}

function readState(value: unknown): CloakState {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return {
    tab: source.tab === true,
    global: source.global === true,
    target: isTarget(source.target) ? source.target : 'none',
  }
}

function readLocal(): CloakState {
  try {
    const raw = sessionStorage.getItem(STORE_KEY)
    return raw ? readState(JSON.parse(raw)) : blank()
  } catch {
    return blank()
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

function commit(next: CloakState) {
  state = next
  cache()
  setPref(PREF_KEY, state)
  emit()
}

export function getCloak() {
  return state
}

export function subscribeCloak(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function setCloakScope(scope: CloakScope, value: boolean) {
  if (state[scope] === value) return
  commit({ ...state, [scope]: value })
}

export function setCloakTarget(target: CloakTarget) {
  if (state.target === target) return
  commit({ ...state, target })
}

/** Adopt what the account has without writing it straight back. */
function adopt(saved: unknown) {
  // No synced document yet: keep whatever this browser already has.
  if (saved === undefined) return
  const next = readState(saved)
  if (next.target === state.target && SCOPES.every((scope) => next[scope] === state[scope])) return
  state = next
  cache()
  emit()
}

void loadPrefs().then(() => adopt(getPref<unknown>(PREF_KEY)))
onAuthChange((user) => {
  if (!user) return
  void loadPrefs().then(() => adopt(getPref<unknown>(PREF_KEY)))
})
subscribePrefs(() => adopt(getPref<unknown>(PREF_KEY)))
