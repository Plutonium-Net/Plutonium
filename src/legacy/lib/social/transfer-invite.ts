/**
 * Shared pTransfer invites. An invite travels inside an encrypted pChat
 * message, so the transfer id and password never leave the two people in
 * the DM.
 */

export type TransferInvite = {
  kind: 'ptransfer'
  transferId: string
  password: string
  hostUid: string
  hostName: string
  hostHandle: string
  hostPhotoUrl: string
  fileName: string
  fileSize: number
  expiresAt: number
}

const PENDING_KEY = 'plu_ptransfer_pending_invite'
const ID_RE = /^[A-HJ-NP-Z2-9]{6}$/

let pendingInvite: TransferInvite | null = null

const text = (value: unknown) => (typeof value === 'string' ? value : '')

export function normalizeTransferId(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-HJ-NP-Z2-9]/g, '')
    .slice(0, 6)
}

export function normalizeTransferInvite(value: unknown): TransferInvite | null {
  if (!value || typeof value !== 'object') return null
  const invite = value as Record<string, unknown>
  if (invite.kind !== 'ptransfer') return null
  const transferId = normalizeTransferId(text(invite.transferId))
  if (!ID_RE.test(transferId)) return null
  const password = text(invite.password)
  if (!password) return null
  const hostUid = text(invite.hostUid)
  if (!hostUid) return null
  const expiresAt =
    typeof invite.expiresAt === 'number' && Number.isFinite(invite.expiresAt) ? invite.expiresAt : 0
  if (expiresAt <= 0) return null
  const fileSize =
    typeof invite.fileSize === 'number' && Number.isFinite(invite.fileSize) && invite.fileSize >= 0
      ? invite.fileSize
      : 0
  return {
    kind: 'ptransfer',
    transferId,
    password,
    hostUid,
    hostName: text(invite.hostName),
    hostHandle: text(invite.hostHandle),
    hostPhotoUrl: text(invite.hostPhotoUrl),
    fileName: text(invite.fileName),
    fileSize,
    expiresAt,
  }
}

export function isTransferInviteExpired(invite: TransferInvite) {
  return Date.now() >= invite.expiresAt
}

export function takePendingTransferInvite(): TransferInvite | null {
  let invite: TransferInvite | null = pendingInvite
  pendingInvite = null
  try {
    const raw = window.sessionStorage.getItem(PENDING_KEY)
    if (raw) {
      window.sessionStorage.removeItem(PENDING_KEY)
      invite = normalizeTransferInvite(JSON.parse(raw) as unknown) ?? invite
    }
  } catch {
    // Storage can be blocked in private mode; the memory copy still works.
  }
  if (!invite || isTransferInviteExpired(invite)) return null
  return invite
}

/**
 * Opens pTransfer for this tab. The event handles the case where the pTransfer
 * page is already open; the saved copy handles a fresh navigation to it.
 */
export function acceptTransferInvite(invite: TransferInvite): boolean {
  if (isTransferInviteExpired(invite)) return false
  pendingInvite = invite
  try {
    window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(invite))
  } catch {
    // Private mode: the event below can still join an already open page.
  }
  const event = new CustomEvent<TransferInvite>('plu:ptransfer-join', {
    detail: invite,
    cancelable: true,
  })
  const handled = !window.dispatchEvent(event)
  if (!handled) {
    window.dispatchEvent(new CustomEvent('plu:navigate', { detail: 'pluto://ptransfer' }))
  }
  return true
}
