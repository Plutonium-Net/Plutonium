/**
 * Friends graph and direct-message setup.
 *
 * Friendship is two edge documents:
 *   users/A/friends/B  and  users/B/friends/A
 * Both must exist before the app treats the pair as friends. Requests use the
 * existing friend_requests inbox and friend_requests_sent halves so old
 * pending pChat requests keep working.
 */

import {
  createPathDoc,
  deletePathDoc,
  getPathDoc,
  listPathDocs,
  loadProfilePhoto,
  runQuery,
  setPathDoc,
} from '@/lib/cloud-store'
import {
  cacheAccount,
  createConversation,
  loadAccount,
  loadConversation,
  listConversations,
  saveAccountPhoto,
  saveConversation,
  type Account,
  type Conversation,
} from '@/features/lib/pchat/api'

export const HANDLE_RE = /^[a-z0-9_.]{3,20}$/
export const BIO_MAX = 160

export type Friend = {
  uid: string
  handle: string
  name: string
  photoUrl: string
  bio: string
  since: number
  legacyConvId?: string
}

export type FriendRequest = {
  id: string
  from: string
  handle: string
  name: string
  photoUrl: string
  convId?: string
  createdAt: number
}

export type SentRequest = {
  id: string
  handle: string
  convId?: string
  createdAt: number
}

export type SocialSettings = {
  /** When true, nobody can send in a DM that includes this account. */
  dmsOff: boolean
}

