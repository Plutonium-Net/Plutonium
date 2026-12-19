/*
 * Firestore rules tests for the friends graph and pChat DMs.
 *
 * Run with: bun run test:rules
 * Needs Java 11+ on the machine (the Firestore emulator uses it).
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const rules = readFileSync(join(root, 'firebase', 'firestore.rules'), 'utf8')
const emulator = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080'
const [host, port] = emulator.split(':')

const testEnv = await initializeTestEnvironment({
  projectId: process.env.GCLOUD_PROJECT || 'demo-plutonium',
  firestore: { host, port: Number(port), rules },
})

const accounts = {
  'handles/alice': { uid: 'alice', createdAt: 1 },
  'handles/bob': { uid: 'bob', createdAt: 1 },
  'handles/carol': { uid: 'carol', createdAt: 1 },
  'accounts/alice': { handle: 'alice', name: 'Alice', updatedAt: 1 },
  'accounts/bob': { handle: 'bob', name: 'Bob', updatedAt: 1 },
  'accounts/carol': { handle: 'carol', name: 'Carol', updatedAt: 1 },
}

function db(uid) {
  if (!uid) return testEnv.unauthenticatedContext().firestore()
  return testEnv.authenticatedContext(uid).firestore()
}

const ref = (uid, path) => doc(db(uid), path)
const col = (uid, path) => collection(db(uid), path)

async function seed(docs) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const admin = context.firestore()
    for (const [path, data] of Object.entries({ ...accounts, ...docs })) {
      await setDoc(doc(admin, path), data)
    }
  })
}

async function reset(docs = {}) {
  await testEnv.clearFirestore()
  await seed(docs)
}

function conversation(id, a = 'alice', b = 'bob', extra = {}) {
  return {
    members: [a, b],
    state: 'open',
    closedAt: 0,
    createdAt: 1,
    lastAt: 1,
    lastFrom: '',
    ...extra,
  }
}

function message(from = 'alice', extra = {}) {
  return {
    members: ['alice', 'bob'],
    from,
    at: 10,
    sig: 'sig',
    peer: { iv: 'iv', ct: 'ct' },
    self: { iv: 'iv', ct: 'ct' },
    ...extra,
  }
}

const mutualEdges = {
  'users/alice/friends/bob': { since: 5 },
  'users/bob/friends/alice': { since: 5 },
}

function legacyConsent(convId, from = 'alice', to = 'bob') {
  return {
    [`users/${from}/friend_requests_sent/${to}`]: { handle: to, convId, createdAt: 1 },
    [`users/${to}/pchat_accepts/${convId}`]: { peer: from, acceptedAt: 1 },
  }
}

const tests = []
function test(name, fn) {
  tests.push({ name, fn })
}

/* ---------------------------------------------------------------- accounts */

test('account: owner can toggle shareActivity', async () => {
  await reset()
  await assertSucceeds(updateDoc(ref('alice', 'accounts/alice'), { shareActivity: true, updatedAt: 2 }))
})

test('account: handle change is denied and other users cannot write', async () => {
  await reset()
  await assertFails(updateDoc(ref('alice', 'accounts/alice'), { handle: 'other' }))
  await assertFails(updateDoc(ref('bob', 'accounts/alice'), { shareActivity: true }))
  await assertFails(setDoc(ref('alice', 'accounts/alice'), { handle: 'alice', name: 'Alice', shareActivity: 'yes', updatedAt: 2 }))
})

test('account: anonymous reads are denied', async () => {
  await reset()
  await assertFails(getDoc(ref(null, 'accounts/alice')))
})

test('account: owner can save a bio up to 160 chars', async () => {
  await reset()
  await assertSucceeds(setDoc(ref('alice', 'accounts/alice'), { handle: 'alice', name: 'Alice', bio: 'hello', updatedAt: 2 }))
  await assertSucceeds(setDoc(ref('alice', 'accounts/alice'), { handle: 'alice', name: 'Alice', bio: 'x'.repeat(160), updatedAt: 3 }))
  await assertFails(setDoc(ref('alice', 'accounts/alice'), { handle: 'alice', name: 'Alice', bio: 'x'.repeat(161), updatedAt: 4 }))
  await assertFails(setDoc(ref('alice', 'accounts/alice'), { handle: 'alice', name: 'Alice', bio: 7, updatedAt: 5 }))
})

