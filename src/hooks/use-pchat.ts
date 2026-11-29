import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createPathDoc,
  getPathDoc,
  loadProfilePhoto,
  onAuthChange,
  type CloudUser,
} from '@/lib/cloud-store'
import * as api from '@/lib/pchat/api'
import {
  createIdentity,
  importIdentity,
  sameKey,
  safetyNumber,
  unwrapVault,
  wrapVault,
  type Identity,
  type VaultDoc,
} from '@/lib/pchat/crypto'

const HANDLE_RE = /^[a-z0-9_.]{3,20}$/

export type PchatStatus = 'signed-out' | 'loading' | 'needs-handle' | 'locked' | 'ready'

export type ChatMessage = {
  id: string
  from: string
  at: number
  text: string
  verified: boolean
  /** 0 unless the author rewrote it. */
  editedAt: number
}

type PchatState = {
  status: PchatStatus
  account: api.Account | null
  vault: VaultDoc | null
  keys: Identity | null
  conversations: api.Conversation[]
  requests: api.FriendRequest[]
  sent: api.SentRequest[]
  accounts: Record<string, api.Account>
  pins: Record<string, api.Pin[]>
  blocks: Set<string>
  reads: Record<string, number>
  hidden: Set<string>
  activeId: string | null
  messages: ChatMessage[]
  lastSeen: number
}

const INITIAL: PchatState = {
  status: 'loading',
  account: null,
  vault: null,
  keys: null,
  conversations: [],
  requests: [],
  sent: [],
  accounts: {},
  pins: {},
  blocks: new Set(),
  reads: {},
  hidden: new Set(),
  activeId: null,
  messages: [],
  lastSeen: 0,
}

