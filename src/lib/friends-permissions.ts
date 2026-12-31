import { useSyncExternalStore } from 'react'
import { isSignedIn, onAuthChange } from './cloud-store'
import { getPref, loadPrefs, setPref, subscribePrefs } from './prefs'

/* Friends permissions: switches that block what friends can do on this open
   client. Signed-in users sync through the preferences document; signed-out
   users keep them on this device. */

export type FriendsPermissions = {
  blockSounds: boolean
  blockImages: boolean
  blockReload: boolean
}

const STORAGE_KEY = 'plu_v4_friends_permissions'
const OLD_SOUNDS_KEY = 'plu_v4_block_sounds'
const PREF = 'v4FriendsPermissions'
const OLD_SOUNDS_PREF = 'v4BlockRemoteSounds'

const DEFAULTS: FriendsPermissions = { blockSounds: false, blockImages: false, blockReload: false }

function normalize(value: unknown): FriendsPermissions {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return {
    blockSounds: source.blockSounds === true,
    blockImages: source.blockImages === true,
    blockReload: source.blockReload === true,
  }
}

function readLocal(): FriendsPermissions {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return normalize(JSON.parse(raw))
    return {
      blockSounds: localStorage.getItem(OLD_SOUNDS_KEY) === '1',
      blockImages: false,
      blockReload: false,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

function saveLocal(value: FriendsPermissions) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
  } catch {
  }
}

let state: FriendsPermissions = typeof window === 'undefined' ? { ...DEFAULTS } : readLocal()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function adopt(next: FriendsPermissions) {
  if (
    next.blockSounds === state.blockSounds &&
    next.blockImages === state.blockImages &&
    next.blockReload === state.blockReload
  )
    return
  state = next
  saveLocal(state)
  emit()
}

export function getFriendsPermissions() {
  return state
}

export function subscribeFriendsPermissions(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useFriendsPermissions() {
  return useSyncExternalStore(subscribeFriendsPermissions, getFriendsPermissions, getFriendsPermissions)
}

export function isBlockRemoteSounds() {
  return state.blockSounds
}

export function isBlockRemoteImages() {
  return state.blockImages
}

export function isBlockRemoteReload() {
  return state.blockReload
}

export function setBlockRemoteSounds(value: boolean) {
  if (state.blockSounds === value) return
  state = { ...state, blockSounds: value }
  saveLocal(state)
  emit()
  if (isSignedIn()) setPref(PREF, state)
}

export function setBlockRemoteImages(value: boolean) {
  if (state.blockImages === value) return
  state = { ...state, blockImages: value }
  saveLocal(state)
  emit()
  if (isSignedIn()) setPref(PREF, state)
}

export function setBlockRemoteReload(value: boolean) {
  if (state.blockReload === value) return
  state = { ...state, blockReload: value }
  saveLocal(state)
  emit()
  if (isSignedIn()) setPref(PREF, state)
}

onAuthChange((user) => {
  if (!user) {
    adopt(readLocal())
    return
  }
  void loadPrefs().then(() => {
    const remote = getPref<unknown>(PREF)
    if (remote === undefined) {
      const oldSounds = getPref<unknown>(OLD_SOUNDS_PREF)
      const local = readLocal()
      adopt(typeof oldSounds === 'boolean' ? { ...local, blockSounds: oldSounds } : local)
      return
    }
    adopt(normalize(remote))
  })
})
subscribePrefs(() => {
  if (!isSignedIn()) return
  const remote = getPref<unknown>(PREF)
  if (remote === undefined) return
  adopt(normalize(remote))
})
