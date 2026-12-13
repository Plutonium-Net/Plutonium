/**
 * pChat data access. Every document lives in the signed-in user's own tree or
 * in a shared chatspace they are a member of; the rules enforce both.
 */

import {
  createPathDoc,
  deletePathDoc,
  getPathDoc,
  listPathDocs,
  runQuery,
  setPathDoc,
  type PathError,
} from '@/lib/cloud-store'
import {
  conversationKey,
  openBlob,
  sameKey,
  sealBlob,
  signPayload,
  signaturePayload,
  verifyPayload,
  type Identity,
  type PublicKey,
  type Sealed,
} from '@/lib/pchat/crypto'

export type Account = {
  uid: string
  handle: string
  name: string
  /** Data URL published with the account record so peers can show an avatar. */
  photoUrl?: string
  encPub?: PublicKey
  sigPub?: PublicKey
}

export type Pin = { encPub: PublicKey; sigPub: PublicKey; acceptedAt: number }

export type Conversation = {
  id: string
  members: string[]
  state: 'open' | 'closed'
  closedAt: number
  createdAt: number
  lastAt: number
  lastFrom: string
}

export type FriendRequest = {
  id: string
  from: string
  handle?: string
  name?: string
  photoUrl?: string
  convId?: string
  createdAt?: number
}

export type SentRequest = { id: string; handle?: string; convId?: string; createdAt?: number }

export type MessageRow = {
  id: string
  members: string[]
  from: string
  at: number
  sig: string
  /** 0 for an untouched message; the rewrite time otherwise. */
  editedAt: number
  peer?: Sealed
  self?: Sealed
}

export type LocalPchat = {
  pins: Record<string, Pin[]>
  blocks: Set<string>
  reads: Record<string, number>
  hidden: Set<string>
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const num = (value: unknown) => (typeof value === 'number' ? value : 0)

function publicKey(value: unknown): PublicKey | undefined {
  if (!value || typeof value !== 'object') return undefined
  const key = value as { x?: unknown; y?: unknown }
  if (typeof key.x !== 'string' || typeof key.y !== 'string') return undefined
  return { x: key.x, y: key.y }
}

export function toAccount(uid: string, doc: Record<string, unknown> | null): Account | null {
  if (!doc) return null
  return {
    uid,
    handle: text(doc.handle),
    name: text(doc.name),
    photoUrl: text(doc.photoUrl),
    encPub: publicKey(doc.encPub),
    sigPub: publicKey(doc.sigPub),
  }
}

function toConversation(id: string, doc: Record<string, unknown>): Conversation {
  return {
    id,
    members: Array.isArray(doc.members) ? doc.members.filter((m): m is string => typeof m === 'string') : [],
    state: doc.state === 'closed' ? 'closed' : 'open',
    closedAt: num(doc.closedAt),
    createdAt: num(doc.createdAt),
    lastAt: num(doc.lastAt),
    lastFrom: text(doc.lastFrom),
  }
}

function toMessageRow(doc: Record<string, unknown>): MessageRow {
  const blob = (value: unknown): Sealed | undefined => {
    if (!value || typeof value !== 'object') return undefined
    const sealed = value as { iv?: unknown; ct?: unknown }
    if (typeof sealed.iv !== 'string' || typeof sealed.ct !== 'string') return undefined
    return { iv: sealed.iv, ct: sealed.ct }
  }
  return {
    id: text(doc.id),
    members: Array.isArray(doc.members) ? doc.members.filter((m): m is string => typeof m === 'string') : [],
    from: text(doc.from),
    at: num(doc.at),
    sig: text(doc.sig),
    editedAt: num(doc.editedAt),
    peer: blob(doc.peer),
    self: blob(doc.self),
  }
}

export function peerUidOf(uid: string, members: string[]): string {
  return members.find((member) => member !== uid) ?? ''
}

export async function loadAccount(uid: string): Promise<Account | null> {
  return toAccount(uid, await getPathDoc(`accounts/${uid}`))
}

export async function loadVault(uid: string) {
  return getPathDoc(`users/${uid}/pchat_identity/_default`)
}

export async function saveVault(uid: string, vault: Record<string, unknown>) {
  await setPathDoc(`users/${uid}/pchat_identity/_default`, vault)
}

export async function publishKeys(uid: string, account: Account, identity: Identity) {
  await setPathDoc(`accounts/${uid}`, {
    handle: account.handle,
    name: account.name,
    photoUrl: account.photoUrl ?? '',
    encPub: identity.encPub,
    sigPub: identity.sigPub,
    updatedAt: Date.now(),
  })
}

/** Publishes the profile picture (a data URL) on the public account record. */
export async function saveAccountPhoto(uid: string, account: Account, photoUrl: string) {
  await setPathDoc(`accounts/${uid}`, {
    handle: account.handle,
    name: account.name,
    photoUrl,
    ...(account.encPub ? { encPub: account.encPub } : {}),
    ...(account.sigPub ? { sigPub: account.sigPub } : {}),
    updatedAt: Date.now(),
  })
}

export async function loadLocal(uid: string): Promise<LocalPchat> {
  const [pins, blocks, reads, hidden] = await Promise.all([
    listPathDocs(`users/${uid}/pchat_peers`).catch(() => []),
    listPathDocs(`users/${uid}/blocks`).catch(() => []),
    listPathDocs(`users/${uid}/pchat_reads`).catch(() => []),
    listPathDocs(`users/${uid}/pchat_threads`).catch(() => []),
  ])

  const pinMap: Record<string, Pin[]> = {}
  for (const doc of pins) {
    const accepted = Array.isArray(doc.accepted) ? doc.accepted : []
    pinMap[text(doc.id)] = accepted
      .map((entry) => {
        const pin = entry as { encPub?: unknown; sigPub?: unknown; acceptedAt?: unknown }
        const encPub = publicKey(pin.encPub)
        const sigPub = publicKey(pin.sigPub)
        if (!encPub || !sigPub) return null
        return { encPub, sigPub, acceptedAt: num(pin.acceptedAt) }
      })
      .filter((entry): entry is Pin => entry !== null)
  }

  const readMap: Record<string, number> = {}
  for (const doc of reads) readMap[text(doc.id)] = num(doc.at)

  return {
    pins: pinMap,
    blocks: new Set(blocks.map((doc) => text(doc.id))),
    reads: readMap,
    hidden: new Set(hidden.filter((doc) => doc.hidden !== false).map((doc) => text(doc.id))),
  }
}

export async function savePins(uid: string, peerUid: string, accepted: Pin[]) {
  await setPathDoc(`users/${uid}/pchat_peers/${peerUid}`, { accepted, updatedAt: Date.now() })
}

export async function listConversations(uid: string): Promise<Conversation[]> {
  const base = {
    from: [{ collectionId: 'pchat_conversations' }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'members' },
        op: 'ARRAY_CONTAINS',
        value: { stringValue: uid },
      },
    },
    limit: 50,
  }

  let rows: Record<string, unknown>[]
  try {
    rows = await runQuery('', {
      ...base,
      orderBy: [{ field: { fieldPath: 'lastAt' }, direction: 'DESCENDING' }],
    })
  } catch (error) {
    // The composite index may still be building; sort locally instead.
    if ((error as PathError).status !== 400) throw error
    rows = await runQuery('', base)
  }

  return rows
    .map((row) => toConversation(text(row.id), row))
    .filter((conversation) => conversation.members.length === 2)
    .sort((a, b) => b.lastAt - a.lastAt)
}

