/**
 * Shared Playables invites. An invite travels inside an encrypted pChat
 * message, so the room code never leaves the two people in the DM.
 */
import type { RoomGame } from '@/features/lib/playables/rooms'

export type PlayablesInvite = {
  kind: 'playables'
  game: RoomGame
  gameName: string
  roomCode: string
  hostUid: string
  hostName: string
  hostHandle: string
  hostPhotoUrl: string
  expiresAt: number
}

export const PLAYABLES_GAME_NAMES: Record<RoomGame, string> = {
  chess: 'Chess',
  checkers: 'Checkers',
  connect4: 'Connect 4',
  battleship: 'Battleship',
}

export const PLAYABLES_INVITE_TTL_MS = 30 * 60 * 1000

const PENDING_KEY = 'plu_playables_pending_invite'
const ROOM_CODE_RE = /^[A-Z0-9]{5}$/

let pendingInvite: PlayablesInvite | null = null

const text = (value: unknown) => (typeof value === 'string' ? value : '')

function gameFrom(value: unknown): RoomGame | null {
  return value === 'chess' || value === 'checkers' || value === 'connect4' || value === 'battleship'
    ? value
    : null
}

export function normalizePlayablesInvite(value: unknown): PlayablesInvite | null {
  if (!value || typeof value !== 'object') return null
  const invite = value as Record<string, unknown>
  if (invite.kind !== 'playables') return null
  const game = gameFrom(invite.game)
  if (!game) return null
  const roomCode = text(invite.roomCode).trim().toUpperCase()
  if (!ROOM_CODE_RE.test(roomCode)) return null
  const hostUid = text(invite.hostUid)
  if (!hostUid) return null
  const expiresAt =
    typeof invite.expiresAt === 'number' && Number.isFinite(invite.expiresAt) ? invite.expiresAt : 0
  if (expiresAt <= 0) return null
  return {
    kind: 'playables',
    game,
    gameName: PLAYABLES_GAME_NAMES[game],
    roomCode,
    hostUid,
    hostName: text(invite.hostName),
    hostHandle: text(invite.hostHandle),
    hostPhotoUrl: text(invite.hostPhotoUrl),
    expiresAt,
  }
}

export function isPlayablesInviteExpired(invite: PlayablesInvite) {
  return Date.now() >= invite.expiresAt
}

export function takePendingPlayablesInvite(): PlayablesInvite | null {
  let invite: PlayablesInvite | null = pendingInvite
  pendingInvite = null
  try {
    const raw = window.sessionStorage.getItem(PENDING_KEY)
    if (raw) {
      window.sessionStorage.removeItem(PENDING_KEY)
      invite = normalizePlayablesInvite(JSON.parse(raw) as unknown) ?? invite
    }
  } catch {
    // Storage can be blocked in private mode; the memory copy still works.
  }
  if (!invite || isPlayablesInviteExpired(invite)) return null
  return invite
}

/**
 * Opens Playables for this tab. The event handles the case where the page is
 * already open; the saved copy handles a fresh navigation to it.
 */
export function acceptPlayablesInvite(invite: PlayablesInvite): boolean {
  if (isPlayablesInviteExpired(invite)) return false
  pendingInvite = invite
  try {
    window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(invite))
  } catch {
    // Private mode: the event below can still join an already open page.
  }
  const event = new CustomEvent<PlayablesInvite>('plu:playables-join', {
    detail: invite,
    cancelable: true,
  })
  const handled = !window.dispatchEvent(event)
  if (!handled) {
    window.dispatchEvent(new CustomEvent('plu:navigate', { detail: 'pluto://playables' }))
  }
  return true
}
