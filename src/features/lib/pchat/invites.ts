/**
 * Sends a VM invite from outside the chat page. It uses the same pChat
 * identity, pins and encrypted message format as normal chat messages.
 */

import { ensureChatIdentity } from '@/features/lib/pchat/identity'
import * as api from '@/features/lib/pchat/api'
import {
  importIdentity,
  sameKey,
  unwrapVault,
  type Identity,
  type VaultDoc,
} from '@/features/lib/pchat/crypto'
import { ensureDirectConversation } from '@/features/lib/social/api'
import { normalizeVmInvite, normalizeVmSignal, type VmInvite, type VmSignal, type VmSignalAction } from '@/features/lib/social/vm-invite'
import { normalizeRoundsInvite, type RoundsInvite } from '@/features/lib/social/rounds-invite'
import { normalizeTransferInvite, type TransferInvite } from '@/features/lib/social/transfer-invite'
import {
  normalizeListenInvite,
  type ListenMediaKind,
  type ListenPartyInvite,
} from '@/features/lib/social/listen-invite'
import {
  normalizePlayablesInvite,
  PLAYABLES_GAME_NAMES,
  type PlayablesInvite,
} from '@/features/lib/social/playables-invite'
import { normalizeCallInvite, type CallInvite } from '@/features/lib/social/call-invite'
import type { RoomGame } from '@/features/lib/playables/rooms'

async function loadIdentity(uid: string): Promise<{ account: api.Account; identity: Identity }> {
  const account = (await ensureChatIdentity(uid)) ?? (await api.loadAccount(uid).catch(() => null))
  if (!account) throw new Error('Your chat account is not ready yet.')
  const vault = ((await api.loadVault(uid).catch(() => null)) as VaultDoc | null) ?? null
  if (!vault?.pass) throw new Error('Unlock pChat first to send an invite.')

  let parsed
  try {
    parsed = await unwrapVault(uid, vault.pass, vault)
  } catch {
    throw new Error('Could not unlock your chat keys. Open pChat and try again.')
  }
  const identity = await importIdentity(parsed)
  if (!account.encPub || !sameKey(account.encPub, identity.encPub)) {
    await api.publishKeys(uid, account, identity)
    return {
      account: { ...account, encPub: identity.encPub, sigPub: identity.sigPub },
      identity,
    }
  }
  return { account, identity }
}

async function ensurePeerPinned(
  uid: string,
  peerUid: string,
  peer: api.Account,
  pins: Record<string, api.Pin[]>,
) {
  const accepted = pins[peerUid] ?? []
  const match = accepted.find(
    (entry) => sameKey(entry.encPub, peer.encPub) && sameKey(entry.sigPub, peer.sigPub),
  )
  if (match) return
  if (accepted.length) {
    throw new Error('Their encryption keys changed. Open a normal chat with them first.')
  }
  await api.savePins(uid, peerUid, [
    { encPub: peer.encPub!, sigPub: peer.sigPub!, acceptedAt: Date.now() },
  ])
}

export async function sendVmInvite(input: {
  uid: string
  peerUid: string
  sessionId: string
  embedUrl: string
  expiresAt: number
}): Promise<{ convId: string; messageId: string; invite: VmInvite }> {
  const { account, identity } = await loadIdentity(input.uid)
  const peer = await api.loadAccount(input.peerUid)
  if (!peer?.encPub || !peer.sigPub) throw new Error('That member has not set up pChat yet.')

  const local = await api.loadLocal(input.uid)
  await ensurePeerPinned(input.uid, input.peerUid, peer, local.pins)

  const convId = await ensureDirectConversation(input.uid, input.peerUid)
  const conversation = await api.loadConversation(convId)
  if (!conversation) throw new Error('Could not open the chat with that member.')
  if (conversation.state !== 'open') throw new Error('This chat is closed.')

  const invite = normalizeVmInvite({
    kind: 'vm',
    sessionId: input.sessionId || '',
    embedUrl: input.embedUrl,
    hostUid: input.uid,
    hostName: account.name || account.handle || 'A member',
    hostHandle: account.handle || '',
    // The avatar can be large; Firestore rules cap encrypted message bodies at
    // 12000 characters, so chat reads it from the account instead.
    hostPhotoUrl: '',
    expiresAt: input.expiresAt,
  })
  if (!invite) throw new Error('Could not prepare that VM invite.')

  const { id } = await api.sendMessage({
    uid: input.uid,
    identity,
    conversation,
    peer,
    text: 'Invited you to control a virtual machine.',
    invite,
  })
  return { convId, messageId: id, invite }
}