export function usePchat() {
  const [state, setState] = useState<PchatState>(INITIAL)
  const [keyChange, setKeyChange] = useState<string | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state

  const userRef = useRef<CloudUser | null>(null)
  const threadBusy = useRef(false)
  const sending = useRef(false)
  const pollTicks = useRef(0)

  const patch = useCallback((changes: Partial<PchatState>) => {
    setState((current) => ({ ...current, ...changes }))
  }, [])

  /* --------------------------------------------------------------- session */

  const enter = useCallback(async (identity: Identity, account: api.Account) => {
    // The profile photo lives in your own profile document, which peers cannot
    // read, so mirror it onto your account record whenever chat opens.
    let self = account
    const photo = await loadProfilePhoto().catch(() => '')
    if (photo && photo !== account.photoUrl) {
      self = { ...account, photoUrl: photo }
      await api.saveAccountPhoto(account.uid, self, photo).catch(() => {})
    }

    setState((current) => ({
      ...current,
      status: 'ready',
      keys: identity,
      account: self,
      activeId: null,
      messages: [],
      lastSeen: 0,
    }))

    const uid = self.uid
    const [conversations, requests, sent, local] = await Promise.all([
      api.listConversations(uid).catch(() => []),
      api.listRequests(uid),
      api.listSent(uid),
      api.loadLocal(uid),
    ])

    const peers = await Promise.all(
      [
        ...conversations.map((conversation) => api.peerUidOf(uid, conversation.members)),
        ...requests.map((request) => request.from),
      ]
        .filter(Boolean)
        .map((peer) => api.loadAccount(peer).catch(() => null)),
    )
    const accounts: Record<string, api.Account> = {}
    for (const peer of peers) if (peer) accounts[peer.uid] = peer

    setState((current) => ({
      ...current,
      conversations,
      requests,
      sent,
      accounts,
      pins: local.pins,
      blocks: local.blocks,
      reads: local.reads,
      hidden: local.hidden,
    }))
  }, [])

  const unlockWith = useCallback(
    async (passphrase: string) => {
      const user = userRef.current
      const { vault, account } = stateRef.current
      if (!user || !vault || !account) throw new Error('pChat is not set up for this account.')

      let parsed
      try {
        parsed = await unwrapVault(user.uid, passphrase, vault)
      } catch {
        throw new Error('Wrong passphrase.')
      }

      const identity = await importIdentity(parsed)
      if (!account.encPub || !sameKey(account.encPub, identity.encPub)) {
        await api.publishKeys(user.uid, account, identity)
      }
      await enter(identity, { ...account, encPub: identity.encPub, sigPub: identity.sigPub })
    },
    [enter],
  )

  const boot = useCallback(
    async (user: CloudUser | null) => {
      userRef.current = user
      setKeyChange(null)

      if (!user) {
        setState({ ...INITIAL, status: 'signed-out' })
        return
      }

      try {
        const account = await api.loadAccount(user.uid)
        if (!account) {
          setState({ ...INITIAL, status: 'needs-handle' })
          return
        }

        const vault = ((await api.loadVault(user.uid)) as VaultDoc | null) ?? null
        setState({ ...INITIAL, status: 'locked', account, vault })

        // The passphrase is saved with the account, so this usually opens alone.
        if (vault?.pass) {
          await unlockWith(vault.pass).catch(() => {
            setState((current) => ({ ...current, status: 'locked' }))
          })
        }
      } catch (error) {
        console.warn('[pchat] could not open the session:', error)
        setState({ ...INITIAL, status: 'signed-out' })
      }
    },
    [unlockWith],
  )

  useEffect(() => onAuthChange((user) => void boot(user)), [boot])

  /* ----------------------------------------------------------------- setup */

  const claimHandle = useCallback(async (rawHandle: string, rawName: string) => {
    const user = userRef.current
    if (!user) throw new Error('Sign in first.')

    const handle = rawHandle.trim().replace(/^@+/, '').toLowerCase()
    const name = rawName.trim()
    if (!HANDLE_RE.test(handle)) {
      throw new Error('Handles are 3–20 characters: a–z, 0–9, underscore and dot.')
    }
    if (!name) throw new Error('Add a display name.')

    const existing = await api.loadAccount(user.uid)
    if (existing) {
      setState((current) => ({ ...current, status: 'locked', account: existing }))
      return
    }

    const reference = await getPathDoc(`handles/${handle}`)
    if (reference && reference.uid !== user.uid) throw new Error(`@${handle} is already taken.`)
    if (!reference) {
      const created = await createPathDoc(`handles/${handle}`, { uid: user.uid, createdAt: Date.now() })
      if (!created.ok) throw new Error(created.exists ? `@${handle} is already taken.` : 'Could not claim that handle.')
    }

    const record = await createPathDoc(`accounts/${user.uid}`, {
      handle,
      name,
      updatedAt: Date.now(),
    })
    if (!record.ok) throw new Error('That handle was claimed, but your account record failed. Try again.')

    const account = await api.loadAccount(user.uid)
    if (!account) throw new Error('The new account record could not be read back.')
    setState((current) => ({ ...current, status: 'locked', account }))
  }, [])

  const createKeys = useCallback(
    async (passphrase: string) => {
      const user = userRef.current
      const account = stateRef.current.account
      if (!user || !account) throw new Error('Claim a handle first.')
      if (passphrase.length < 8) throw new Error('Use at least 8 characters.')

      const { identity, json } = await createIdentity(user.uid)
      const vault = await wrapVault(user.uid, passphrase, json)
      await api.saveVault(user.uid, vault as unknown as Record<string, unknown>)
      await api.publishKeys(user.uid, account, identity)
      const fresh = (await api.loadAccount(user.uid)) ?? account
      await enter(identity, fresh)
    },
    [enter],
  )

  const unlock = useCallback((passphrase: string) => unlockWith(passphrase), [unlockWith])

  const lock = useCallback(() => {
    setKeyChange(null)
    patch({ status: 'locked', keys: null, activeId: null, messages: [], lastSeen: 0 })
  }, [patch])

  /* ------------------------------------------------------------- listening */

  const refresh = useCallback(async () => {
    const current = stateRef.current
    const user = userRef.current
    if (!user || current.status !== 'ready') return

    const [conversations, requests, sent, local] = await Promise.all([
      api.listConversations(user.uid).catch(() => current.conversations),
      api.listRequests(user.uid).catch(() => current.requests),
      api.listSent(user.uid).catch(() => current.sent),
      api.loadLocal(user.uid).catch(() => null),
    ])

    const accounts = { ...current.accounts }
    const peers = await Promise.all(
      [
        ...conversations.map((conversation) => api.peerUidOf(user.uid, conversation.members)),
        ...requests.map((request) => request.from),
      ]
        .filter((peer) => peer && !accounts[peer])
        .map((peer) => api.loadAccount(peer).catch(() => null)),
    )
    for (const peer of peers) if (peer) accounts[peer.uid] = peer

    setState((latest) => ({
      ...latest,
      conversations,
      requests,
      sent,
      accounts,
      ...(local
        ? { pins: local.pins, blocks: local.blocks, reads: local.reads, hidden: local.hidden }
        : {}),
    }))
  }, [])

  const loadThread = useCallback(async (conversationId: string, since: number) => {
    const current = stateRef.current
    const user = userRef.current
    if (!user || !current.keys) return { messages: [] as ChatMessage[], lastSeen: since }

    const rows = await api.loadMessages(user.uid, conversationId, since)
    const messages: ChatMessage[] = []
    let lastSeen = since

    for (const row of rows) {
      const result = await api
        .decryptMessage({
          uid: user.uid,
          identity: current.keys,
          convId: conversationId,
          row,
          accounts: stateRef.current.accounts,
          pins: stateRef.current.pins,
          loadAccount: api.loadAccount,
        })
        .catch(() => null)

      messages.push({
        id: row.id,
        from: row.from,
        at: row.at,
        text: result?.text ?? '',
        verified: result?.verified ?? false,
        editedAt: row.editedAt,
      })
      lastSeen = Math.max(lastSeen, row.at)
    }

    return { messages, lastSeen }
  }, [])

  const pollThread = useCallback(async () => {
    const current = stateRef.current
    const user = userRef.current
    if (!user || !current.keys || !current.activeId || threadBusy.current) return

    threadBusy.current = true
    try {
      // Edits and deletions leave `at` untouched, so a tail-only fetch never
      // sees them. Every eighth poll re-reads the whole thread instead.
      pollTicks.current += 1
      const full = pollTicks.current % 8 === 0
      const since = full ? 0 : Math.max(0, current.lastSeen - 1)
      const { messages, lastSeen } = await loadThread(current.activeId, since)

      if (full) {
        setState((latest) =>
          latest.activeId === current.activeId
            ? { ...latest, messages, lastSeen: Math.max(latest.lastSeen, lastSeen) }
            : latest,
        )
        return
      }

      const known = new Set(stateRef.current.messages.map((message) => message.id))
      const fresh = messages.filter((message) => !known.has(message.id))
      if (!fresh.length) return

      setState((latest) => ({
        ...latest,
        messages: [...latest.messages, ...fresh].sort((a, b) => a.at - b.at),
        lastSeen,
      }))
      void api.markRead(user.uid, current.activeId, lastSeen)
    } finally {
      threadBusy.current = false
    }
  }, [loadThread])

  useEffect(() => {
    if (state.status !== 'ready') return
    const lists = window.setInterval(() => void refresh(), 12000)
    const thread = window.setInterval(() => void pollThread(), 4000)
    return () => {
      window.clearInterval(lists)
      window.clearInterval(thread)
    }
  }, [state.status, pollThread, refresh])

  /* ------------------------------------------------------------- chatspace */

  const openConversation = useCallback(
    async (conversationId: string) => {
      const current = stateRef.current
      const user = userRef.current
      if (!user || !current.keys) return

      setState((latest) => ({ ...latest, activeId: conversationId, messages: [], lastSeen: 0 }))

      const conversation = current.conversations.find((entry) => entry.id === conversationId)
      const peerUid = conversation ? api.peerUidOf(user.uid, conversation.members) : ''
      if (peerUid) {
        try {
          await ensurePeerPinned(user.uid, peerUid, current.accounts[peerUid], current.pins)
        } catch (error) {
          if ((error as { code?: string }).code === 'KEY_CHANGED') setKeyChange(peerUid)
        }
      }

      const { messages, lastSeen } = await loadThread(conversationId, 0)
      setState((latest) => ({ ...latest, messages, lastSeen }))
      if (lastSeen) void api.markRead(user.uid, conversationId, lastSeen)
    },
    [loadThread],
  )

  const closeConversation = useCallback(() => {
    setKeyChange(null)
    patch({ activeId: null, messages: [], lastSeen: 0 })
  }, [patch])

  const send = useCallback(async (rawText: string) => {
    const text = rawText.trim()
    const current = stateRef.current
    const user = userRef.current
    if (!text || !user || !current.keys || !current.activeId || sending.current) return

    const conversation = current.conversations.find((entry) => entry.id === current.activeId)
    if (!conversation) throw new Error('That chatspace is gone.')
    if (conversation.state !== 'open') throw new Error('This chatspace is closed.')

    const peerUid = api.peerUidOf(user.uid, conversation.members)
    const peer = await ensurePeerPinned(user.uid, peerUid, current.accounts[peerUid], current.pins)

    sending.current = true
    try {
      const { id, at } = await api.sendMessage({
        uid: user.uid,
        identity: current.keys,
        conversation,
        peer,
        text,
      })

      setState((latest) => ({
        ...latest,
        conversations: latest.conversations.map((entry) =>
          entry.id === conversation.id ? { ...entry, lastAt: at, lastFrom: user.uid } : entry,
        ),
        messages: latest.messages.some((message) => message.id === id)
          ? latest.messages
          : [...latest.messages, { id, from: user.uid, at, text, verified: true, editedAt: 0 }],
        lastSeen: Math.max(latest.lastSeen, at),
      }))
      void api.markRead(user.uid, conversation.id, at)
    } finally {
      sending.current = false
    }
  }, [])

  const editMessage = useCallback(async (id: string, rawText: string) => {
    const text = rawText.trim()
    const current = stateRef.current
    const user = userRef.current
    if (!text || !user || !current.keys || !current.activeId || sending.current) return

    const message = current.messages.find((entry) => entry.id === id)
    if (!message || message.from !== user.uid) throw new Error('You can only edit your own messages.')
    if (!message.text) throw new Error('That message cannot be read, so it cannot be edited.')
    if (message.text === text) return

    const conversation = current.conversations.find((entry) => entry.id === current.activeId)
    if (!conversation) throw new Error('That chatspace is gone.')
    if (conversation.state !== 'open') throw new Error('This chatspace is closed.')

    const peerUid = api.peerUidOf(user.uid, conversation.members)
    const peer = await ensurePeerPinned(user.uid, peerUid, current.accounts[peerUid], current.pins)

    sending.current = true
    try {
      const editedAt = await api.editMessage({
        uid: user.uid,
        identity: current.keys,
        conversation,
        peer,
        message: {
          id: message.id,
          members: conversation.members,
          from: message.from,
          at: message.at,
          sig: '',
          editedAt: message.editedAt,
        },
        text,
      })

      setState((latest) => ({
        ...latest,
        messages: latest.messages.map((entry) =>
          entry.id === id ? { ...entry, text, editedAt } : entry,
        ),
      }))
    } finally {
      sending.current = false
    }
  }, [])

  const removeMessage = useCallback(async (id: string) => {
    const current = stateRef.current
    const user = userRef.current
    if (!user || !current.activeId) return

    const message = current.messages.find((entry) => entry.id === id)
    if (!message || message.from !== user.uid) throw new Error('You can only delete your own messages.')

    await api.deleteMessage(current.activeId, id)
    setState((latest) => ({
      ...latest,
      messages: latest.messages.filter((entry) => entry.id !== id),
    }))
  }, [])

  const lookupHandle = useCallback(async (raw: string): Promise<api.Account> => {
    const handle = raw.trim().replace(/^@+/, '').toLowerCase()
    if (!HANDLE_RE.test(handle)) {
      throw new Error('Handles are 3–20 characters: a–z, 0–9, underscore and dot.')
    }

    const reference = await getPathDoc(`handles/${handle}`)
    if (!reference || typeof reference.uid !== 'string') throw new Error(`Nobody is using @${handle}.`)
    if (reference.uid === userRef.current?.uid) throw new Error('That is your own handle.')

    const account = await api.loadAccount(reference.uid)
    if (!account) throw new Error('That handle has no account.')

    setState((latest) => ({ ...latest, accounts: { ...latest.accounts, [account.uid]: account } }))
    return account
  }, [])

  const requestFriend = useCallback(
    async (peer: api.Account) => {
      const user = userRef.current
      const account = stateRef.current.account
      if (!user || !account) throw new Error('Claim a handle first.')
      if (stateRef.current.blocks.has(peer.uid)) throw new Error('You blocked this account.')

      // Every request gets its own chatspace. Reusing a previous conversation id
      // meant a request after a close had to reopen that same (closed) document,
      // which the consent rules only allow under a narrow newer-accept window.
      await api.sendRequest({ from: account, to: peer, convId: crypto.randomUUID() })
      await refresh()
    },
    [refresh],
  )

  const acceptFriend = useCallback(
    async (request: api.FriendRequest) => {
      const user = userRef.current
      if (!user) return
      const convId = request.convId || crypto.randomUUID()
      await api.acceptRequest({ uid: user.uid, from: request.from, convId })
      await refresh()
      await openConversation(convId)
    },
    [openConversation, refresh],
  )

  const declineFriend = useCallback(
    async (request: api.FriendRequest) => {
      const user = userRef.current
      if (!user) return
      await api.declineRequest(user.uid, request.from)
      await refresh()
    },
    [refresh],
  )

  const cancelFriend = useCallback(
    async (request: api.SentRequest) => {
      const user = userRef.current
      if (!user) return
      await api.cancelRequest(user.uid, request.id)
      await refresh()
    },
    [refresh],
  )

  const activeConversation = useCallback(() => {
    const current = stateRef.current
    return current.conversations.find((conversation) => conversation.id === current.activeId) ?? null
  }, [])

  const unfriend = useCallback(async () => {
    const user = userRef.current
    const conversation = activeConversation()
    if (!user || !conversation) return
    await api.saveConversation(conversation, { state: 'closed', closedAt: Date.now() })
    await refresh()
  }, [activeConversation, refresh])

  const blockActive = useCallback(async () => {
    const user = userRef.current
    const conversation = activeConversation()
    if (!user || !conversation) return
    await api.blockPeer(user.uid, conversation, api.peerUidOf(user.uid, conversation.members))
    await refresh()
    patch({ activeId: null, messages: [], lastSeen: 0 })
  }, [activeConversation, patch, refresh])

  const unblock = useCallback(
    async (peerUid: string) => {
      const user = userRef.current
      if (!user) return
      await api.unblockPeer(user.uid, peerUid)
      await refresh()
    },
    [refresh],
  )

  const removeActive = useCallback(async () => {
    const user = userRef.current
    const id = stateRef.current.activeId
    if (!user || !id) return
    await api.hideThread(user.uid, id)
    await refresh()
    patch({ activeId: null, messages: [], lastSeen: 0 })
  }, [patch, refresh])

  const acceptKeyChange = useCallback(async () => {
    const user = userRef.current
    if (!user || !keyChange) return
    const account = await api.loadAccount(keyChange)
    if (!account?.encPub || !account.sigPub) throw new Error('That account has no keys.')

    const next = [
      ...(stateRef.current.pins[keyChange] ?? []),
      { encPub: account.encPub, sigPub: account.sigPub, acceptedAt: Date.now() },
    ].slice(-16)
    await api.savePins(user.uid, keyChange, next)
    patch({ pins: { ...stateRef.current.pins, [keyChange]: next } })
    setKeyChange(null)
  }, [keyChange, patch])

  const safetyFor = useCallback(async (peerUid: string) => {
    const current = stateRef.current
    const user = userRef.current
    const peer = current.accounts[peerUid]
    if (!user || !current.keys || !peer?.encPub || !peer.sigPub) return ''
    return safetyNumber(user.uid, current.keys, peerUid, { encPub: peer.encPub, sigPub: peer.sigPub })
  }, [])

  const active = state.conversations.find((conversation) => conversation.id === state.activeId) ?? null
  const activePeerUid = active && state.account ? api.peerUidOf(state.account.uid, active.members) : ''

  return {
    ...state,
    active,
    activePeerUid,
    keyChange,
    claimHandle,
    createKeys,
    unlock,
    lock,
    refresh,
    openConversation,
    closeConversation,
    send,
    editMessage,
    removeMessage,
    lookupHandle,
    requestFriend,
    acceptFriend,
    declineFriend,
    cancelFriend,
    unfriend,
    blockActive,
    unblock,
    removeActive,
    safetyFor,
    acceptKeyChange,
  }
}

/* ------------------------------------------------------------------ helpers */

async function ensurePeerPinned(
  uid: string,
  peerUid: string,
  cached: api.Account | undefined,
  pins: Record<string, api.Pin[]>,
): Promise<api.Account> {
  const account = (await api.loadAccount(peerUid)) ?? cached ?? null
  if (!account?.encPub || !account.sigPub) throw new Error('That account has not set up pChat yet.')

  const accepted = pins[peerUid] ?? []
  const match = accepted.find(
    (entry) => sameKey(entry.encPub, account.encPub) && sameKey(entry.sigPub, account.sigPub),
  )
  if (match) return account

  if (accepted.length) {
    const error = new Error('Their encryption keys changed.') as Error & { code?: string }
    error.code = 'KEY_CHANGED'
    throw error
  }

  await api.savePins(uid, peerUid, [
    { encPub: account.encPub, sigPub: account.sigPub, acceptedAt: Date.now() },
  ])
  return account
}