test('account: signed-in users can read a bio, anonymous users cannot', async () => {
  await reset({ 'accounts/alice': { handle: 'alice', name: 'Alice', bio: 'hello', updatedAt: 1 } })
  await assertSucceeds(getDoc(ref('bob', 'accounts/alice')))
  await assertFails(getDoc(ref(null, 'accounts/alice')))
})

/* ------------------------------------------------------------- directory */

const directoryDocs = {
  'directory/alice': { handle: 'alice', name: 'Alice', photoUrl: '', listed: true, updatedAt: 1 },
  'directory/bob': { handle: 'bob', name: 'Bob', photoUrl: '', listed: false, updatedAt: 1 },
}

test('directory: signed-in users can list and read listed profiles only', async () => {
  await reset(directoryDocs)
  await assertSucceeds(getDoc(ref('carol', 'directory/alice')))
  await assertSucceeds(
    getDocs(query(col('carol', 'directory'), where('listed', '==', true))),
  )
  await assertFails(getDoc(ref('carol', 'directory/bob')))
  await assertFails(getDocs(col('carol', 'directory')))
  await assertSucceeds(getDoc(ref('bob', 'directory/bob')))
  await assertFails(getDoc(ref(null, 'directory/alice')))
  await assertFails(getDocs(query(col(null, 'directory'), where('listed', '==', true))))
})

test('directory: owner can hide or show self; others cannot write', async () => {
  await reset()
  await assertSucceeds(
    setDoc(ref('alice', 'directory/alice'), {
      handle: 'alice',
      name: 'Alice',
      photoUrl: '',
      listed: true,
      updatedAt: 2,
    }),
  )
  await assertSucceeds(
    setDoc(ref('alice', 'directory/alice'), {
      handle: 'alice',
      name: 'Alice',
      photoUrl: '',
      listed: false,
      updatedAt: 3,
    }),
  )
  await assertFails(
    setDoc(ref('bob', 'directory/alice'), {
      handle: 'alice',
      name: 'Bob',
      photoUrl: '',
      listed:true,
      updatedAt: 4,
    }),
  )
  await assertFails(
    setDoc(ref('alice', 'directory/alice'), {
      handle: 'bob',
      name: 'Alice',
      photoUrl: '',
      listed: true,
      updatedAt: 4,
    }),
  )
  await assertFails(
    setDoc(ref('alice', 'directory/alice'), {
      handle: 'alice',
      name: 'Alice',
      photoUrl: '',
      updatedAt: 4,
    }),
  )
  await assertFails(deleteDoc(ref('alice', 'directory/alice')))
})

test('directory: owner can save a bio up to 160 chars', async () => {
  await reset()
  await assertSucceeds(
    setDoc(ref('alice', 'directory/alice'), {
      handle: 'alice',
      name: 'Alice',
      photoUrl: '',
      bio: 'hello',
      listed: true,
      updatedAt: 2,
    }),
  )
  await assertSucceeds(
    setDoc(ref('alice', 'directory/alice'), {
      handle: 'alice',
      name: 'Alice',
      photoUrl: '',
      bio: 'x'.repeat(160),
      listed: true,
      updatedAt: 3,
    }),
  )
  await assertFails(
    setDoc(ref('alice', 'directory/alice'), {
      handle: 'alice',
      name: 'Alice',
      photoUrl: '',
      bio: 'x'.repeat(161),
      listed: true,
      updatedAt: 4,
    }),
  )
  await assertFails(
    setDoc(ref('alice', 'directory/alice'), {
      handle: 'alice',
      name: 'Alice',
      photoUrl: '',
      bio: 7,
      listed: true,
      updatedAt: 5,
    }),
  )
})

/* --------------------------------------------------------- friend requests */

