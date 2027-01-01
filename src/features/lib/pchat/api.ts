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
} from '@/features/lib/pchat/crypto'
import type { FileAttachment } from '@/features/lib/pchat/files'
import { publishInboxEvent } from '@/features/lib/pchat/notify'
import { normalizeVmSignal, type VmSignal } from '@/features/lib/social/vm-invite'
import { normalizeChatInvite, type ChatInvite } from '@/features/lib/social/chat-invite'

export type Account = {
  uid: string
  handle: string
  name: string
  /** Data URL published with the account record so peers can show an avatar. */
  photoUrl?: string
  /** Short bio shown on the profile panel. */
  bio?: string
  encPub?: PublicKey
  sigPub?: PublicKey
  /** Rich activity opt-in, shown to friends. Default off. */
  shareActivity?: boolean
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
    bio: text(doc.bio),
    encPub: publicKey(doc.encPub),
    sigPub: publicKey(doc.sigPub),
    shareActivity: doc.shareActivity === true,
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

const ACCOUNT_CACHE_TTL_MS = 5 * 60_000
const ACCOUNT_CACHE_MAX = 200

const accountCache = new Map<string, { account: Account | null; at: number }>()
const accountRequests = new Map<string, Promise<Account | null>>()

/** Drops a cached account after this tab creates or changes it. */
export function invalidateAccount(uid: string) {
  if (uid) accountCache.delete(uid)
}

/** Stores an account value this tab just read or wrote. */
export function cacheAccount(uid: string, account: Account | null) {
  if (!uid) return
  accountCache.delete(uid)
  accountCache.set(uid, { account, at: Date.now() })
  while (accountCache.size > ACCOUNT_CACHE_MAX) {
    const oldest = accountCache.keys().next().value
    if (typeof oldest !== 'string') break
    accountCache.delete(oldest)
  }
}

async function fetchAccount(uid: string): Promise<Account | null> {
  const account = toAccount(uid, await getPathDoc(`accounts/${uid}`))
  cacheAccount(uid, account)
  return account
}

export async function loadAccount(uid: string, options?: { fresh?: boolean }): Promise<Account | null> {
  if (!uid) return null
  if (!options?.fresh) {
    const cached = accountCache.get(uid)
    if (cached && Date.now() - cached.at < ACCOUNT_CACHE_TTL_MS) return cached.account
    const pending = accountRequests.get(uid)
    if (pending) return pending
  }

  const request = fetchAccount(uid)
  accountRequests.set(uid, request)
  try {
    return await request
  } finally {
    if (accountRequests.get(uid) === request) accountRequests.delete(uid)
  }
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
    bio: account.bio ?? '',
    encPub: identity.encPub,
    sigPub: identity.sigPub,
    shareActivity: account.shareActivity === true,
    updatedAt: Date.now(),
  })
  cacheAccount(uid, { ...account, encPub: identity.encPub, sigPub: identity.sigPub })
}