export async function loadConversation(id: string): Promise<Conversation | null> {
  // Rules read resource.data.members, so a missing document answers 403.
  const doc = await getPathDoc(`pchat_conversations/${id}`).catch(() => null)
  return doc ? toConversation(id, doc) : null
}

export function conversationFields(conversation: Conversation, changes: Partial<Conversation> = {}) {
  return {
    members: conversation.members,
    state: changes.state ?? conversation.state,
    closedAt: Number(changes.closedAt ?? conversation.closedAt) || 0,
    createdAt: Number(conversation.createdAt) || 0,
    lastAt: Number(changes.lastAt ?? conversation.lastAt) || 0,
    lastFrom: changes.lastFrom ?? conversation.lastFrom ?? '',
  }
}

export async function saveConversation(conversation: Conversation, changes: Partial<Conversation> = {}) {
  await setPathDoc(`pchat_conversations/${conversation.id}`, conversationFields(conversation, changes))
}

export async function createConversation(id: string, members: [string, string]) {
  const now = Date.now()
  await createPathDoc(`pchat_conversations/${id}`, {
    members,
    state: 'open',
    closedAt: 0,
    createdAt: now,
    lastAt: now,
    lastFrom: '',
  })
}

export async function listRequests(uid: string): Promise<FriendRequest[]> {
  const docs = await listPathDocs(`users/${uid}/friend_requests`).catch(() => [])
  return docs.map((doc) => ({
    id: text(doc.id),
    from: text(doc.from) || text(doc.id),
    handle: text(doc.handle),
    name: text(doc.name),
    convId: text(doc.convId),
    createdAt: num(doc.createdAt),
  }))
}

