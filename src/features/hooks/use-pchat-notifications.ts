import { useCallback, useEffect, useRef, useState } from 'react'
import { onAuthChange, type CloudUser } from '@/lib/cloud-store'
import { play as playSound } from '@/features/lib/playables/sound'
import * as api from '@/features/lib/pchat/api'
import { ensureChatIdentity } from '@/features/lib/pchat/identity'
import {
  getPchatRtdbDatabaseUrl,
  getPchatRtdbToken,
  syncInboxAllow,
  type PchatInboxPush,
} from '@/features/lib/pchat/notify'
import type { ChatInvite } from '@/features/lib/social/chat-invite'
import { listFriendUids } from '@/features/lib/social/api'
import {
  importIdentity,
  unwrapVault,
  type Identity,
  type VaultDoc,
} from '@/features/lib/pchat/crypto'

export type PchatToastNotice = {
  id: string
  convId: string
  from: string
  name: string
  handle: string
  photoUrl: string
  text: string
  invite?: ChatInvite
  at: number
}

type NotifySession = {
  uid: string
  account: api.Account
  identity: Identity | null
  accounts: Record<string, api.Account>
  pins: Record<string, api.Pin[]>
  blocks: Set<string>
  hidden: Set<string>
}

const NEW_CONVERSATION_WINDOW_MS = 5000
const ALLOW_REFRESH_MS = 5 * 60_000

function tokenExpiryMs(token: string): number {
  try {
    const segment = token.split('.')[1]
    if (!segment) return 0
    const base64 = segment.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    const payload = JSON.parse(atob(padded)) as { exp?: unknown }
    return typeof payload.exp === 'number' && Number.isFinite(payload.exp)
      ? payload.exp * 1000
      : 0
  } catch {
    return 0
  }
}

function toInboxPush(key: string, value: unknown): PchatInboxPush | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const convId = typeof raw.convId === 'string' && raw.convId ? raw.convId : key
  const from = typeof raw.from === 'string' ? raw.from : ''
  const at = typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : 0
  if (!convId || !from || !at) return null
  return { convId, from, at }
}

