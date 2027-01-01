import { useCallback, useEffect, useRef, useState } from 'react'
import { onAuthChange, type CloudUser } from '@/lib/cloud-store'
import * as api from '@/features/lib/pchat/api'
import * as filesApi from '@/features/lib/pchat/files'
import type { FileAttachment } from '@/features/lib/pchat/files'
import { ensureChatIdentity } from '@/features/lib/pchat/identity'
import { syncInboxAllow } from '@/features/lib/pchat/notify'
import type { ChatInvite } from '@/features/lib/social/chat-invite'
import { play as playSound } from '@/features/lib/playables/sound'
import {
  importIdentity,
  sameKey,
  safetyNumber,
  unwrapVault,
  type Identity,
  type VaultDoc,
} from '@/features/lib/pchat/crypto'
import * as social from '@/features/lib/social/api'

export type PchatStatus = 'signed-out' | 'loading' | 'needs-handle' | 'locked' | 'ready'

export type ChatMessage = {
  id: string
  from: string
  at: number
  text: string
  verified: boolean
  /** 0 unless the author rewrote it. */
  editedAt: number
  /** Encrypted file reference, when this message carries a file. */
  file?: FileAttachment
  /** Shared VM invite, when this message carries one. */
  invite?: ChatInvite
  /** Local copy kept for preview and retry until the thread reloads. */
  localFile?: File
  /** Set only for a local message that is still uploading, sending or failed. */
  status?: 'uploading' | 'sending' | 'failed'
}

type PchatState = {
  status: PchatStatus
  account: api.Account | null
  vault: VaultDoc | null
  keys: Identity | null
  conversations: api.Conversation[]
  accounts: Record<string, api.Account>
  friendUids: Set<string>
  pins: Record<string, api.Pin[]>
  blocks: Set<string>
  reads: Record<string, number>
  hidden: Set<string>
  activeId: string | null
  messages: ChatMessage[]
  lastSeen: number
  threadLoading: boolean
  conversationsLoading: boolean
  filesNoticeAccepted: boolean
}

const INITIAL: PchatState = {
  status: 'loading',
  account: null,
  vault: null,
  keys: null,
  conversations: [],
  accounts: {},
  friendUids: new Set(),
  pins: {},
  blocks: new Set(),
  reads: {},
  hidden: new Set(),
  activeId: null,
  messages: [],
  lastSeen: 0,
  threadLoading: false,
  conversationsLoading: true,
  filesNoticeAccepted: false,
}