export type DirectoryUser = {
  uid: string
  handle: string
  name: string
  photoUrl: string
  bio: string
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const num = (value: unknown) => (typeof value === 'number' ? value : 0)

function edgeOf(doc: Record<string, unknown>): { uid: string; since: number; legacyConvId?: string } {
  return {
    uid: text(doc.id),
    since: num(doc.since),
    legacyConvId: typeof doc.legacyConvId === 'string' && doc.legacyConvId ? doc.legacyConvId : undefined,
  }
}

/* -------------------------------------------------------------- account */

/** Copies the profile photo onto the public account record when it changed. */
export async function syncOwnAccount(account: Account): Promise<Account> {
  const photo = await loadProfilePhoto().catch(() => '')
  if (!photo || photo === account.photoUrl) return account
  await saveAccountPhoto(account.uid, account, photo).catch(() => {})
  return { ...account, photoUrl: photo }
}

/* ------------------------------------------------------------- directory */

function directoryRecord(account: Account, listed: boolean) {
  return {
    handle: account.handle,
    name: account.name,
    photoUrl: account.photoUrl ?? '',
    bio: account.bio ?? '',
    listed,
    updatedAt: Date.now(),
  }
}

/**
 * Creates the public directory entry when it is missing (listed by default)
 * and refreshes its profile fields. The listed choice is always kept.
 */
export async function ensureDirectoryEntry(account: Account): Promise<boolean> {
  const existing = await getPathDoc(`directory/${account.uid}`).catch(() => null)
  if (!existing) {
    const created = await createPathDoc(`directory/${account.uid}`, directoryRecord(account, true)).catch(() => ({
      ok: false as const,
      exists: false,
    }))
    if (created.ok) {
      invalidateDirectoryCache()
      return true
    }
    const again = await getPathDoc(`directory/${account.uid}`).catch(() => null)
    if (!again) return true
    return again.listed !== false
  }

  const listed = existing.listed !== false
  const unchanged =
    text(existing.handle) === account.handle &&
    text(existing.name) === account.name &&
    text(existing.photoUrl) === (account.photoUrl ?? '') &&
    text(existing.bio) === (account.bio ?? '') &&
    existing.listed === listed
  if (!unchanged) {
    await setPathDoc(`directory/${account.uid}`, directoryRecord(account, listed)).catch(() => {})
    invalidateDirectoryCache()
  }
  return listed
}

/** Hides or shows this account in the public user list. */
export async function setDirectoryListed(account: Account, listed: boolean): Promise<void> {
  const latest = (await loadAccount(account.uid).catch(() => null)) ?? account
  await setPathDoc(`directory/${account.uid}`, directoryRecord(latest, listed))
  invalidateDirectoryCache()
}

/** Saves the owner's bio on both profile records and refreshes the directory copy. */
export async function saveAccountBio(uid: string, rawBio: string): Promise<Account> {
  const bio = rawBio.trim()
  if (bio.length > BIO_MAX) throw new Error(`Bios can be up to ${BIO_MAX} characters.`)
  const current = await loadAccount(uid)
  if (!current) throw new Error('Claim a handle first.')
  const next = { ...current, bio }
  await setPathDoc(`accounts/${uid}`, {
    handle: next.handle,
    name: next.name,
    photoUrl: next.photoUrl ?? '',
    bio,
    ...(next.encPub ? { encPub: next.encPub } : {}),
    ...(next.sigPub ? { sigPub: next.sigPub } : {}),
    shareActivity: next.shareActivity === true,
    updatedAt: Date.now(),
  })
  cacheAccount(uid, next)
  const directory = await getPathDoc(`directory/${uid}`).catch(() => null)
  if (directory) {
    await setPathDoc(`directory/${uid}`, directoryRecord(next, directory.listed !== false)).catch(() => {})
    invalidateDirectoryCache()
  } else {
    await ensureDirectoryEntry(next).catch(() => {})
  }
  return next
}

/* The public list is the same for every member, so keep one copy per tab. */
const DIRECTORY_CACHE_TTL_MS = 5 * 60_000
const DIRECTORY_CACHE_KEY = 'plu_directory_cache_v1'

type DirectoryCache = { at: number; users: DirectoryUser[] }

let directoryCache: DirectoryCache | null = null
let directoryRequest: Promise<DirectoryUser[] | null> | null = null

function readDirectoryCache(): DirectoryCache | null {
  if (directoryCache) return directoryCache
  try {
    const raw = localStorage.getItem(DIRECTORY_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { at?: unknown; users?: unknown }
    if (typeof parsed?.at !== 'number' || !Array.isArray(parsed.users)) return null
    const users = parsed.users
      .map((value) => {
        const row = (value ?? {}) as Record<string, unknown>
        return {
          uid: text(row.uid),
          handle: text(row.handle),
          name: text(row.name),
          photoUrl: text(row.photoUrl),
          bio: text(row.bio),
        }
      })
      .filter((row) => row.uid && row.handle)
    directoryCache = { at: parsed.at, users }
    return directoryCache
  } catch {
    return null
  }
}

function writeDirectoryCache(users: DirectoryUser[]) {
  directoryCache = { at: Date.now(), users }
  try {
    localStorage.setItem(DIRECTORY_CACHE_KEY, JSON.stringify(directoryCache))
  } catch {
  }
}

/** Drops the cached public user list after this tab changes its own entry. */
export function invalidateDirectoryCache() {
  directoryCache = null
  try {
    localStorage.removeItem(DIRECTORY_CACHE_KEY)
  } catch {
  }
}

async function fetchDirectory(): Promise<DirectoryUser[] | null> {
  try {
    const rows = await runQuery('', {
      from: [{ collectionId: 'directory' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'listed' },
          op: 'EQUAL',
          value: { booleanValue: true },
        },
      },
      limit: 200,
    })
    const users = rows
      .map((row) => ({
        uid: text(row.id),
        handle: text(row.handle),
        name: text(row.name),
        photoUrl: text(row.photoUrl),
        bio: text(row.bio),
      }))
      .filter((row) => row.uid && row.handle)
    writeDirectoryCache(users)
    return users
  } catch {
    return null
  }
}

/** Loads every account that chose to appear in the public user list. */
export async function listDirectory(selfUid: string, options?: { fresh?: boolean }): Promise<DirectoryUser[]> {
  const cached = options?.fresh ? null : readDirectoryCache()
  let users: DirectoryUser[] | null = cached && Date.now() - cached.at < DIRECTORY_CACHE_TTL_MS ? cached.users : null

  if (!users) {
    if (!directoryRequest || options?.fresh) directoryRequest = fetchDirectory()
    const request = directoryRequest
    const fresh = await request.finally(() => {
      if (directoryRequest === request) directoryRequest = null
    })
    // Keep serving the old list when the network fails.
    users = fresh ?? cached?.users ?? []
  }

  return users
    .filter((row) => row.uid !== selfUid)
    .sort((a, b) => (a.name || a.handle).localeCompare(b.name || b.handle))
}

export async function setShareActivity(account: Account, shareActivity: boolean): Promise<Account> {
  const latest = (await loadAccount(account.uid).catch(() => null)) ?? account
  const next = { ...latest, shareActivity }
  await setPathDoc(`accounts/${account.uid}`, {
    handle: next.handle,
    name: next.name,
    photoUrl: next.photoUrl ?? '',
    bio: next.bio ?? '',
    ...(next.encPub ? { encPub: next.encPub } : {}),
    ...(next.sigPub ? { sigPub: next.sigPub } : {}),
    shareActivity,
    updatedAt: Date.now(),
  })
  cacheAccount(account.uid, next)
  return next
}

/* -------------------------------------------------------------- settings */

export async function loadSettings(uid: string): Promise<SocialSettings> {
  const doc = await getPathDoc(`users/${uid}/social_settings/_default`).catch(() => null)
  return { dmsOff: doc?.dmsOff === true }
}

export async function saveSettings(uid: string, settings: SocialSettings): Promise<void> {
  await setPathDoc(`users/${uid}/social_settings/_default`, {
    dmsOff: settings.dmsOff,
    updatedAt: Date.now(),
  })
}

/* --------------------------------------------------------------- handles */

export async function lookupHandle(raw: string, selfUid: string): Promise<Account> {
  const handle = raw.trim().replace(/^@+/, '').toLowerCase()
  if (!HANDLE_RE.test(handle)) {
    throw new Error('Handles are 3–20 characters: a–z, 0–9, underscore and dot.')
  }

  const reference = await getPathDoc(`handles/${handle}`)
  if (!reference || typeof reference.uid !== 'string') throw new Error(`Nobody is using @${handle}.`)
  if (reference.uid === selfUid) throw new Error('That is your own handle.')

  const account = await loadAccount(reference.uid)
  if (!account) throw new Error('That handle has no account.')
  return account
}

/* --------------------------------------------------------------- friends */

/** Loads mutual friend UIDs only, without reading account profiles. */
export async function listFriendUids(uid: string): Promise<string[]> {
  const edges = await listPathDocs(`users/${uid}/friends`).catch(() => [])
  const rows = await Promise.all(
    edges.map(async (raw) => {
      const edge = edgeOf(raw)
      if (!edge.uid || edge.uid === uid) return ''
      const reciprocal = await getPathDoc(`users/${edge.uid}/friends/${uid}`).catch(() => null)
      return reciprocal ? edge.uid : ''
    }),
  )
  return [...new Set(rows.filter(Boolean))]
}

/** Loads mutual friendships only: own edge + the other person's edge. */
export async function listFriends(uid: string): Promise<Friend[]> {
  const edges = await listPathDocs(`users/${uid}/friends`).catch(() => [])
  const friends = await Promise.all(
    edges.map(async (raw): Promise<Friend | null> => {
      const edge = edgeOf(raw)
      if (!edge.uid || edge.uid === uid) return null

      // The reciprocal edge is readable only when it names us.
      const reciprocal = await getPathDoc(`users/${edge.uid}/friends/${uid}`).catch(() => null)
      if (!reciprocal) return null

      const account = await loadAccount(edge.uid).catch(() => null)
      if (!account) return null

      return {
        uid: edge.uid,
        handle: account.handle,
        name: account.name,
        photoUrl: account.photoUrl ?? '',
        bio: account.bio ?? '',
        since: edge.since,
        legacyConvId: edge.legacyConvId,
      }
    }),
  )

  return friends
    .filter((friend): friend is Friend => friend !== null)
    .sort((a, b) => (a.name || a.handle).localeCompare(b.name || b.handle))
}

export async function listIncoming(uid: string): Promise<FriendRequest[]> {
  const docs = await listPathDocs(`users/${uid}/friend_requests`).catch(() => [])
  const rows = await Promise.all(
    docs
      .filter((doc) => text(doc.status) !== 'answered')
      .map(async (doc): Promise<FriendRequest | null> => {
        const from = text(doc.from) || text(doc.id)
        if (!from) return null
        const account = await loadAccount(from).catch(() => null)
        return {
          id: from,
          from,
          handle: account?.handle || text(doc.handle),
          name: account?.name || text(doc.name),
          photoUrl: account?.photoUrl || text(doc.photoUrl),
          convId: text(doc.convId) || undefined,
          createdAt: num(doc.createdAt),
        }
      }),
  )
  return rows
    .filter((row): row is FriendRequest => row !== null)
    .sort((a, b) => b.createdAt - a.createdAt)
}

export async function listSent(uid: string): Promise<SentRequest[]> {
  const docs = await listPathDocs(`users/${uid}/friend_requests_sent`).catch(() => [])
  return docs
    .map((doc) => ({
      id: text(doc.id),
      handle: text(doc.handle),
      convId: text(doc.convId) || undefined,
      createdAt: num(doc.createdAt),
    }))
    .filter((row) => row.id)
    .sort((a, b) => b.createdAt - a.createdAt)
}

export async function sendFriendRequest(input: {
  from: Account
  to: Account
  convId: string
}): Promise<void> {
  const now = Date.now()

  const sent = await createPathDoc(`users/${input.from.uid}/friend_requests_sent/${input.to.uid}`, {
    handle: input.to.handle,
    convId: input.convId,
    createdAt: now,
  })
  if (!sent.ok) {
    throw new Error(sent.exists ? 'You already have a request waiting with them.' : 'Could not send the request.')
  }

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
    await deletePathDoc(`users/${input.from.uid}/friend_requests_sent/${input.to.uid}`).catch(() => {})
    throw new Error(created.exists ? 'You already have a request waiting with them.' : 'Could not send the request.')
  }
}

