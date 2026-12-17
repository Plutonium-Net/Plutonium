/**
 * Shared VM invites. An invite travels inside an encrypted pChat message, so
 * the VM link and host name never leave the two people in the DM.
 */

export type VmInvite = {
  kind: 'vm'
  sessionId: string
  embedUrl: string
  hostUid: string
  hostName: string
  hostHandle: string
  hostPhotoUrl: string
  expiresAt: number
}

export type VmSignalAction = 'join' | 'leave' | 'kick'

export type VmSignal = {
  kind: 'vm-signal'
  action: VmSignalAction
  sessionId: string
  hostUid: string
  guestUid: string
  at: number
}

const PENDING_KEY = 'plu_vm_pending_invite'
const KICKED_KEY = 'plu_vm_kicked'

const text = (value: unknown) => (typeof value === 'string' ? value : '')

export function normalizeVmInvite(value: unknown): VmInvite | null {
  if (!value || typeof value !== 'object') return null
  const invite = value as Record<string, unknown>
  if (invite.kind !== 'vm') return null
  const embedUrl = text(invite.embedUrl)
  if (!/^https?:\/\//i.test(embedUrl)) return null
  const hostUid = text(invite.hostUid)
  if (!hostUid) return null
  const expiresAt = typeof invite.expiresAt === 'number' && Number.isFinite(invite.expiresAt) ? invite.expiresAt : 0
  if (expiresAt <= 0) return null
  return {
    kind: 'vm',
    sessionId: text(invite.sessionId),
    embedUrl,
    hostUid,
    hostName: text(invite.hostName),
    hostHandle: text(invite.hostHandle),
    hostPhotoUrl: text(invite.hostPhotoUrl),
    expiresAt,
  }
}

export function normalizeVmSignal(value: unknown): VmSignal | null {
  if (!value || typeof value !== 'object') return null
  const signal = value as Record<string, unknown>
  if (signal.kind !== 'vm-signal') return null
  if (signal.action !== 'join' && signal.action !== 'leave' && signal.action !== 'kick') return null
  const hostUid = text(signal.hostUid)
  const guestUid = text(signal.guestUid)
  if (!hostUid || !guestUid || hostUid === guestUid) return null
  const at = typeof signal.at === 'number' && Number.isFinite(signal.at) ? signal.at : 0
  if (at <= 0) return null
  return {
    kind: 'vm-signal',
    action: signal.action,
    sessionId: text(signal.sessionId),
    hostUid,
    guestUid,
    at,
  }
}

export function isVmInviteExpired(invite: VmInvite) {
  return Date.now() >= invite.expiresAt
}

function readKicked(): Record<string, number> {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(KICKED_KEY) || '{}') as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    const map: Record<string, number> = {}
    for (const [id, at] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof at === 'number' && Number.isFinite(at)) map[id] = at
    }
    return map
  } catch {
    return {}
  }
}

export function markVmSessionKicked(sessionId: string) {
  if (!sessionId) return
  try {
    const map = readKicked()
    map[sessionId] = Date.now()
    window.sessionStorage.setItem(KICKED_KEY, JSON.stringify(map))
  } catch {
    // Private mode: nothing to save.
  }
}

export function isVmSessionKicked(sessionId: string) {
  return Boolean(sessionId && readKicked()[sessionId])
}

export function takePendingVmInvite(): VmInvite | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_KEY)
    if (!raw) return null
    window.sessionStorage.removeItem(PENDING_KEY)
    return normalizeVmInvite(JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

/**
 * Opens the shared VM for this tab. The event handles the case where the VMs
 * page is already open; the saved copy handles a fresh navigation to it.
 */
export function acceptVmInvite(invite: VmInvite): boolean {
  if (isVmInviteExpired(invite)) return false
  try {
    window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(invite))
  } catch {
    // Private mode: the event below can still join an already open VMs page.
  }
  // The open VMs page prevents the default to say it took the invite, so we do
  // not navigate it away from the VM it is already showing.
  const event = new CustomEvent<VmInvite>('plu:vm-join', { detail: invite, cancelable: true })
  const handled = !window.dispatchEvent(event)
  if (handled) {
    try {
      window.sessionStorage.removeItem(PENDING_KEY)
    } catch {
      // Nothing to clear.
    }
    return true
  }
  window.dispatchEvent(new CustomEvent('plu:navigate', { detail: 'pluto://vms' }))
  return true
}