test('friend requests: sending writes both halves; receiver reads own inbox', async () => {
  await reset()
  await assertSucceeds(setDoc(ref('alice', 'users/alice/friend_requests_sent/bob'), { handle: 'bob', convId: 'c1', createdAt: 10 }))
  await assertSucceeds(
    setDoc(ref('alice', 'users/bob/friend_requests/alice'), {
      from: 'alice',
      to: 'bob',
      handle: 'alice',
      name: 'Alice',
      convId: 'c1',
      status: 'pending',
      createdAt: 10,
    }),
  )
  await assertSucceeds(getDoc(ref('bob', 'users/bob/friend_requests/alice')))
  await assertFails(getDoc(ref('alice', 'users/bob/friend_requests/alice')))
})

test('friend requests: bad shape, self requests and blocks are denied', async () => {
  await reset({ 'users/carol/blocks/bob': { at: 1 } })
  await assertFails(
    setDoc(ref('bob', 'users/carol/friend_requests/alice'), {
      from: 'alice',
      to: 'carol',
      status: 'pending',
      createdAt: 10,
    }),
  )
  await assertFails(
    setDoc(ref('bob', 'users/carol/friend_requests/bob'), {
      from: 'bob',
      to: 'carol',
      status: 'pending',
      createdAt: 10,
    }),
  )
})

test('friend requests: receiver, sender and recipient clear rules', async () => {
  const docs = {
    'users/alice/friend_requests_sent/bob': { handle: 'bob', convId: 'c1', createdAt: 1 },
    'users/bob/friend_requests/alice': { from: 'alice', to: 'bob', status: 'pending', createdAt: 1 },
  }
  await reset(docs)
  await assertSucceeds(deleteDoc(ref('bob', 'users/bob/friend_requests/alice')))
  await reset(docs)
  await assertSucceeds(deleteDoc(ref('alice', 'users/bob/friend_requests/alice')))
  await reset(docs)
  await assertSucceeds(deleteDoc(ref('bob', 'users/alice/friend_requests_sent/bob')))
  await reset(docs)
  await assertFails(deleteDoc(ref('carol', 'users/alice/friend_requests_sent/bob')))
  await assertFails(deleteDoc(ref('carol', 'users/bob/friend_requests/alice')))
})

/* ----------------------------------------------------------- friend edges */

test('friend edges: accepter can complete both halves after a real request', async () => {
  await reset({
    'users/alice/friend_requests_sent/bob': { handle: 'bob', convId: 'c1', createdAt: 1 },
    'users/bob/friend_requests/alice': { from: 'alice', to: 'bob', status: 'pending', createdAt: 1 },
  })
  await assertSucceeds(setDoc(ref('bob', 'users/bob/friends/alice'), { since: 5 }))
  await assertSucceeds(setDoc(ref('bob', 'users/alice/friends/bob'), { since: 5 }))
  await assertFails(setDoc(ref('bob', 'users/alice/friends/bob'), { since: 5, extra: true }))
  await assertFails(setDoc(ref('carol', 'users/alice/friends/carol'), { since: 5 }))
})

test('friend edges: nobody can write a half edge into another tree without a request', async () => {
  await reset()
  await assertFails(setDoc(ref('alice', 'users/bob/friends/alice'), { since: 5 }))
  await assertFails(setDoc(ref('carol', 'users/bob/friends/alice'), { since: 5 }))
})

test('friend edges: owner adds a legacy edge and the other side reads it', async () => {
  await reset({
    'pchat_conversations/c1': conversation('c1'),
    ...legacyConsent('c1'),
  })
  await assertSucceeds(setDoc(ref('alice', 'users/alice/friends/bob'), { since: 5, legacyConvId: 'c1' }))
  await assertSucceeds(getDoc(ref('bob', 'users/alice/friends/bob')))
  await assertFails(getDoc(ref('carol', 'users/alice/friends/bob')))
  await assertSucceeds(getDocs(col('alice', 'users/alice/friends')))
  await assertFails(getDocs(col('bob', 'users/alice/friends')))
})

test('friend edges: either person can delete both halves', async () => {
  await reset(mutualEdges)
  await assertSucceeds(deleteDoc(ref('alice', 'users/alice/friends/bob')))
  await reset(mutualEdges)
  await assertSucceeds(deleteDoc(ref('bob', 'users/alice/friends/bob')))
  await reset(mutualEdges)
  await assertFails(deleteDoc(ref('carol', 'users/alice/friends/bob')))
})

