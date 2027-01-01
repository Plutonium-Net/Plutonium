/**
 * Shares a Drive file to a friend as an encrypted pChat file message.
 * The file is decrypted in the browser, re-encrypted for that chatspace, and
 * uploaded through Stelena in the same format as a normal chat file.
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
import { getDriveFileBlob, type DriveFile } from './db'

async function loadSender(uid: string): Promise<{ account: api.Account; identity: Identity }> {
  const account = (await ensureChatIdentity(uid)) ?? (await api.loadAccount(uid).catch(() => null))
  if (!account) throw new Error('Your chat account is not ready yet.')
  const vault = ((await api.loadVault(uid).catch(() => null)) as VaultDoc | null) ?? null
  if (!vault?.pass) throw new Error('Open chat in Social first to share files.')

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

function fileNameFor(name: string) {
  return (
    name
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, ' ')
      .slice(0, 100) || 'drive-file'
  )
}

export async function sendDriveFileToFriend(input: {
  file: DriveFile
  friendUid: string
}): Promise<{ convId: string }> {
  const user = currentSession()
  if (!user) throw new Error('Sign in to share files.')
  const uid = user.uid

  if (input.file.size > MAX_FILE_BYTES) throw new Error('Files shared in chat can be up to 10 MB.')

  const { identity } = await loadSender(uid)
  const peer = await api.loadAccount(input.friendUid)
  if (!peer?.encPub || !peer.sigPub) throw new Error('That friend has not set up chat yet.')

  const local = await api.loadLocal(uid)
  await ensurePeerPinned(uid, input.friendUid, peer, local.pins)

  const convId = await ensureDirectConversation(uid, input.friendUid)
  const conversation = await api.loadConversation(convId)
  if (!conversation) throw new Error('Could not open the chat with that friend.')
  if (conversation.state !== 'open') throw new Error('This chat is closed.')

  const blob = await getDriveFileBlob(input.file)
  const mime = input.file.mime || blob.type || 'application/octet-stream'
  const file = new File([blob], fileNameFor(input.file.name), { type: mime })

  const encrypted = await encryptFile(file, convId)
  const uploaded = await uploadEncryptedFile(encrypted.bytes)
  const attachment: FileAttachment = {
    id: uploaded.id,
    name: file.name,
    size: file.size,
    type: file.type || 'application/octet-stream',
    key: encrypted.key,
    iv: encrypted.iv,
  }

  await api.sendMessage({
    uid,
    identity,
    conversation,
    peer,
    text: `Shared from Drive: ${input.file.name}`,
    file: attachment,
  })

  return { convId }
}
