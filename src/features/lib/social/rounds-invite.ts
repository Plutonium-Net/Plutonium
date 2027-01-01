/**
 * Shared ROUNDS invites. An invite travels inside an encrypted pChat message,
 * so the room code and host name never leave the two people in the DM.
 */

import type { VmInvite } from '@/features/lib/social/vm-invite'

export type RoundsInvite = {
  kind: 'rounds'
  roomCode: string
  hostUid: string
  hostName: string
  hostHandle: string
  hostPhotoUrl: string
  expiresAt: number
}

export type ChatInvite = VmInvite | RoundsInvite

const PENDING_KEY = 'plu_rounds_pending_invite'
const ROOM_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9-]{2,31}$/

let pendingInvite: RoundsInvite | null = null

const text = (value: unknown) => (typeof value === 'string' ? value : '')

export function normalizeRoundsInvite(value: unknown): RoundsInvite | null {
  if (!value || typeof value !== 'object') return null
  const invite = value as Record<string, unknown>
  if (invite.kind !== 'rounds') return null
  const roomCode = text(invite.roomCode).trim().toUpperCase()
  if (!ROOM_CODE_RE.test(roomCode)) return null
  const hostUid = text(invite.hostUid)
  if (!hostUid) return null
  const expiresAt =
    typeof invite.expiresAt === 'number' && Number.isFinite(invite.expiresAt) ? invite.expiresAt : 0
  if (expiresAt <= 0) return null
  return {
    kind: 'rounds',
    roomCode,
    hostUid,
    hostName: text(invite.hostName),
    hostHandle: text(invite.hostHandle),
    hostPhotoUrl: text(invite.hostPhotoUrl),
    expiresAt,
  }
}

export function isRoundsInviteExpired(invite: RoundsInvite) {
  return Date.now() >= invite.expiresAt
}

export function takePendingRoundsInvite(): RoundsInvite | null {
  let invite: RoundsInvite | null = pendingInvite
  pendingInvite = null
  try {
    const raw = window.sessionStorage.getItem(PENDING_KEY)
    if (raw) {
      window.sessionStorage.removeItem(PENDING_KEY)
      invite = normalizeRoundsInvite(JSON.parse(raw) as unknown) ?? invite
    }
  } catch {
    // Storage can be blocked in private mode; the memory copy still works.
  }
  if (!invite || isRoundsInviteExpired(invite)) return null
  return invite
}

/**
 * Opens ROUNDS for this tab. The event handles the case where the ROUNDS page
 * is already open; the saved copy handles a fresh navigation to it.
 */
export function acceptRoundsInvite(invite: RoundsInvite): boolean {
  if (isRoundsInviteExpired(invite)) return false
  pendingInvite = invite
  try {
    window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(invite))
  } catch {
    // Private mode: the event below can still join an already open ROUNDS page.
  }
  const event = new CustomEvent<RoundsInvite>('plu:rounds-join', { detail: invite, cancelable: true })
  const handled = !window.dispatchEvent(event)
  if (!handled) {
    window.dispatchEvent(new CustomEvent('plu:navigate', { detail: 'pluto://specialty#rounds' }))
  }
  return true
}