/** Accepts a request: adds both friend edges, opens the DM, clears the request. */
export async function acceptFriendRequest(uid: string, request: FriendRequest): Promise<string> {
  const now = Date.now()
  const from = request.from
  const convId = request.convId || crypto.randomUUID()

  // Our half first: the cross-write rule checks that it exists.
  const own = await createPathDoc(`users/${uid}/friends/${from}`, { since: now })
  if (!own.ok && own.exists) {
    // Already friends on our side; keep going so a stale request can be cleared.
  }

  // The requester's half. The rule also checks their own sent request. It may
  // already exist if they migrated an old chatspace first.
  const peerEdge = await getPathDoc(`users/${from}/friends/${uid}`).catch(() => null)
  if (!peerEdge) {
    const cross = await createPathDoc(`users/${from}/friends/${uid}`, { since: now })
    if (!cross.ok) {
      const again = await getPathDoc(`users/${from}/friends/${uid}`).catch(() => null)
      if (!again) throw new Error('Could not add this member.')
    }
  }

  let dmId = convId
  try {
    const existing = await loadConversation(convId).catch(() => null)
    if (!existing) {
      await createConversation(convId, [from, uid])
    } else if (existing.state !== 'open') {
      await saveConversation(existing, { state: 'open' })
    }
  } catch (error) {
    console.warn('[social] friend added, but the DM could not be opened:', error)
    dmId = ''
  }

  // The request documents are no longer needed once the edges exist.
  await deletePathDoc(`users/${uid}/friend_requests/${from}`).catch(() => {})
  await deletePathDoc(`users/${from}/friend_requests_sent/${uid}`).catch(() => {})
  return dmId
}

