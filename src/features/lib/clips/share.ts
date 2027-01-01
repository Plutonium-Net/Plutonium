/**
 * Shares a clipped video to a friend as an encrypted pChat file message.
 * The clip is re-encrypted for that chatspace and uploaded through Stelena,
 * using the same pChat message format as a normal file in chat.
 */

import { currentSession } from '@/lib/cloud-store'
import { ensureChatIdentity } from '@/features/lib/pchat/identity'
import * as api from '@/features/lib/pchat/api'
import { encryptFile, uploadEncryptedFile, MAX_FILE_BYTES, type FileAttachment } from '@/features/lib/pchat/files'
import {
  importIdentity,
  sameKey,
  unwrapVault,
  type Identity,
  type VaultDoc,
} from '@/features/lib/pchat/crypto'
import { ensureDirectConversation } from '@/features/lib/social/api'
import type { ClipMeta } from './db'

async function loadSender(uid: string): Promise<{ account: api.Account; identity: Identity }> {
  const account = (await ensureChatIdentity(uid)) ?? (await api.loadAccount(uid).catch(() => null))
  if (!account) throw new Error('Your chat account is not ready yet.')
  const vault = ((await api.loadVault(uid).catch(() => null)) as VaultDoc | null) ?? null
  if (!vault?.pass) throw new Error('Unlock chat in Social first to share clips.')

  let parsed
  try {
    parsed = await unwrapVault(uid, vault.pass, vault)
  } catch {
    throw new Error('Could not unlock your chat keys. Open chat in Social and try again.')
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

function fileNameFor(title: string, mime: string) {
  const clean =
    title
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, ' ')
      .slice(0, 80) || 'clip'
  return `${clean}.${mime.includes('mp4') ? 'mp4' : 'webm'}`
}

export async function sendClipToFriend(input: {
  clip: ClipMeta
  blob: Blob
  friendUid: string
}): Promise<{ convId: string }> {
  const user = currentSession()
  if (!user) throw new Error('Sign in to share clips.')
  const uid = user.uid
  const { identity } = await loadSender(uid)

  const peer = await api.loadAccount(input.friendUid)
  if (!peer?.encPub || !peer.sigPub) throw new Error('That friend has not set up chat yet.')

  const local = await api.loadLocal(uid)
  await ensurePeerPinned(uid, input.friendUid, peer, local.pins)

  const convId = await ensureDirectConversation(uid, input.friendUid)
  const conversation = await api.loadConversation(convId)
  if (!conversation) throw new Error('Could not open the chat with that friend.')
  if (conversation.state !== 'open') throw new Error('This chat is closed.')

  const mime = input.clip.mime || input.blob.type || 'video/webm'
  if (input.blob.size > MAX_FILE_BYTES) throw new Error('Clips shared in chat can be up to 10 MB.')
  const file = new File([input.blob], fileNameFor(input.clip.title, mime), { type: mime })

  const encrypted = await encryptFile(file, convId)
  const uploaded = await uploadEncryptedFile(encrypted.bytes)
  const attachment: FileAttachment = {
    id: uploaded.id,
    name: file.name,
    size: file.size,
    type: file.type || 'video/webm',
    key: encrypted.key,
    iv: encrypted.iv,
  }

  await api.sendMessage({
    uid,
    identity,
    conversation,
    peer,
    text: `Shared a clip: ${input.clip.title}`,
    file: attachment,
  })

  return { convId }
}
