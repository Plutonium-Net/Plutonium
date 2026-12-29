/**
 * Admin verification state for this client.
 *
 * The client is marked as an admin after the API accepts the admin password
 * (the same check the ad unlock uses). The mark is kept per account on this
 * browser, so a different account signing in on the same browser starts
 * unverified.
 */
import { currentSession, onAuthChange } from '@/lib/cloud-store'

export const ADMIN_STORAGE_KEY = 'plu_admin_verified'

type StoredAdmin = { uid: string; at: number }

const listeners = new Set<() => void>()
let verified = false

function readStored(): StoredAdmin | null {
  try {
    const raw = localStorage.getItem(ADMIN_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { uid?: unknown; at?: unknown }
    if (typeof parsed?.uid !== 'string' || !parsed.uid) return null
    return { uid: parsed.uid, at: typeof parsed.at === 'number' ? parsed.at : 0 }
  } catch {
    return null
  }
}

function compute(): boolean {
  const user = currentSession()
  if (!user) return false
  return readStored()?.uid === user.uid
}

function emit() {
  listeners.forEach((listener) => listener())
}

function refresh() {
  const next = compute()
  if (next === verified) return
  verified = next
  emit()
}

/** True when the signed-in account verified the admin password on this browser. */
export function getAdminVerified() {
  return verified
}

export function subscribeAdmin(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Saves the admin mark for the account after the API accepted the password. */
export function markAdminVerified(uid: string) {
  if (!uid) return
  try {
    localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify({ uid, at: Date.now() }))
  } catch {
  }
  verified = compute()
  emit()
}

/** Removes the admin mark from this browser. */
export function clearAdminVerified() {
  try {
    localStorage.removeItem(ADMIN_STORAGE_KEY)
  } catch {
  }
  refresh()
}

onAuthChange(() => refresh())
refresh()