export async function sendRoundsInvite(input: {
  uid: string
  peerUid: string
  roomCode: string
  expiresAt: number
}): Promise<{ convId: string; messageId: string; invite: RoundsInvite }> {
  const { account, identity } = await loadIdentity(input.uid)
  const peer = await api.loadAccount(input.peerUid)
  if (!peer?.encPub || !peer.sigPub) throw new Error('That member has not set up pChat yet.')

  const local = await api.loadLocal(input.uid)
  await ensurePeerPinned(input.uid, input.peerUid, peer, local.pins)

  const convId = await ensureDirectConversation(input.uid, input.peerUid)
  const conversation = await api.loadConversation(convId)
  if (!conversation) throw new Error('Could not open the chat with that member.')
  if (conversation.state !== 'open') throw new Error('This chat is closed.')

  const invite = normalizeRoundsInvite({
    kind: 'rounds',
    roomCode: input.roomCode,
    hostUid: input.uid,
    hostName: account.name || account.handle || 'A member',
    hostHandle: account.handle || '',
    hostPhotoUrl: '',
    expiresAt: input.expiresAt,
  })
  if (!invite) throw new Error('Could not prepare that ROUNDS invite.')

  const { id } = await api.sendMessage({
    uid: input.uid,
    identity,
    conversation,
    peer,
    text: 'Invited you to play ROUNDS.',
    invite,
  })
  return { convId, messageId: id, invite }
}

export async function sendTransferInvite(input: {
  uid: string
  peerUid: string
  transferId: string
  password: string
  fileName: string
  fileSize: number
  expiresAt: number
}): Promise<{ convId: string; messageId: string; invite: TransferInvite }> {
  const { account, identity } = await loadIdentity(input.uid)
  const peer = await api.loadAccount(input.peerUid)
  if (!peer?.encPub || !peer.sigPub) throw new Error('That member has not set up pChat yet.')

  const local = await api.loadLocal(input.uid)
  await ensurePeerPinned(input.uid, input.peerUid, peer, local.pins)

  const convId = await ensureDirectConversation(input.uid, input.peerUid)
  const conversation = await api.loadConversation(convId)
  if (!conversation) throw new Error('Could not open the chat with that member.')
  if (conversation.state !== 'open') throw new Error('This chat is closed.')

  const invite = normalizeTransferInvite({
    kind: 'ptransfer',
    transferId: input.transferId,
    password: input.password,
    hostUid: input.uid,
    hostName: account.name || account.handle || 'A member',
    hostHandle: account.handle || '',
    hostPhotoUrl: '',
    fileName: input.fileName,
    fileSize: input.fileSize,
    expiresAt: input.expiresAt,
  })
  if (!invite) throw new Error('Could not prepare that file invite.')

  const { id } = await api.sendMessage({
    uid: input.uid,
    identity,
    conversation,
    peer,
    text: `Sent you a file on pTransfer: ${invite.fileName || 'a file'}.`,
    invite,
  })
  return { convId, messageId: id, invite }
}

export async function sendListenInvite(input: {
  uid: string
  peerUid: string
  partyId: string
  media: ListenMediaKind
  title: string
  expiresAt: number
}): Promise<{ convId: string; messageId: string; invite: ListenPartyInvite }> {
  const { account, identity } = await loadIdentity(input.uid)
  const peer = await api.loadAccount(input.peerUid)
  if (!peer?.encPub || !peer.sigPub) throw new Error('That member has not set up pChat yet.')

  const local = await api.loadLocal(input.uid)
  await ensurePeerPinned(input.uid, input.peerUid, peer, local.pins)

  const convId = await ensureDirectConversation(input.uid, input.peerUid)
  const conversation = await api.loadConversation(convId)
  if (!conversation) throw new Error('Could not open the chat with that member.')
  if (conversation.state !== 'open') throw new Error('This chat is closed.')

  const invite = normalizeListenInvite({
    kind: 'listen',
    partyId: input.partyId,
    media: input.media,
    hostUid: input.uid,
    hostName: account.name || account.handle || 'A member',
    hostHandle: account.handle || '',
    hostPhotoUrl: '',
    title: input.title,
    expiresAt: input.expiresAt,
  })
  if (!invite) throw new Error('Could not prepare that listen party invite.')

  const { id } = await api.sendMessage({
    uid: input.uid,
    identity,
    conversation,
    peer,
    text:
      input.media === 'watch'
        ? `Started a watch party: ${invite.title || 'a title'}.`
        : `Started a listen party: ${invite.title || (invite.media === 'radio' ? 'Radio' : 'Music')}.`,
    invite,
  })
  return { convId, messageId: id, invite }
}