export async function declineFriendRequest(uid: string, from: string): Promise<void> {
  await deletePathDoc(`users/${uid}/friend_requests/${from}`).catch(() => {})
  await deletePathDoc(`users/${from}/friend_requests_sent/${uid}`).catch(() => {})
}

export async function cancelFriendRequest(uid: string, to: string): Promise<void> {
  await deletePathDoc(`users/${uid}/friend_requests_sent/${to}`).catch(() => {})
  await deletePathDoc(`users/${to}/friend_requests/${uid}`).catch(() => {})
}

async function closeOpenConversations(uid: string, peerUid: string): Promise<void> {
  const conversations = await listConversations(uid).catch(() => [] as Conversation[])
  const open = conversations.filter(
    (conv) => conv.state === 'open' && conv.members.includes(uid) && conv.members.includes(peerUid),
  )
  const now = Date.now()
  await Promise.all(
    open.map((conv) => saveConversation(conv, { state: 'closed', closedAt: now }).catch(() => {})),
  )
}

/** Removes both friend edges and closes any open DM with the person. */
export async function unfriend(uid: string, peerUid: string): Promise<void> {
  await closeOpenConversations(uid, peerUid)
  await Promise.all([
    deletePathDoc(`users/${uid}/friends/${peerUid}`).catch(() => {}),
    deletePathDoc(`users/${peerUid}/friends/${uid}`).catch(() => {}),
  ])
}

