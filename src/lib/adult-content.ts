import { useSyncExternalStore } from 'react'
import { isSignedIn, onAuthChange } from './cloud-store'
import { getPref, loadPrefs, setPref, subscribePrefs } from './prefs'

/* 18+ content setting. It is edited only in Account settings. When the user
   is signed in it follows the account through the preferences document;
   signed-out guests keep it on this device. */

export const ADULT_BLOCK_MESSAGE =
  'You are under 18. If you are above 18 edit it in the account settings.'

const STORAGE_KEY = 'plu_v4_adult'
const PREF = 'v4Adult'

function readLocal(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function saveLocal(value: boolean) {
  try {
    if (value) localStorage.setItem(STORAGE_KEY, '1')
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
  }
}

let state = typeof window === 'undefined' ? false : readLocal()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function adopt(value: boolean) {
  if (state === value) return
  state = value
  emit()
}

export function isAdultAllowed() {
  return state
}

export function subscribeAdultAllowed(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useAdultAllowed() {
  return useSyncExternalStore(subscribeAdultAllowed, isAdultAllowed, isAdultAllowed)
}

export function setAdultAllowed(value: boolean) {
  if (state === value) return
  state = value
  emit()
  if (isSignedIn()) setPref(PREF, value)
  else saveLocal(value)
}

onAuthChange((user) => {
  if (!user) {
    adopt(readLocal())
    return
  }
  void loadPrefs().then(() => {
    const remote = getPref<unknown>(PREF)
    adopt(typeof remote === 'boolean' ? remote : false)
  })
})
subscribePrefs(() => {
  if (!isSignedIn()) return
  const remote = getPref<unknown>(PREF)
  adopt(typeof remote === 'boolean' ? remote : false)
})
