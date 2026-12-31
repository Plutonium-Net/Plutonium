import { useSyncExternalStore } from 'react'
import { onAuthChange } from './cloud-store'
import { getPref, loadPrefs, setPref, subscribePrefs } from './prefs'

/* Lock screen PIN, stored in the account preferences document so it follows
   the user between devices. A PIN is 4 to 6 digits, 0 to 9. */

const PREF = 'v4LockPin'
const PIN_RULE = /^\d{4,6}$/

let current: string | null = null
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function adopt(value: unknown) {
  const next = typeof value === 'string' && PIN_RULE.test(value) ? value : null
  if (next === current) return
  current = next
  emit()
}

export function isValidPin(pin: string) {
  return PIN_RULE.test(pin)
}

export function getLockPin() {
  return current
}

export function subscribeLockPin(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useLockPin() {
  return useSyncExternalStore(subscribeLockPin, getLockPin, getLockPin)
}

export function saveLockPin(pin: string) {
  if (!PIN_RULE.test(pin)) return false
  current = pin
  emit()
  setPref(PREF, pin)
  return true
}

export function clearLockPin() {
  current = null
  emit()
  setPref(PREF, '')
}

onAuthChange((user) => {
  if (!user) {
    adopt(null)
    return
  }
  void loadPrefs().then(() => adopt(getPref<unknown>(PREF)))
})
subscribePrefs(() => adopt(getPref<unknown>(PREF)))