export async function sendPlayablesInvite(input: {
  uid: string
  peerUid: string
  game: RoomGame
  roomCode: string
  expiresAt: number
}): Promise<{ convId: string; messageId: string; invite: PlayablesInvite }> {
  const { account, identity } = await loadIdentity(input.uid)
  const peer = await api.loadAccount(input.peerUid)
  if (!peer?.encPub || !peer.sigPub) throw new Error('That member has not set up pChat yet.')

  const local = await api.loadLocal(input.uid)
  await ensurePeerPinned(input.uid, input.peerUid, peer, local.pins)

  const convId = await ensureDirectConversation(input.uid, input.peerUid)
  const conversation = await api.loadConversation(convId)
  if (!conversation) throw new Error('Could not open the chat with that member.')
  if (conversation.state !== 'open') throw new Error('This chat is closed.')

  const gameName = PLAYABLES_GAME_NAMES[input.game]
  const invite = normalizePlayablesInvite({
    kind: 'playables',
    game: input.game,
    gameName,
    roomCode: input.roomCode,
    hostUid: input.uid,
    hostName: account.name || account.handle || 'A member',
    hostHandle: account.handle || '',
    hostPhotoUrl: '',
    expiresAt: input.expiresAt,
  })
  if (!invite) throw new Error('Could not prepare that game invite.')

  const { id } = await api.sendMessage({
    uid: input.uid,
    identity,
    conversation,
    peer,
    text: `Invited you to play ${invite.gameName}.`,
    invite,
  })
  return { convId, messageId: id, invite }
}

export async function sendCallInvite(input: {
  uid: string
  peerUid: string
  callId: string
  server: string
  expiresAt: number
}): Promise<{ convId: string; messageId: string; invite: CallInvite }> {
  const { account, identity } = await loadIdentity(input.uid)
  const peer = await api.loadAccount(input.peerUid)
  if (!peer?.encPub || !peer.sigPub) throw new Error('That member has not set up pChat yet.')

  const local = await api.loadLocal(input.uid)
  await ensurePeerPinned(input.uid, input.peerUid, peer, local.pins)

  const convId = await ensureDirectConversation(input.uid, input.peerUid)
  const conversation = await api.loadConversation(convId)
  if (!conversation) throw new Error('Could not open the chat with that member.')
  if (conversation.state !== 'open') throw new Error('This chat is closed.')

  const invite = normalizeCallInvite({
    kind: 'call',
    callId: input.callId,
    server: input.server,
    hostUid: input.uid,
    hostName: account.name || account.handle || 'A member',
    hostHandle: account.handle || '',
    hostPhotoUrl: '',
    expiresAt: input.expiresAt,
  })
  if (!invite) throw new Error('Could not prepare that call invite.')

  const { id } = await api.sendMessage({
    uid: input.uid,
    identity,
    conversation,
    peer,
    text: 'Invited you to a voice call.',
    invite,
  })
  return { convId, messageId: id, invite }
}

export type VmSignalInput = {
  action: VmSignalAction
  sessionId: string
  hostUid: string
  guestUid: string
}

export type VmChannel = {
  conversationId: string
  send: (input: VmSignalInput) => Promise<VmSignal>
  load: (since: number) => Promise<VmSignal[]>
}

/** Opens the encrypted DM channel used for silent VM presence and kick signals. */
export async function openVmChannel(uid: string, peerUid: string): Promise<VmChannel> {
  const { identity } = await loadIdentity(uid)
  const peer = await api.loadAccount(peerUid)
  if (!peer?.encPub || !peer.sigPub) throw new Error('That member has not set up pChat yet.')

  const local = await api.loadLocal(uid)
  await ensurePeerPinned(uid, peerUid, peer, local.pins)
  const pins = { ...local.pins }
  const accepted = pins[peerUid] ?? []
  if (!accepted.some((entry) => sameKey(entry.encPub, peer.encPub!) && sameKey(entry.sigPub, peer.sigPub!))) {
    pins[peerUid] = [{ encPub: peer.encPub, sigPub: peer.sigPub, acceptedAt: Date.now() }]
  }

  const convId = await ensureDirectConversation(uid, peerUid)
  const conversation = await api.loadConversation(convId)
  if (!conversation) throw new Error('Could not open the chat with that member.')
  if (conversation.state !== 'open') throw new Error('This chat is closed.')
  const accounts = { [peerUid]: peer }

  return {
    conversationId: convId,
    async send(input) {
      const signal = normalizeVmSignal({ kind: 'vm-signal', ...input, at: Date.now() })
      if (!signal) throw new Error('Could not prepare that VM signal.')
      await api.sendMessage({
        uid,
        identity,
        conversation,
        peer,
        text: '',
        vmSignal: signal,
        silent: true,
      })
      return signal
    },
    async load(since) {
      const rows = await api.loadMessages(uid, convId, since)
      const signals = await Promise.all(
        rows
          .filter((row) => row.from === peerUid)
          .map(async (row) => {
            const result = await api
              .decryptMessage({
                uid,
                identity,
                convId,
                row,
                accounts,
                pins,
                loadAccount: api.loadAccount,
              })
              .catch(() => null)
            if (!result?.verified || !result.vmSignal) return null
            return result.vmSignal
          }),
      )
      return signals
        .filter((signal): signal is VmSignal => signal !== null)
        .sort((a, b) => a.at - b.at)
    },
  }
}
