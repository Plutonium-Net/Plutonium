/**
 * Shared 1-on-1 voice call invites. An invite travels inside an encrypted
 * pChat message, so the call id and signaling server stay between the pair.
 */

export type CallInvite = {
  kind: 'call'
  callId: string
  server: string
  hostUid: string
  hostName: string
  hostHandle: string
  hostPhotoUrl: string
  expiresAt: number
}

export const CALL_INVITE_TTL_MS = 2 * 60 * 1000

const CALL_ID_RE = /^[A-Za-z0-9_-]{8,80}$/
const SERVER_RE = /^wss?:\/\/[^\s]+$/i

const text = (value: unknown) => (typeof value === 'string' ? value : '')

export function normalizeCallInvite(value: unknown): CallInvite | null {
  if (!value || typeof value !== 'object') return null
  const invite = value as Record<string, unknown>
  if (invite.kind !== 'call') return null
  const callId = text(invite.callId).trim()
  if (!CALL_ID_RE.test(callId)) return null
  const server = text(invite.server).trim().replace(/\/+$/, '')
  if (!server || server.length > 240 || !SERVER_RE.test(server)) return null
  const hostUid = text(invite.hostUid)
  if (!hostUid) return null
  const expiresAt =
    typeof invite.expiresAt === 'number' && Number.isFinite(invite.expiresAt) ? invite.expiresAt : 0
  if (expiresAt <= 0) return null
  return {
    kind: 'call',
    callId,
    server,
    hostUid,
    hostName: text(invite.hostName),
    hostHandle: text(invite.hostHandle),
    hostPhotoUrl: text(invite.hostPhotoUrl),
    expiresAt,
  }
}

export function isCallInviteExpired(invite: CallInvite) {
  return Date.now() >= invite.expiresAt
}

/**
 * Starts the accepted call. The global call overlay listens for this event
 * and connects to the signaling server named in the invite.
 */
export function acceptCallInvite(invite: CallInvite): boolean {
  if (isCallInviteExpired(invite)) return false
  window.dispatchEvent(new CustomEvent<CallInvite>('plu:call-join', { detail: invite }))
  return true
}