export async function listSent(uid: string): Promise<SentRequest[]> {
  const docs = await listPathDocs(`users/${uid}/friend_requests_sent`).catch(() => [])
  return docs.map((doc) => ({
    id: text(doc.id),
    handle: text(doc.handle),
    convId: text(doc.convId),
    createdAt: num(doc.createdAt),
  }))
}

export async function sendRequest(input: {
  from: Account
  to: Account
  convId: string
}): Promise<void> {
  const now = Date.now()
  await setPathDoc(`users/${input.from.uid}/friend_requests_sent/${input.to.uid}`, {
    handle: input.to.handle,
    convId: input.convId,
    createdAt: now,
  })

  const created = await createPathDoc(`users/${input.to.uid}/friend_requests/${input.from.uid}`, {
    from: input.from.uid,
    to: input.to.uid,
    handle: input.from.handle,
    name: input.from.name,
    convId: input.convId,
    status: 'pending',
    createdAt: now,
  })

  if (!created.ok) {
    throw new Error(created.exists ? 'You already have a request waiting with them.' : 'Could not send the request.')
  }
}

export async function acceptRequest(input: { uid: string; from: string; convId: string }) {
  const now = Date.now()
  // The accepter's half of consent has to exist before the chatspace does.
  await setPathDoc(`users/${input.uid}/pchat_accepts/${input.convId}`, { peer: input.from, acceptedAt: now })

  const existing = await loadConversation(input.convId)
  if (existing) {
    if (existing.state !== 'open') await saveConversation(existing, { state: 'open' })
  } else {
    await createConversation(input.convId, [input.from, input.uid])
  }

  await deletePathDoc(`users/${input.uid}/friend_requests/${input.from}`).catch(() => {})
  await deletePathDoc(`users/${input.uid}/friend_requests_sent/${input.from}`).catch(() => {})
}

export async function declineRequest(uid: string, from: string) {
  await deletePathDoc(`users/${uid}/friend_requests/${from}`).catch(() => {})
  await deletePathDoc(`users/${uid}/friend_requests_sent/${from}`).catch(() => {})
}

export async function cancelRequest(uid: string, to: string) {
  await deletePathDoc(`users/${uid}/friend_requests_sent/${to}`).catch(() => {})
}

export async function blockPeer(uid: string, conversation: Conversation | null, peerUid: string) {
  await setPathDoc(`users/${uid}/blocks/${peerUid}`, { at: Date.now() })
  if (conversation && conversation.state === 'open') {
    await saveConversation(conversation, { state: 'closed', closedAt: Date.now() })
  }
  await deletePathDoc(`users/${uid}/friend_requests/${peerUid}`).catch(() => {})
  await deletePathDoc(`users/${uid}/friend_requests_sent/${peerUid}`).catch(() => {})
}

export async function unblockPeer(uid: string, peerUid: string) {
  await deletePathDoc(`users/${uid}/blocks/${peerUid}`)
}

export async function hideThread(uid: string, convId: string) {
  await setPathDoc(`users/${uid}/pchat_threads/${convId}`, { hidden: true, updatedAt: Date.now() })
}

export async function markRead(uid: string, convId: string, at: number) {
  await setPathDoc(`users/${uid}/pchat_reads/${convId}`, { at, updatedAt: Date.now() }).catch(() => {})
}

export async function loadMessages(uid: string, convId: string, since: number): Promise<MessageRow[]> {
  const base = {
    from: [{ collectionId: 'messages' }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'members' },
        op: 'ARRAY_CONTAINS',
        value: { stringValue: uid },
      },
    },
    limit: 300,
  }

  let rows: Record<string, unknown>[]
  try {
    rows = await runQuery(`pchat_conversations/${convId}`, {
      ...base,
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            base.where,
            {
              fieldFilter: {
                field: { fieldPath: 'at' },
                op: 'GREATER_THAN',
                value: { integerValue: String(since) },
              },
            },
          ],
        },
      },
      orderBy: [{ field: { fieldPath: 'at' }, direction: 'ASCENDING' }],
    })
  } catch (error) {
    if ((error as PathError).status !== 400) throw error
    rows = await runQuery(`pchat_conversations/${convId}`, base)
  }

  return rows
    .map(toMessageRow)
    .filter((row) => row.at > since)
    .sort((a, b) => a.at - b.at)
}

export type Decrypted = { text: string; verified: boolean }

/**
 * The shared secret is always my private key against my counterpart's public
 * key. The HKDF target is the member the message was encrypted for: them when
 * I wrote it, me when they did.
 */