/** Blocking closes the DM, removes both friend edges, and clears requests. */
export async function blockFriend(uid: string, peerUid: string): Promise<void> {
  await setPathDoc(`users/${uid}/blocks/${peerUid}`, { at: Date.now() })
  await closeOpenConversations(uid, peerUid)
  await Promise.all([
    deletePathDoc(`users/${uid}/friends/${peerUid}`).catch(() => {}),
    deletePathDoc(`users/${peerUid}/friends/${uid}`).catch(() => {}),
    deletePathDoc(`users/${uid}/friend_requests/${peerUid}`).catch(() => {}),
    deletePathDoc(`users/${uid}/friend_requests_sent/${peerUid}`).catch(() => {}),
    declineFriendRequest(uid, peerUid),
    cancelFriendRequest(uid, peerUid),
  ])
}

/**
 * Turns an open legacy chatspace into a friend edge on this side. Both people
 * run this when they open chat, so the pair becomes mutual without a request.
 * Closed chatspaces keep history only and are not converted.
 */
export async function migrateLegacyConversations(
  uid: string,
  conversations: Conversation[],
): Promise<number> {
  const edges = await listPathDocs(`users/${uid}/friends`).catch(() => [])
  const known = new Set(edges.map((doc) => text(doc.id)))
  const now = Date.now()
  let created = 0

  for (const conv of conversations) {
    if (conv.state !== 'open') continue
    const peer = conv.members.find((member) => member !== uid)
    if (!peer || known.has(peer)) continue

    const result = await createPathDoc(`users/${uid}/friends/${peer}`, {
      since: now,
      legacyConvId: conv.id,
    }).catch(() => ({ ok: false as const, exists: false }))
    if (result.ok) created += 1
    known.add(peer)
  }

  return created
}

/* ---------------------------------------------------------- direct chat */

/** Returns the open DM with a friend, creating one when none is open. */
export async function ensureDirectConversation(uid: string, peerUid: string): Promise<string> {
  const conversations = await listConversations(uid).catch(() => [] as Conversation[])
  const open = conversations.find(
    (conv) => conv.state === 'open' && conv.members.includes(uid) && conv.members.includes(peerUid),
  )
  if (open) return open.id

  const id = crypto.randomUUID()
  await createConversation(id, [uid, peerUid])
  return id
}