export function usePchatNotifications(hidden = false) {
  const [toast, setToast] = useState<PchatToastNotice | null>(null)
  const [connectedUid, setConnectedUid] = useState<string | null>(null)
  const hiddenRef = useRef(hidden)
  hiddenRef.current = hidden
  const userRef = useRef<CloudUser | null>(null)
  const sessionRef = useRef<NotifySession | null>(null)
  const baselineRef = useRef(new Map<string, number>())
  const startedAtRef = useRef(Date.now())
  const bootGen = useRef(0)

  const boot = useCallback(async (user: CloudUser | null) => {
    const run = ++bootGen.current
    userRef.current = user
    sessionRef.current = null
    baselineRef.current = new Map()
    startedAtRef.current = Date.now()
    setConnectedUid(null)
    if (!user) {
      setToast(null)
      return
    }

    try {
      let account = await api.loadAccount(user.uid)
      if (!account || run !== bootGen.current || userRef.current?.uid !== user.uid) return

      try {
        account = (await ensureChatIdentity(user.uid)) ?? account
      } catch (error) {
        console.warn('[pchat-toast] could not prepare keys:', error)
      }
      if (run !== bootGen.current || userRef.current?.uid !== user.uid) return

      const vault = ((await api.loadVault(user.uid).catch(() => null)) as VaultDoc | null) ?? null
      let identity: Identity | null = null
      if (vault?.pass) {
        try {
          const parsed = await unwrapVault(user.uid, vault.pass, vault)
          identity = await importIdentity(parsed)
        } catch (error) {
          console.warn('[pchat-toast] could not unlock saved keys:', error)
        }
      }
      if (run !== bootGen.current || userRef.current?.uid !== user.uid) return

      const local = await api.loadLocal(user.uid).catch(() => ({
        pins: {} as Record<string, api.Pin[]>,
        blocks: new Set<string>(),
        reads: {} as Record<string, number>,
        hidden: new Set<string>(),
      }))
      if (run !== bootGen.current || userRef.current?.uid !== user.uid) return

      // One read at sign-in gives the baseline for old conversations and the
      // friend list used for the inbox allow list. After this, pushes arrive
      // over RTDB instead of polling Firestore.
      const [conversations, friendUids] = await Promise.all([
        api.listConversations(user.uid).catch(() => [] as api.Conversation[]),
        listFriendUids(user.uid).catch(() => null),
      ])
      if (run !== bootGen.current || userRef.current?.uid !== user.uid) return

      baselineRef.current = new Map(
        conversations.map((conversation) => [conversation.id, conversation.lastAt || 0]),
      )
      startedAtRef.current = Date.now()
      if (friendUids) {
        await syncInboxAllow(user.uid, friendUids).catch(() => {})
        if (run !== bootGen.current || userRef.current?.uid !== user.uid) return
      }

      sessionRef.current = {
        uid: user.uid,
        account,
        identity,
        accounts: {},
        pins: local.pins,
        blocks: local.blocks,
        hidden: local.hidden,
      }
      setConnectedUid(user.uid)
    } catch (error) {
      console.warn('[pchat-toast] could not start message watch:', error)
    }
  }, [])

  useEffect(() => onAuthChange((user) => void boot(user)), [boot])

  useEffect(() => {
    if (hidden) setToast(null)
  }, [hidden])

  useEffect(() => {
    if (!connectedUid) return
    const uid = connectedUid
    let closed = false
    let source: EventSource | null = null
    let reconnectTimer: number | null = null
    let refreshTimer: number | null = null
    let allowTimer: number | null = null
    let attempts = 0
    let allowRequestedAt = 0
    let queue: Promise<void> = Promise.resolve()
    const inboxCache = new Map<string, Record<string, unknown>>()

    function clearConnTimers() {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer)
        refreshTimer = null
      }
    }

    function scheduleReconnect(delayMs?: number) {
      if (closed || reconnectTimer !== null) return
      const wait = delayMs ?? Math.min(30_000, 1500 * 2 ** Math.min(attempts++, 5))
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null
        void connect()
      }, wait)
    }

    async function processInboxPush(event: PchatInboxPush) {
      const session = sessionRef.current
      if (closed || !session || session.uid !== uid || event.from === session.uid) return
      if (session.blocks.has(event.from) || session.hidden.has(event.convId)) return

      const baseline = baselineRef.current
      const since = baseline.get(event.convId) ?? 0
      if (event.at <= since) return

      // The chat page is visible and loads its own thread. Advance the
      // baseline so this does not toast later, and avoid a Firestore read.
      if (hiddenRef.current) {
        baseline.set(event.convId, event.at)
        return
      }

      // Fetch just around the pushed timestamp. Starting at 0 could return
      // the oldest 300 rows of a long history instead of the new message.
      const fetchSince = Math.max(0, event.at - 1)
      let rows: api.MessageRow[]
      try {
        rows = await api.loadMessages(session.uid, event.convId, fetchSince)
      } catch {
        return
      }
      if (closed || sessionRef.current !== session) return

      const incoming = rows
        .filter((row) => row.from !== session.uid)
        .sort((a, b) => a.at - b.at)
      const newestAt = Math.max(event.at, since, ...rows.map((row) => row.at))
      baseline.set(event.convId, newestAt)
      if (!incoming.length || hiddenRef.current) return

      const latest = incoming[incoming.length - 1]
      const peerUid = latest.from
      let peer: api.Account | undefined = session.accounts[peerUid]
      if (!peer) {
        peer = (await api.loadAccount(peerUid).catch(() => null)) ?? undefined
        if (peer) session.accounts[peerUid] = peer
      }
      if (closed || sessionRef.current !== session) return

      let body = ''
      let invite: ChatInvite | undefined
      if (session.identity && peer) {
        const result = await api
          .decryptMessage({
            uid: session.uid,
            identity: session.identity,
            convId: event.convId,
            row: latest,
            accounts: session.accounts,
            pins: session.pins,
            loadAccount: api.loadAccount,
          })
          .catch(() => null)
        if (result?.vmSignal) return
        body = result?.text ?? ''
        invite = result?.invite
      }

      if (closed || hiddenRef.current) return
      playSound('notify')
      setToast({
        id: `${latest.id}:${Date.now()}`,
        convId: event.convId,
        from: peerUid,
        name: peer?.name || peer?.handle || 'Someone',
        handle: peer?.handle || '',
        photoUrl: peer?.photoUrl || '',
        text: body || 'New encrypted message',
        ...(invite ? { invite } : {}),
        at: latest.at,
      })
    }

    function eventsFromPayload(kind: 'put' | 'patch', payload: { path?: unknown; data?: unknown }) {
      const segments =
        typeof payload.path === 'string' ? payload.path.split('/').filter(Boolean) : []
      const data = payload.data
      const touched = new Map<string, unknown>()

      if (!segments.length) {
        if (data === null) {
          inboxCache.clear()
          return []
        }
        if (!data || typeof data !== 'object') return []
        if (kind === 'put') inboxCache.clear()
        for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
          if (value === null) {
            inboxCache.delete(key)
            continue
          }
          if (!value || typeof value !== 'object') continue
          const next = { ...(inboxCache.get(key) ?? {}), ...(value as Record<string, unknown>) }
          inboxCache.set(key, next)
          touched.set(key, next)
        }
      } else {
        const key = segments[0]
        if (segments.length === 1) {
          if (data === null) {
            inboxCache.delete(key)
            return []
          }
          if (!data || typeof data !== 'object') return []
          const next = { ...(inboxCache.get(key) ?? {}), ...(data as Record<string, unknown>) }
          inboxCache.set(key, next)
          touched.set(key, next)
        } else if (segments.length === 2) {
          const field = segments[1]
          const next = { ...(inboxCache.get(key) ?? {}) }
          if (data === null) delete next[field]
          else next[field] = data
          inboxCache.set(key, next)
          touched.set(key, next)
        }
      }

      const events: PchatInboxPush[] = []
      for (const [key, value] of touched) {
        const event = toInboxPush(key, value)
        if (event) events.push(event)
      }
      return events
    }

    async function handleStreamData(kind: 'put' | 'patch', raw: string) {
      if (closed) return
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        return
      }
      if (!parsed || typeof parsed !== 'object') return
      const payload = parsed as { path?: unknown; data?: unknown }
      const events = eventsFromPayload(kind, payload)

      for (const event of events) {
        const existing = baselineRef.current.get(event.convId)
        if (existing !== undefined && event.at <= existing) continue
        if (existing === undefined) {
          if (event.at < startedAtRef.current - NEW_CONVERSATION_WINDOW_MS) {
            baselineRef.current.set(event.convId, event.at)
            continue
          }
          baselineRef.current.set(event.convId, 0)
        }
        // ChatPage watches this event too, so an open thread can fetch at once.
        window.dispatchEvent(
          new CustomEvent<PchatInboxPush>('plu:pchat-inbox', { detail: event }),
        )
        await processInboxPush(event)
      }
    }

    async function refreshAllow() {
      if (closed) return
      const now = Date.now()
      if (now - allowRequestedAt < 30_000) return
      allowRequestedAt = now
      const session = sessionRef.current
      if (!session || session.uid !== uid) return
      const friendUids = await listFriendUids(uid).catch(() => null)
      if (!friendUids || closed) return
      await syncInboxAllow(uid, friendUids).catch(() => {})
    }

    function onVisibilityOrFocus() {
      if (document.visibilityState === 'visible') void refreshAllow()
    }

    async function connect() {
      if (closed) return
      let token: string
      let databaseUrl: string
      try {
        ;[token, databaseUrl] = await Promise.all([
          getPchatRtdbToken(),
          getPchatRtdbDatabaseUrl(),
        ])
      } catch {
        scheduleReconnect()
        return
      }
      if (closed) return

      if (source) {
        const old = source
        source = null
        old.close()
      }

      const url = `${databaseUrl}/pchat_inbox/${encodeURIComponent(uid)}.json?auth=${encodeURIComponent(token)}`
      const es = new EventSource(url)
      source = es

      es.addEventListener('open', () => {
        attempts = 0
      })

      const enqueue = (kind: 'put' | 'patch', event: Event) => {
        const data = (event as MessageEvent<string>).data
        if (typeof data !== 'string') return
        queue = queue
          .then(() => handleStreamData(kind, data))
          .catch((error) => {
            console.warn('[pchat-toast] stream update failed:', error)
          })
      }
      es.addEventListener('put', (event) => enqueue('put', event))
      es.addEventListener('patch', (event) => enqueue('patch', event))

      const handlePermissionClosed = () => {
        if (closed || source !== es) return
        source = null
        es.close()
        clearConnTimers()
        scheduleReconnect()
      }
      es.addEventListener('cancel', handlePermissionClosed)
      es.addEventListener('auth_revoked', handlePermissionClosed)

      es.addEventListener('error', () => {
        if (closed || source !== es) return
        source = null
        es.close()
        clearConnTimers()
        scheduleReconnect()
      })

      const expiry = tokenExpiryMs(token)
      const reconnectAt = expiry
        ? Math.max(30_000, expiry - Date.now() - 60_000)
        : 45 * 60_000
      refreshTimer = window.setTimeout(() => {
        if (closed || source !== es) return
        source = null
        es.close()
        clearConnTimers()
        void connect()
      }, reconnectAt)
    }

    void connect()
    allowTimer = window.setInterval(() => void refreshAllow(), ALLOW_REFRESH_MS)
    window.addEventListener('focus', onVisibilityOrFocus)
    document.addEventListener('visibilitychange', onVisibilityOrFocus)

    return () => {
      closed = true
      clearConnTimers()
      if (allowTimer !== null) window.clearInterval(allowTimer)
      window.removeEventListener('focus', onVisibilityOrFocus)
      document.removeEventListener('visibilitychange', onVisibilityOrFocus)
      source?.close()
      source = null
    }
  }, [connectedUid])

  const dismiss = useCallback(() => setToast(null), [])

  return { toast, dismiss }
}