/* ----------------------------------------------------------- chatspaces */

test('conversations: non-friends cannot create a DM', async () => {
  await reset()
  await assertFails(setDoc(ref('alice', 'pchat_conversations/c1'), conversation('c1')))
})

test('conversations: friends can create a DM', async () => {
  await reset(mutualEdges)
  await assertSucceeds(setDoc(ref('alice', 'pchat_conversations/c1'), conversation('c1')))
})

test('conversations: blocks stop DM creation', async () => {
  await reset({ ...mutualEdges, 'users/bob/blocks/alice': { at: 1 } })
  await assertFails(setDoc(ref('alice', 'pchat_conversations/c1'), conversation('c1')))
})

test('conversations: legacy consent still allows creation', async () => {
  await reset(legacyConsent('c2'))
  await assertSucceeds(setDoc(ref('alice', 'pchat_conversations/c2'), conversation('c2')))
})

test('conversations: members can close; friends can reopen; strangers cannot', async () => {
  await reset({ ...mutualEdges, 'pchat_conversations/c1': conversation('c1') })
  await assertSucceeds(updateDoc(ref('bob', 'pchat_conversations/c1'), { state: 'closed', closedAt: 100 }))
  await assertSucceeds(updateDoc(ref('bob', 'pchat_conversations/c1'), { state: 'open' }))
  await assertFails(updateDoc(ref('carol', 'pchat_conversations/c1'), { lastAt: 2 }))
  await assertFails(updateDoc(ref('bob', 'pchat_conversations/c1'), { members: ['bob', 'carol'] }))

  await reset({ 'pchat_conversations/c1': conversation('c1', 'alice', 'bob', { state: 'closed', closedAt: 100 }) })
  await assertFails(updateDoc(ref('alice', 'pchat_conversations/c1'), { state: 'open' }))
})

test('messages: friends can send a valid message', async () => {
  await reset({ ...mutualEdges, 'pchat_conversations/c1': conversation('c1') })
  await assertSucceeds(setDoc(ref('alice', 'pchat_conversations/c1/messages/m1'), message('alice')))
})

test('messages: non-friends, blocked users and wrong senders are denied', async () => {
  await reset({ 'pchat_conversations/c1': conversation('c1') })
  await assertFails(setDoc(ref('alice', 'pchat_conversations/c1/messages/m1'), message('alice')))

  await reset({ ...mutualEdges, 'users/bob/blocks/alice': { at: 1 }, 'pchat_conversations/c1': conversation('c1') })
  await assertFails(setDoc(ref('alice', 'pchat_conversations/c1/messages/m1'), message('alice')))

  await reset({ ...mutualEdges, 'pchat_conversations/c1': conversation('c1') })
  await assertFails(setDoc(ref('bob', 'pchat_conversations/c1/messages/m1'), message('alice')))
  await assertFails(
    setDoc(ref('alice', 'pchat_conversations/c1/messages/m1'), message('alice', { peer: { iv: 'iv', ct: 'x'.repeat(12000) } })),
  )
})

test('messages: dmsOff on either member blocks sending', async () => {
  await reset({
    ...mutualEdges,
    'pchat_conversations/c1': conversation('c1'),
    'users/bob/social_settings/_default': { dmsOff: true, updatedAt: 2 },
  })
  await assertFails(setDoc(ref('alice', 'pchat_conversations/c1/messages/m1'), message('alice')))
  await assertFails(setDoc(ref('bob', 'pchat_conversations/c1/messages/m2'), message('bob')))
})

test('messages: legacy consent branch still works within the read budget', async () => {
  await reset({
    ...legacyConsent('c2'),
    'pchat_conversations/c2': conversation('c2'),
    'users/alice/social_settings/_default': { dmsOff: false, updatedAt: 2 },
    'users/bob/social_settings/_default': { dmsOff: false, updatedAt: 2 },
  })
  await assertSucceeds(setDoc(ref('alice', 'pchat_conversations/c2/messages/m1'), message('alice')))
})