/** Publishes the profile picture (a data URL) on the public account record. */
export async function saveAccountPhoto(uid: string, account: Account, photoUrl: string) {
  await setPathDoc(`accounts/${uid}`, {
    handle: account.handle,
    name: account.name,
    photoUrl,
    bio: account.bio ?? '',
    ...(account.encPub ? { encPub: account.encPub } : {}),
    ...(account.sigPub ? { sigPub: account.sigPub } : {}),
    shareActivity: account.shareActivity === true,
    updatedAt: Date.now(),
  })
  cacheAccount(uid, { ...account, photoUrl })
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
  const created = await createPathDoc(`pchat_conversations/${id}`, {
    members,
    state: 'open',
    closedAt: 0,
    createdAt: now,
    lastAt: now,
    lastFrom: '',
  })
  if (!created.ok) {
    throw new Error(created.exists ? 'That chat already exists.' : 'Could not open the chat.')
  }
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

export type Decrypted = { text: string; file?: FileAttachment; invite?: ChatInvite; vmSignal?: VmSignal; verified: boolean }

function normalizeFile(value: unknown): FileAttachment | undefined {
  if (!value || typeof value !== 'object') return undefined
  const file = value as Record<string, unknown>
  if (typeof file.id !== 'string' || !file.id) return undefined
  if (typeof file.name !== 'string') return undefined
  if (typeof file.size !== 'number' || !Number.isFinite(file.size) || file.size < 0) return undefined
  if (typeof file.type !== 'string') return undefined
  if (typeof file.key !== 'string' || !file.key) return undefined
  if (typeof file.iv !== 'string' || !file.iv) return undefined
  return {
    id: file.id,
    name: file.name,
    size: file.size,
    type: file.type,
    key: file.key,
    iv: file.iv,
  }
}

/** Text-only messages stay plain strings; files, invites and VM signals use a small JSON envelope. */
function encodeBody(text: string, file?: FileAttachment, invite?: ChatInvite, vmSignal?: VmSignal): string {
  if (!file && !invite && !vmSignal) return text
  return JSON.stringify({
    __pchat: 2,
    text,
    ...(file ? { file } : {}),
    ...(invite ? { invite } : {}),
    ...(vmSignal ? { vmSignal } : {}),
  })
}

function decodeBody(raw: string): { text: string; file?: FileAttachment; invite?: ChatInvite; vmSignal?: VmSignal } {
  if (!raw.startsWith('{')) return { text: raw }
  try {
    const parsed = JSON.parse(raw) as { __pchat?: unknown; text?: unknown; file?: unknown; invite?: unknown; vmSignal?: unknown }
    if (parsed && parsed.__pchat === 2) {
      const file = normalizeFile(parsed.file)
      const invite = normalizeChatInvite(parsed.invite)
      const vmSignal = normalizeVmSignal(parsed.vmSignal)
      return {
        text: typeof parsed.text === 'string' ? parsed.text : '',
        ...(file ? { file } : {}),
        ...(invite ? { invite } : {}),
        ...(vmSignal ? { vmSignal } : {}),
      }
    }
  } catch {
    // Not our envelope; keep the original text.
  }
  return { text: raw }
}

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

  let raw = ''
  for (const blob of [writerIsMe ? row.self : row.peer, row.peer, row.self]) {
    if (!blob) continue
    try {
      raw = await openBlob(key, convId, row.from, row.at, blob)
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

  return { ...decodeBody(raw), verified }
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
  file?: FileAttachment
  invite?: ChatInvite
  vmSignal?: VmSignal
}): Promise<number> {
  const { uid, identity, conversation, peer, message } = input
  const convId = conversation.id
  const editedAt = Date.now()
  const body = encodeBody(input.text, input.file, input.invite, input.vmSignal)

  const key = await conversationKey(identity.encPrivate, peer.encPub!, convId, peer.uid)
  const mine = { uid, encPub: identity.encPub, sigPub: identity.sigPub }
  const peerIdentity = { uid: peer.uid, encPub: peer.encPub!, sigPub: peer.sigPub! }

  const [peerBlob, selfBlob] = await Promise.all([
    sealBlob(key, convId, uid, message.at, body),
    sealBlob(key, convId, uid, message.at, body),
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
  file?: FileAttachment
  invite?: ChatInvite
  vmSignal?: VmSignal
  silent?: boolean
}): Promise<{ id: string; at: number }> {
  const { uid, identity, conversation, peer } = input
  const at = Date.now()
  const id = `${String(at).padStart(13, '0')}_${Math.random().toString(36).slice(2, 8)}`
  const convId = conversation.id
  const body = encodeBody(input.text, input.file, input.invite, input.vmSignal)

  const key = await conversationKey(identity.encPrivate, peer.encPub!, convId, peer.uid)
  const mine = { uid, encPub: identity.encPub, sigPub: identity.sigPub }
  const peerIdentity = { uid: peer.uid, encPub: peer.encPub!, sigPub: peer.sigPub! }

  const [peerBlob, selfBlob] = await Promise.all([
    sealBlob(key, convId, uid, at, body),
    sealBlob(key, convId, uid, at, body),
  ])

  const sig = await signPayload(
    identity.sigPrivate,
    signaturePayload(convId, uid, id, at, peerIdentity, mine),
  )

  const created = await createPathDoc(`pchat_conversations/${convId}/messages/${id}`, {
    members: conversation.members,
    from: uid,
    at,
    sig,
    peer: peerBlob,
    self: selfBlob,
  })
  if (!created.ok) {
    if (created.exists) throw new Error('That message already exists.')
    if (created.status === 403) {
      throw new Error('This chat cannot send right now. Check that direct messages are on for both of you.')
    }
    throw new Error('You cannot send in this chat.')
  }

  if (!input.silent) {
    await saveConversation(conversation, { lastAt: at, lastFrom: uid })
    await publishInboxEvent(peer.uid, convId, uid, at).catch(() => {})
  }
  return { id, at }
}
