import { useSyncExternalStore } from 'react'
import { isSignedIn, onAuthChange } from './cloud-store'
import { getPref, loadPrefs, setPref } from './prefs'

/* Soundboard privacy switch. When on, friends cannot play sounds on this
   client and get ACCESS DENIED instead. Signed-in users sync through the
   preferences document; signed-out users keep it on this device. */

const STORAGE_KEY = 'plu_v4_block_sounds'
const PREF = 'v4BlockRemoteSounds'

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
  saveLocal(value)
  emit()
}

export function isBlockRemoteSounds() {
  return state
}

export function subscribeBlockRemoteSounds(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useBlockRemoteSounds() {
  return useSyncExternalStore(subscribeBlockRemoteSounds, isBlockRemoteSounds, isBlockRemoteSounds)
}

export function setBlockRemoteSounds(value: boolean) {
  if (state === value) return
  state = value
  saveLocal(value)
  emit()
  if (isSignedIn()) setPref(PREF, value)
}

onAuthChange((user) => {
  if (!user) {
    adopt(readLocal())
    return
  }
  void loadPrefs().then(() => {
    const remote = getPref<unknown>(PREF)
    adopt(typeof remote === 'boolean' ? remote : readLocal())
  })
})
