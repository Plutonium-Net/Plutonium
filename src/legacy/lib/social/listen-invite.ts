/**
 * Shared listen party invites. An invite travels inside an encrypted pChat
 * message, so the party id never leaves the two people in the DM.
 */

export type ListenMediaKind = 'music' | 'radio' | 'watch'

export type ListenPartyInvite = {
  kind: 'listen'
  partyId: string
  media: ListenMediaKind
  hostUid: string
  hostName: string
  hostHandle: string
  hostPhotoUrl: string
  title: string
  expiresAt: number
}

const PENDING_KEY = 'plu_listen_pending_invite'
const PARTY_ID_RE = /^[A-Za-z0-9-]{8,64}$/

let pendingInvite: ListenPartyInvite | null = null

const text = (value: unknown) => (typeof value === 'string' ? value : '')

export function normalizeListenInvite(value: unknown): ListenPartyInvite | null {
  if (!value || typeof value !== 'object') return null
  const invite = value as Record<string, unknown>
  if (invite.kind !== 'listen') return null
  const partyId = text(invite.partyId).trim()
  if (!PARTY_ID_RE.test(partyId)) return null
  const media =
    invite.media === 'music' || invite.media === 'radio' || invite.media === 'watch'
      ? invite.media
      : null
  if (!media) return null
  const hostUid = text(invite.hostUid)
  if (!hostUid) return null
  const expiresAt =
    typeof invite.expiresAt === 'number' && Number.isFinite(invite.expiresAt) ? invite.expiresAt : 0
  if (expiresAt <= 0) return null
  return {
    kind: 'listen',
    partyId,
    media,
    hostUid,
    hostName: text(invite.hostName),
    hostHandle: text(invite.hostHandle),
    hostPhotoUrl: text(invite.hostPhotoUrl),
    title: text(invite.title),
    expiresAt,
  }
}

export function isListenInviteExpired(invite: ListenPartyInvite) {
  return Date.now() >= invite.expiresAt
}

/**
 * Reads the saved invite. When `media` is given, an invite for the other
 * player stays saved for the page that can open it.
 */
export function takePendingListenInvite(media?: ListenMediaKind): ListenPartyInvite | null {
  let invite: ListenPartyInvite | null = pendingInvite
  if (invite && media && invite.media !== media) invite = null
  try {
    const raw = window.sessionStorage.getItem(PENDING_KEY)
    if (raw) {
      const stored = normalizeListenInvite(JSON.parse(raw) as unknown)
      if (!stored) {
        window.sessionStorage.removeItem(PENDING_KEY)
      } else if (!media || stored.media === media) {
        window.sessionStorage.removeItem(PENDING_KEY)
        invite = stored
      }
    }
  } catch {
    // Storage can be blocked in private mode; the memory copy still works.
  }
  if (!invite || (media && invite.media !== media)) return null
  if (pendingInvite === invite) pendingInvite = null
  if (isListenInviteExpired(invite)) return null
  return invite
}

/**
 * Opens the matching player for this tab. The event handles the case where
 * the page is already open; the saved copy handles a fresh navigation to it.
 */
export function acceptListenInvite(invite: ListenPartyInvite): boolean {
  if (isListenInviteExpired(invite)) return false
  pendingInvite = invite
  try {
    window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(invite))
  } catch {
    // Private mode: the event below can still join an already open page.
  }
  const event = new CustomEvent<ListenPartyInvite>('plu:listen-join', {
    detail: invite,
    cancelable: true,
  })
  const handled = !window.dispatchEvent(event)
  if (!handled) {
    window.dispatchEvent(
      new CustomEvent('plu:navigate', {
                    detail:
              invite.media === 'radio'
                ? 'pluto://radio'
                : invite.media === 'watch'
                  ? 'pluto://media'
                  : 'pluto://music',
      }),
    )
  }
  return true
}