export function usePchat() {
  const [state, setState] = useState<PchatState>(INITIAL)
  const [keyChange, setKeyChange] = useState<string | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state

  const userRef = useRef<CloudUser | null>(null)
  const threadBusy = useRef(false)
  const threadQueued = useRef(false)
  const pollThreadRef = useRef<() => Promise<void>>(async () => {})
  const pollTicks = useRef(0)
  const threadCache = useRef(new Map<string, { messages: ChatMessage[]; lastSeen: number }>())

  const patch = useCallback((changes: Partial<PchatState>) => {
    setState((current) => ({ ...current, ...changes }))
  }, [])

  /* --------------------------------------------------------------- session */

  const enter = useCallback(async (identity: Identity, account: api.Account) => {
    // Mirror the private profile photo onto the public account so friends and
    // chat peers can show it.
    const self = await social.syncOwnAccount(account).catch(() => account)
    const filesNoticeAccepted = await filesApi.loadFilesNotice(self.uid).catch(() => false)
    setState((current) => ({
      ...current,
      status: 'ready',
      keys: identity,
      account: self,
      filesNoticeAccepted,
      activeId: null,
      messages: [],
      lastSeen: 0,
      threadLoading: false,
      conversationsLoading: true,
    }))

    const uid = self.uid
    const [conversations, local] = await Promise.all([
      api.listConversations(uid).catch(() => []),
      api.loadLocal(uid),
    ])

    // Old open chatspaces become friend edges on this side; the other person
    // does the same when they open chat, which makes the edge mutual.
    await social.migrateLegacyConversations(uid, conversations).catch((error) => {
      console.warn('[pchat] could not migrate chatspaces:', error)
    })
    const friendUids = await social.listFriendUids(uid).catch(() => [])
    void syncInboxAllow(uid, friendUids).catch(() => {})

    const peers = await Promise.all(
      conversations
        .map((conversation) => api.peerUidOf(uid, conversation.members))
        .filter(Boolean)
        .map((peer) => api.loadAccount(peer).catch(() => null)),
    )
    const accounts: Record<string, api.Account> = {}
    for (const peer of peers) if (peer) accounts[peer.uid] = peer

    setState((current) => ({
      ...current,
      conversations,
      accounts,
      friendUids: new Set(friendUids),
      pins: local.pins,
      blocks: local.blocks,
      reads: local.reads,
      hidden: local.hidden,
      conversationsLoading: false,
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
      threadCache.current.clear()
      setKeyChange(null)

      if (!user) {
        setState({ ...INITIAL, status: 'signed-out', friendUids: new Set() })
        return
      }

      try {
        let account = await api.loadAccount(user.uid)
        if (!account) {
          setState({ ...INITIAL, status: 'needs-handle', friendUids: new Set() })
          return
        }

        // Keys are created with the handle claim. This covers accounts that
        // were created before that and old vaults that still need unlocking.
        try {
          account = (await ensureChatIdentity(user.uid)) ?? account
        } catch (error) {
          console.warn('[pchat] could not prepare keys:', error)
        }

        const vault = ((await api.loadVault(user.uid)) as VaultDoc | null) ?? null
        const locked = { ...INITIAL, status: 'locked' as const, account, vault, friendUids: new Set<string>() }
        stateRef.current = locked
        setState(locked)

        // The passphrase is saved with the account, so this usually opens alone.
        if (vault?.pass) {
          await unlockWith(vault.pass).catch(() => {
            setState((current) => ({ ...current, status: 'locked' }))
          })
        }
      } catch (error) {
        console.warn('[pchat] could not open the session:', error)
        setState({ ...INITIAL, status: 'signed-out', friendUids: new Set() })
      }
    },
    [unlockWith],
  )

  useEffect(() => onAuthChange((user) => void boot(user)), [boot])

  const unlock = useCallback((passphrase: string) => unlockWith(passphrase), [unlockWith])

  const lock = useCallback(() => {
    threadCache.current.clear()
    setKeyChange(null)
    patch({ status: 'locked', keys: null, activeId: null, messages: [], lastSeen: 0, threadLoading: false })
  }, [patch])

  /* ------------------------------------------------------------- listening */

  const refresh = useCallback(async () => {
    const current = stateRef.current
    const user = userRef.current
    if (!user || current.status !== 'ready') return

    const [conversations, local] = await Promise.all([
      api.listConversations(user.uid).catch(() => current.conversations),
      api.loadLocal(user.uid).catch(() => null),
    ])

    await social.migrateLegacyConversations(user.uid, conversations).catch(() => 0)
    const friendUids = await social.listFriendUids(user.uid).catch(() => [])
    void syncInboxAllow(user.uid, friendUids).catch(() => {})

    const accounts = { ...current.accounts }
    const peers = await Promise.all(
      conversations
        .map((conversation) => api.peerUidOf(user.uid, conversation.members))
        .filter((peer) => peer && !accounts[peer])
        .map((peer) => api.loadAccount(peer).catch(() => null)),
    )
    for (const peer of peers) if (peer) accounts[peer.uid] = peer

    setState((latest) => ({
      ...latest,
      conversations,
      accounts,
      friendUids: new Set(friendUids),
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
    const decrypted = await Promise.all(
      rows.map(async (row): Promise<ChatMessage | null> => {
        const result = await api
          .decryptMessage({
            uid: user.uid,
            identity: current.keys!,
            convId: conversationId,
            row,
            accounts: stateRef.current.accounts,
            pins: stateRef.current.pins,
            loadAccount: api.loadAccount,
          })
          .catch(() => null)
        if (result?.vmSignal) return null
        return {
          id: row.id,
          from: row.from,
          at: row.at,
          text: result?.text ?? '',
          file: result?.file,
          invite: result?.invite,
          verified: result?.verified ?? false,
          editedAt: row.editedAt,
        }
      }),
    )
    const lastSeen = rows.reduce((max, row) => Math.max(max, row.at), since)
    const messages = decrypted.filter((message): message is ChatMessage => message !== null)

    return { messages, lastSeen }
  }, [])

  const pollThread = useCallback(async () => {
    const current = stateRef.current
    const user = userRef.current
    if (!user || !current.keys || !current.activeId) return
    if (threadBusy.current) {
      threadQueued.current = true
      return
    }

    threadBusy.current = true
    try {
      // Edits and deletions leave `at` untouched, so a tail-only fetch never
      // sees them. Every eighth poll re-reads the whole thread instead.
      pollTicks.current += 1
      const full = pollTicks.current % 8 === 0
      const since = full ? 0 : Math.max(0, current.lastSeen - 1)
      const { messages, lastSeen } = await loadThread(current.activeId, since)

      const known = new Set(stateRef.current.messages.map((message) => message.id))
      const fresh = messages.filter((message) => !known.has(message.id))
      const incoming = !stateRef.current.threadLoading && fresh.some((message) => message.from !== user.uid)

      if (full) {
        setState((latest) =>
          latest.activeId === current.activeId
            ? { ...latest, messages, lastSeen: Math.max(latest.lastSeen, lastSeen) }
            : latest,
        )
        if (incoming) playSound('receive')
        return
      }

      if (!fresh.length) {
        if (lastSeen > current.lastSeen) {
          setState((latest) =>
            latest.activeId === current.activeId
              ? { ...latest, lastSeen: Math.max(latest.lastSeen, lastSeen) }
              : latest,
          )
        }
        return
      }
      if (incoming) playSound('receive')

      setState((latest) => ({
        ...latest,
        messages: [...latest.messages, ...fresh].sort((a, b) => a.at - b.at),
        lastSeen,
      }))
      void api.markRead(user.uid, current.activeId, lastSeen)
    } catch (error) {
      console.warn('[pchat] could not refresh the open thread:', error)
    } finally {
      threadBusy.current = false
      if (threadQueued.current) {
        threadQueued.current = false
        window.setTimeout(() => void pollThreadRef.current(), 0)
      }
    }
  }, [loadThread])
  pollThreadRef.current = pollThread

  useEffect(() => {
    if (state.status !== 'ready') return
    // Pushes from RTDB drive updates. These timers are only a slow fallback.
    const lists = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, 60_000)
    const thread = window.setInterval(() => {
      if (document.visibilityState === 'visible') void pollThread()
    }, 60_000)
    return () => {
      window.clearInterval(lists)
      window.clearInterval(thread)
    }
  }, [state.status, pollThread, refresh])

  useEffect(() => {
    if (state.status !== 'ready') return
    function onInbox(event: Event) {
      const detail = (event as CustomEvent<{ convId?: unknown; from?: unknown; at?: unknown }>).detail
      if (!detail || typeof detail.convId !== 'string' || !detail.convId) return
      const convId = detail.convId
      const current = stateRef.current
      const conversation = current.conversations.find((entry) => entry.id === convId)
      if (!conversation) {
        void refresh()
        return
      }

      const at = typeof detail.at === 'number' && Number.isFinite(detail.at) ? detail.at : 0
      const from = typeof detail.from === 'string' ? detail.from : ''
      if (at > conversation.lastAt && from) {
        setState((latest) => ({
          ...latest,
          conversations: latest.conversations.map((entry) =>
            entry.id === convId ? { ...entry, lastAt: at, lastFrom: from } : entry,
          ),
        }))
      }

      if (current.activeId === convId) void pollThread()
    }
    window.addEventListener('plu:pchat-inbox', onInbox)
    return () => window.removeEventListener('plu:pchat-inbox', onInbox)
  }, [state.status, pollThread, refresh])

  /* ------------------------------------------------------------- chatspace */

  const openConversation = useCallback(
    async (conversationId: string) => {
      const current = stateRef.current
      const user = userRef.current
      if (!user || !current.keys) return

      const cached = threadCache.current.get(conversationId)
      setState((latest) => ({
        ...latest,
        activeId: conversationId,
        messages: cached?.messages ?? [],
        lastSeen: cached?.lastSeen ?? 0,
        threadLoading: !cached,
      }))

      try {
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
        setState((latest) =>
          latest.activeId === conversationId ? { ...latest, messages, lastSeen, threadLoading: false } : latest,
        )
        if (lastSeen) void api.markRead(user.uid, conversationId, lastSeen)
      } catch (error) {
        setState((latest) => ({ ...latest, threadLoading: false }))
        throw error
      }
    },
    [loadThread],
  )

  const closeConversation = useCallback(() => {
    setKeyChange(null)
    patch({ activeId: null, messages: [], lastSeen: 0, threadLoading: false })
  }, [patch])

  const send = useCallback(async (rawText: string) => {
    const text = rawText.trim()
    const current = stateRef.current
    const user = userRef.current
    if (!text || !user || !current.keys || !current.activeId) return

    const conversation = current.conversations.find((entry) => entry.id === current.activeId)
    if (!conversation) throw new Error('That chatspace is gone.')
    if (conversation.state !== 'open') throw new Error('This chatspace is closed.')

    const peerUid = api.peerUidOf(user.uid, conversation.members)
    const tempId = `pending_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const at = Date.now()

    // Show the message at once; the encrypted write finishes in the background.
    setState((latest) => ({
      ...latest,
      conversations: latest.conversations.map((entry) =>
        entry.id === conversation.id ? { ...entry, lastAt: at, lastFrom: user.uid } : entry,
      ),
      messages: [
        ...latest.messages,
        { id: tempId, from: user.uid, at, text, verified: true, editedAt: 0, status: 'sending' as const },
      ],
      lastSeen: Math.max(latest.lastSeen, at),
    }))
    playSound('send')

    try {
      const peer = await ensurePeerPinned(user.uid, peerUid, current.accounts[peerUid], current.pins)
      const { id, at: sentAt } = await api.sendMessage({
        uid: user.uid,
        identity: current.keys,
        conversation,
        peer,
        text,
      })

      setState((latest) => ({
        ...latest,
        conversations: latest.conversations.map((entry) =>
          entry.id === conversation.id ? { ...entry, lastAt: sentAt, lastFrom: user.uid } : entry,
        ),
        messages: latest.messages
          .map((message) =>
            message.id === tempId
              ? { id, from: user.uid, at: sentAt, text, verified: true, editedAt: 0 }
              : message,
          )
          .sort((a, b) => a.at - b.at),
        lastSeen: Math.max(latest.lastSeen, sentAt),
      }))
      void api.markRead(user.uid, conversation.id, sentAt)
    } catch (error) {
      playSound('error')
      setState((latest) => ({
        ...latest,
        messages: latest.messages.map((message) =>
          message.id === tempId ? { ...message, status: 'failed' as const } : message,
        ),
      }))
      throw error
    }
  }, [])

  const sendFile = useCallback(async (file: File, rawCaption = '') => {
    const caption = rawCaption.trim()
    const current = stateRef.current
    const user = userRef.current
    if (!user || !current.keys || !current.activeId) return
    if (file.size > filesApi.MAX_FILE_BYTES) throw new Error('Files can be up to 10 MB.')

    const conversation = current.conversations.find((entry) => entry.id === current.activeId)
    if (!conversation) throw new Error('That chatspace is gone.')
    if (conversation.state !== 'open') throw new Error('This chatspace is closed.')

    const peerUid = api.peerUidOf(user.uid, conversation.members)
    const tempId = `pending_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const at = Date.now()

    setState((latest) => ({
      ...latest,
      conversations: latest.conversations.map((entry) =>
        entry.id === conversation.id ? { ...entry, lastAt: at, lastFrom: user.uid } : entry,
      ),
      messages: [
        ...latest.messages,
        {
          id: tempId,
          from: user.uid,
          at,
          text: caption,
          verified: true,
          editedAt: 0,
          localFile: file,
          status: 'uploading' as const,
        },
      ],
      lastSeen: Math.max(latest.lastSeen, at),
    }))
    playSound('send')

    try {
      const peer = await ensurePeerPinned(user.uid, peerUid, current.accounts[peerUid], current.pins)
      const encrypted = await filesApi.encryptFile(file, conversation.id)
      const uploaded = await filesApi.uploadEncryptedFile(encrypted.bytes)
      const attachment: FileAttachment = {
        id: uploaded.id,
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
        key: encrypted.key,
        iv: encrypted.iv,
      }

      setState((latest) => ({
        ...latest,
        messages: latest.messages.map((message) =>
          message.id === tempId ? { ...message, file: attachment, status: 'sending' as const } : message,
        ),
      }))

      const { id, at: sentAt } = await api.sendMessage({
        uid: user.uid,
        identity: current.keys,
        conversation,
        peer,
        text: caption,
        file: attachment,
      })

      setState((latest) => ({
        ...latest,
        conversations: latest.conversations.map((entry) =>
          entry.id === conversation.id ? { ...entry, lastAt: sentAt, lastFrom: user.uid } : entry,
        ),
        messages: latest.messages
          .map((message) =>
            message.id === tempId
              ? {
                  id,
                  from: user.uid,
                  at: sentAt,
                  text: caption,
                  file: attachment,
                  localFile: file,
                  verified: true,
                  editedAt: 0,
                }
              : message,
          )
          .sort((a, b) => a.at - b.at),
        lastSeen: Math.max(latest.lastSeen, sentAt),
      }))
      void api.markRead(user.uid, conversation.id, sentAt)
    } catch (error) {
      playSound('error')
      setState((latest) => ({
        ...latest,
        messages: latest.messages.map((message) =>
          message.id === tempId ? { ...message, status: 'failed' as const } : message,
        ),
      }))
      throw error
    }
  }, [])

  const retryMessage = useCallback(async (id: string) => {
    const current = stateRef.current
    const user = userRef.current
    if (!user || !current.keys || !current.activeId) return

    const failed = current.messages.find((message) => message.id === id && message.status === 'failed')
    if (!failed) return
    const conversation = current.conversations.find((entry) => entry.id === current.activeId)
    if (!conversation) throw new Error('That chatspace is gone.')
    if (conversation.state !== 'open') throw new Error('This chatspace is closed.')

    const peerUid = api.peerUidOf(user.uid, conversation.members)
    const needsUpload = Boolean(failed.localFile && !failed.file)
    setState((latest) => ({
      ...latest,
      messages: latest.messages.map((message) =>
        message.id === id
          ? { ...message, status: (needsUpload ? 'uploading' : 'sending') as 'uploading' | 'sending' }
          : message,
      ),
    }))

    try {
      const peer = await ensurePeerPinned(user.uid, peerUid, current.accounts[peerUid], current.pins)
      let attachment = failed.file
      if (!attachment && failed.localFile) {
        const encrypted = await filesApi.encryptFile(failed.localFile, conversation.id)
        const uploaded = await filesApi.uploadEncryptedFile(encrypted.bytes)
        attachment = {
          id: uploaded.id,
          name: failed.localFile.name,
          size: failed.localFile.size,
          type: failed.localFile.type || 'application/octet-stream',
          key: encrypted.key,
          iv: encrypted.iv,
        }
        setState((latest) => ({
          ...latest,
          messages: latest.messages.map((message) =>
            message.id === id ? { ...message, file: attachment, status: 'sending' as const } : message,
          ),
        }))
      }

      const { id: sentId, at } = await api.sendMessage({
        uid: user.uid,
        identity: current.keys,
        conversation,
        peer,
        text: failed.text,
        file: attachment,
      })

      setState((latest) => ({
        ...latest,
        conversations: latest.conversations.map((entry) =>
          entry.id === conversation.id ? { ...entry, lastAt: at, lastFrom: user.uid } : entry,
        ),
        messages: latest.messages
          .map((message) =>
            message.id === id
              ? {
                  id: sentId,
                  from: user.uid,
                  at,
                  text: failed.text,
                  file: attachment,
                  localFile: failed.localFile,
                  verified: true,
                  editedAt: 0,
                }
              : message,
          )
          .sort((a, b) => a.at - b.at),
        lastSeen: Math.max(latest.lastSeen, at),
      }))
      playSound('send')
      void api.markRead(user.uid, conversation.id, at)
    } catch (error) {
      playSound('error')
      setState((latest) => ({
        ...latest,
        messages: latest.messages.map((message) =>
          message.id === id ? { ...message, status: 'failed' as const } : message,
        ),
      }))
      throw error
    }
  }, [])

  const editMessage = useCallback(async (id: string, rawText: string) => {
    const text = rawText.trim()
    const current = stateRef.current
    const user = userRef.current
    if (!text || !user || !current.keys || !current.activeId) return

    const message = current.messages.find((entry) => entry.id === id)
    if (!message || message.from !== user.uid) throw new Error('You can only edit your own messages.')
    if (message.status) throw new Error('Wait for this message to send before editing it.')
    if (!message.text) throw new Error('That message cannot be read, so it cannot be edited.')
    if (message.text === text) return

    const conversation = current.conversations.find((entry) => entry.id === current.activeId)
    if (!conversation) throw new Error('That chatspace is gone.')
    if (conversation.state !== 'open') throw new Error('This chatspace is closed.')

    const peerUid = api.peerUidOf(user.uid, conversation.members)
    const peer = await ensurePeerPinned(user.uid, peerUid, current.accounts[peerUid], current.pins)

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
      file: message.file,
      invite: message.invite,
    })

    setState((latest) => ({
      ...latest,
      messages: latest.messages.map((entry) =>
        entry.id === id ? { ...entry, text, editedAt } : entry,
      ),
    }))
  }, [])

  const removeFile = useCallback(async (id: string) => {
    const current = stateRef.current
    const user = userRef.current
    if (!user || !current.keys || !current.activeId) return

    const message = current.messages.find((entry) => entry.id === id)
    if (!message || message.from !== user.uid) throw new Error('You can only remove files from your own messages.')
    if (!message.file && !message.localFile) return
    if (message.status && message.status !== 'failed') {
      throw new Error('Wait for this message to send before removing its file.')
    }

    if (message.status === 'failed') {
      setState((latest) => ({
        ...latest,
        messages: message.text.trim()
          ? latest.messages.map((entry) =>
              entry.id === id ? { ...entry, file: undefined, localFile: undefined } : entry,
            )
          : latest.messages.filter((entry) => entry.id !== id),
      }))
      return
    }

    const conversation = current.conversations.find((entry) => entry.id === current.activeId)
    if (!conversation) throw new Error('That chatspace is gone.')
    if (conversation.state !== 'open') throw new Error('This chatspace is closed.')

    if (!message.text.trim()) {
      await api.deleteMessage(current.activeId, id)
      setState((latest) => ({
        ...latest,
        messages: latest.messages.filter((entry) => entry.id !== id),
      }))
      return
    }

    const peerUid = api.peerUidOf(user.uid, conversation.members)
    const peer = await ensurePeerPinned(user.uid, peerUid, current.accounts[peerUid], current.pins)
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
      text: message.text,
      file: undefined,
      invite: message.invite,
    })

    setState((latest) => ({
      ...latest,
      messages: latest.messages.map((entry) =>
        entry.id === id ? { ...entry, file: undefined, localFile: undefined, editedAt } : entry,
      ),
    }))
  }, [])

  const removeMessage = useCallback(async (id: string) => {
    const current = stateRef.current
    const user = userRef.current
    if (!user || !current.activeId) return

    const message = current.messages.find((entry) => entry.id === id)
    if (!message || message.from !== user.uid) throw new Error('You can only delete your own messages.')

    if (!message.status) await api.deleteMessage(current.activeId, id)
    setState((latest) => ({
      ...latest,
      messages: latest.messages.filter((entry) => entry.id !== id),
    }))
  }, [])

  const blockActive = useCallback(async () => {
    const current = stateRef.current
    const user = userRef.current
    if (!user || !current.activeId) return
    const conversation = current.conversations.find((entry) => entry.id === current.activeId)
    if (!conversation) return
    const peerUid = api.peerUidOf(user.uid, conversation.members)
    if (!peerUid) return

    await social.blockFriend(user.uid, peerUid)
    await refresh()
    patch({ activeId: null, messages: [], lastSeen: 0, threadLoading: false })
  }, [patch, refresh])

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
    patch({ activeId: null, messages: [], lastSeen: 0, threadLoading: false })
  }, [patch, refresh])

  const acceptFilesNotice = useCallback(async () => {
    const user = userRef.current
    if (!user) throw new Error('Sign in first.')
    await filesApi.acceptFilesNotice(user.uid)
    patch({ filesNoticeAccepted: true })
  }, [patch])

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

  useEffect(() => {
    if (!state.activeId) return
    threadCache.current.set(state.activeId, { messages: state.messages, lastSeen: state.lastSeen })
  }, [state.activeId, state.messages, state.lastSeen])

  const active = state.conversations.find((conversation) => conversation.id === state.activeId) ?? null
  const activePeerUid = active && state.account ? api.peerUidOf(state.account.uid, active.members) : ''

  return {
    ...state,
    active,
    activePeerUid,
    keyChange,
    unlock,
    lock,
    refresh,
    openConversation,
    closeConversation,
    send,
    sendFile,
    retryMessage,
    editMessage,
    removeFile,
    removeMessage,
    blockActive,
    unblock,
    removeActive,
    safetyFor,
    acceptKeyChange,
    acceptFilesNotice,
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