export async function decryptMessage(input: {
  uid: string
  identity: Identity
  convId: string
  row: MessageRow
  accounts: Record<string, Account>
  pins: Record<string, Pin[]>
  loadAccount: (uid: string) => Promise<Account | null>
}): Promise<Decrypted | null> {
  const { uid, identity, convId, row, pins } = input
  const writerIsMe = row.from === uid
  const peerUid = peerUidOf(uid, row.members)
  if (!peerUid) return null

  const peerAccount = input.accounts[peerUid] ?? (await input.loadAccount(peerUid))
  if (!peerAccount?.encPub || !peerAccount.sigPub) return null

  const mine = { uid, encPub: identity.encPub, sigPub: identity.sigPub }
  const peer = { uid: peerUid, encPub: peerAccount.encPub, sigPub: peerAccount.sigPub }
  const writer = writerIsMe ? mine : peer
  const recipient = writerIsMe ? peer : mine

  const key = await conversationKey(
    identity.encPrivate,
    peerAccount.encPub,
    convId,
    writerIsMe ? peerUid : uid,
  )

  let text = ''
  for (const blob of [writerIsMe ? row.self : row.peer, row.peer, row.self]) {
    if (!blob) continue
    try {
      text = await openBlob(key, convId, row.from, row.at, blob)
      break
    } catch {
      // try the other copy
    }
  }

  let verified = await verifyPayload(
    writer.sigPub,
    row.sig,
    signaturePayload(convId, row.from, row.id, row.at, recipient, writer, row.editedAt),
  )

  if (!writerIsMe) {
    const pinned = (pins[writer.uid] ?? []).some((entry) => sameKey(entry.sigPub, writer.sigPub))
    verified = verified && pinned
  }

  return { text, verified }
}

/**
 * Rewrites the body of a message the caller wrote. The author, timestamp and
 * document id stay put, so the thread keeps its shape; only the two sealed
 * copies, the signature and the edited stamp change.
 */
export async function editMessage(input: {
  uid: string
  identity: Identity
  conversation: Conversation
  peer: Account
  message: MessageRow
  text: string
}): Promise<number> {
  const { uid, identity, conversation, peer, message } = input
  const convId = conversation.id
  const editedAt = Date.now()

  const key = await conversationKey(identity.encPrivate, peer.encPub!, convId, peer.uid)
  const mine = { uid, encPub: identity.encPub, sigPub: identity.sigPub }
  const peerIdentity = { uid: peer.uid, encPub: peer.encPub!, sigPub: peer.sigPub! }

  const [peerBlob, selfBlob] = await Promise.all([
    sealBlob(key, convId, uid, message.at, input.text),
    sealBlob(key, convId, uid, message.at, input.text),
  ])

  const sig = await signPayload(
    identity.sigPrivate,
    signaturePayload(convId, uid, message.id, message.at, peerIdentity, mine, editedAt),
  )

  await setPathDoc(`pchat_conversations/${convId}/messages/${message.id}`, {
    members: conversation.members,
    from: uid,
    at: message.at,
    sig,
    peer: peerBlob,
    self: selfBlob,
    editedAt,
  })

  return editedAt
}

/** Removes a message the caller wrote from the shared chatspace (rules: sender only). */
export async function deleteMessage(convId: string, messageId: string) {
  await deletePathDoc(`pchat_conversations/${convId}/messages/${messageId}`)
}

export async function sendMessage(input: {
  uid: string
  identity: Identity
  conversation: Conversation
  peer: Account
  text: string
}): Promise<{ id: string; at: number }> {
  const { uid, identity, conversation, peer } = input
  const at = Date.now()
  const id = `${String(at).padStart(13, '0')}_${Math.random().toString(36).slice(2, 8)}`
  const convId = conversation.id

  const key = await conversationKey(identity.encPrivate, peer.encPub!, convId, peer.uid)
  const mine = { uid, encPub: identity.encPub, sigPub: identity.sigPub }
  const peerIdentity = { uid: peer.uid, encPub: peer.encPub!, sigPub: peer.sigPub! }

  const [peerBlob, selfBlob] = await Promise.all([
    sealBlob(key, convId, uid, at, input.text),
    sealBlob(key, convId, uid, at, input.text),
  ])

  const sig = await signPayload(
    identity.sigPrivate,
    signaturePayload(convId, uid, id, at, peerIdentity, mine),
  )

  await createPathDoc(`pchat_conversations/${convId}/messages/${id}`, {
    members: conversation.members,
    from: uid,
    at,
    sig,
    peer: peerBlob,
    self: selfBlob,
  })

  await saveConversation(conversation, { lastAt: at, lastFrom: uid })
  return { id, at }
}