test('messages: author can edit and delete; other member cannot', async () => {
  await reset({
    ...mutualEdges,
    'pchat_conversations/c1': conversation('c1'),
    'pchat_conversations/c1/messages/m1': message('alice'),
  })
  await assertFails(updateDoc(ref('bob', 'pchat_conversations/c1/messages/m1'), { sig: 'x', editedAt: 20 }))
  await assertSucceeds(
    updateDoc(ref('alice', 'pchat_conversations/c1/messages/m1'), {
      peer: { iv: 'iv2', ct: 'ct2' },
      self: { iv: 'iv2', ct: 'ct2' },
      sig: 'sig2',
      editedAt: 20,
    }),
  )
  await assertFails(deleteDoc(ref('bob', 'pchat_conversations/c1/messages/m1')))
  await assertSucceeds(deleteDoc(ref('alice', 'pchat_conversations/c1/messages/m1')))
})

/* ---------------------------------------------------------------- Drive */

function driveShare(extra = {}) {
  return {
    token: 'share1',
    ownerUid: 'alice',
    ownerName: 'Alice',
    fileDocId: 'file1',
    blobId: 'blob1',
    name: 'notes.txt',
    size: 12,
    mime: 'text/plain',
    createdAt: 10,
    expiresAt: 0,
    revoked: false,
    ...extra,
  }
}

test('drive shares: owner creates, signed-in gets, anonymous cannot', async () => {
  await reset()
  await assertSucceeds(setDoc(ref('alice', 'drive_shares/share1'), driveShare()))
  await assertSucceeds(getDoc(ref('bob', 'drive_shares/share1')))
  await assertFails(getDoc(ref(null, 'drive_shares/share1')))
})

test('drive shares: only the owner lists, revokes and updates are denied', async () => {
  await reset({ 'drive_shares/share1': driveShare(), 'drive_shares/share2': driveShare({ token: 'share2' }) })
  await assertSucceeds(getDocs(query(col('alice', 'drive_shares'), where('ownerUid', '==', 'alice'))))
  await assertFails(getDocs(col('bob', 'drive_shares')))
  await assertFails(deleteDoc(ref('bob', 'drive_shares/share1')))
  await assertFails(setDoc(ref('bob', 'drive_shares/share1'), driveShare({ name: 'taken.txt' })))
  await assertFails(updateDoc(ref('alice', 'drive_shares/share1'), { name: 'changed.txt' }))
  await assertSucceeds(deleteDoc(ref('alice', 'drive_shares/share1')))
})

test('drive shares: bad tokens or fields are denied', async () => {
  await reset()
  await assertFails(setDoc(ref('alice', 'drive_shares/share3'), driveShare({ token: 'other' })))
  await assertFails(setDoc(ref('alice', 'drive_shares/share3'), driveShare({ token: 'share3', size: 10485761 })))
  await assertFails(setDoc(ref('alice', 'drive_shares/share3'), driveShare({ token: 'share3', ownerUid: 'bob' })))
  await assertFails(setDoc(ref('bob', 'drive_shares/share3'), driveShare({ token: 'share3' })))
})

/* ------------------------------------------------------------- settings */

test('social settings: owner writes, others cannot read or write', async () => {
  await reset()
  await assertSucceeds(setDoc(ref('alice', 'users/alice/social_settings/_default'), { dmsOff: true, updatedAt: 2 }))
  await assertFails(getDoc(ref('bob', 'users/alice/social_settings/_default')))
  await assertFails(setDoc(ref('bob', 'users/alice/social_settings/_default'), { dmsOff: false }))
})

/* --------------------------------------------------------------- runner */

let failed = 0
for (const { name, fn } of tests) {
  try {
    await fn()
    console.log(`ok   ${name}`)
  } catch (error) {
    failed += 1
    console.log(`FAIL ${name}`)
    console.log(error instanceof Error ? error.message : error)
  }
}

await testEnv.cleanup()
console.log(`\n${tests.length - failed}/${tests.length} rule tests passed`)
process.exit(failed ? 1 : 0)
