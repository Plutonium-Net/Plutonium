import { useCallback, useEffect, useRef, useState } from 'react'
import { onAuthChange, type CloudUser } from '@/lib/cloud-store'
import { listConversations, loadAccount, peerUidOf, type Account } from '@/features/lib/pchat/api'
import { ensureChatIdentity } from '@/features/lib/pchat/identity'
import { syncInboxAllow } from '@/features/lib/pchat/notify'
import { syncPresenceSharing } from '@/features/lib/presence/tracker'
import * as api from '@/features/lib/social/api'

export type SocialStatus = 'signed-out' | 'loading' | 'needs-handle' | 'ready'

type SocialState = {
  status: SocialStatus
  account: Account | null
  friends: api.Friend[]
  requests: api.FriendRequest[]
  sent: api.SentRequest[]
  settings: api.SocialSettings
  directory: api.DirectoryUser[]
  listed: boolean
}

const SOCIAL_REFRESH_MS = 5 * 60_000

const INITIAL: SocialState = {
  status: 'loading',
  account: null,
  friends: [],
  requests: [],
  sent: [],
  settings: { dmsOff: false },
  directory: [],
  listed: true,
}

export function useSocial() {
  const [state, setState] = useState<SocialState>(INITIAL)
  const stateRef = useRef(state)
  stateRef.current = state
  const userRef = useRef<CloudUser | null>(null)

  const loadLists = useCallback(async (uid: string, withDirectory = true) => {
    // Opening Friends also converts any old open chatspace into this side of a
    // friend edge, so stale sent requests can be hidden while chatting.
    const conversations = await listConversations(uid).catch(() => [])
    await api.migrateLegacyConversations(uid, conversations).catch(() => 0)
    const chatting = new Set(
      conversations
        .filter((conversation) => conversation.state === 'open')
        .map((conversation) => peerUidOf(uid, conversation.members))
        .filter(Boolean),
    )

    const [friends, incoming, sent, settings, directory] = await Promise.all([
      api.listFriends(uid),
      api.listIncoming(uid),
      api.listSent(uid),
      api.loadSettings(uid),
      withDirectory ? api.listDirectory(uid) : Promise.resolve(null),
    ])
    void syncInboxAllow(uid, friends.map((friend) => friend.uid)).catch(() => {})
    const friendIds = new Set(friends.map((friend) => friend.uid))
    return {
      friends,
      requests: incoming.filter((request) => !friendIds.has(request.from) && request.from !== uid),
      sent: sent.filter(
        (request) => !friendIds.has(request.id) && !chatting.has(request.id) && request.id !== uid,
      ),
      settings,
      directory: directory ?? stateRef.current.directory,
    }
  }, [])

  const boot = useCallback(
    async (user: CloudUser | null) => {
      userRef.current = user
      if (!user) {
        setState({ ...INITIAL, status: 'signed-out' })
        return
      }

      setState({ ...INITIAL, status: 'loading' })
      try {
        let account = await loadAccount(user.uid)
        if (!account) {
          setState({ ...INITIAL, status: 'needs-handle' })
          return
        }

        // Keys are created with the handle, but existing accounts may predate
        // that step. This only writes keys when none exist yet.
        try {
          account = (await ensureChatIdentity(user.uid)) ?? account
        } catch (error) {
          console.warn('[social] could not prepare chat identity:', error)
        }
        account = await api.syncOwnAccount(account).catch(() => account as Account)
        const listed = await api.ensureDirectoryEntry(account).catch(() => true)

        const lists = await loadLists(user.uid)
        setState({ status: 'ready', account, ...lists, listed })
      } catch (error) {
        console.warn('[social] could not open members:', error)
        setState((current) => ({ ...current, status: 'ready' }))
      }
    },
    [loadLists],
  )

  useEffect(() => onAuthChange((user) => void boot(user)), [boot])

  const refresh = useCallback(async () => {
    const user = userRef.current
    const current = stateRef.current
    if (!user || current.status !== 'ready') return

    const [account, lists] = await Promise.all([
      loadAccount(user.uid).catch(() => current.account),
      loadLists(user.uid, false).catch(() => null),
    ])
    if (!lists) return

    setState((latest) => ({ ...latest, account: account ?? latest.account, ...lists }))
  }, [loadLists])

  const refreshDirectory = useCallback(async () => {
    const user = userRef.current
    if (!user) return
    const directory = await api.listDirectory(user.uid, { fresh: true }).catch(() => null)
    if (directory) setState((latest) => ({ ...latest, directory }))
  }, [])

  useEffect(() => {
    if (state.status !== 'ready') return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, SOCIAL_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [state.status, refresh])

  const lookup = useCallback(async (raw: string) => {
    const user = userRef.current
    if (!user) throw new Error('Sign in first.')
    return api.lookupHandle(raw, user.uid)
  }, [])

  const sendRequest = useCallback(
    async (peer: Account) => {
      const current = stateRef.current
      if (!current.account) throw new Error('Claim a handle first.')
      if (current.friends.some((friend) => friend.uid === peer.uid)) throw new Error('You are already members.')
      if (current.requests.some((request) => request.from === peer.uid)) {
        throw new Error('They already sent you a request. Accept it instead.')
      }
      await api.sendFriendRequest({ from: current.account, to: peer, convId: crypto.randomUUID() })
      await refresh()
    },
    [refresh],
  )

  const acceptRequest = useCallback(
    async (request: api.FriendRequest) => {
      const current = stateRef.current
      if (!current.account) return ''
      const convId = await api.acceptFriendRequest(current.account.uid, request)
      await refresh()
      return convId
    },
    [refresh],
  )

  const declineRequest = useCallback(
    async (request: api.FriendRequest) => {
      const user = userRef.current
      if (!user) return
      await api.declineFriendRequest(user.uid, request.from)
      await refresh()
    },
    [refresh],
  )

  const cancelRequest = useCallback(
    async (request: api.SentRequest) => {
      const user = userRef.current
      if (!user) return
      await api.cancelFriendRequest(user.uid, request.id)
      await refresh()
    },
    [refresh],
  )

  const unfriend = useCallback(
    async (peerUid: string) => {
      const user = userRef.current
      if (!user) return
      await api.unfriend(user.uid, peerUid)
      await refresh()
    },
    [refresh],
  )

  const openDirectMessage = useCallback(async (peerUid: string) => {
    const user = userRef.current
    if (!user) throw new Error('Sign in first.')
    return api.ensureDirectConversation(user.uid, peerUid)
  }, [])

  const updateSettings = useCallback(async (changes: Partial<api.SocialSettings>) => {
    const current = stateRef.current
    const user = userRef.current
    if (!user || !current.account) throw new Error('Sign in first.')
    const next = { ...current.settings, ...changes }
    await api.saveSettings(user.uid, next)
    setState((latest) => ({ ...latest, settings: next }))
  }, [])

  const setShareActivity = useCallback(async (value: boolean) => {
    const current = stateRef.current
    if (!current.account) throw new Error('Sign in first.')
    const updated = await api.setShareActivity(current.account, value)
    setState((latest) => ({ ...latest, account: updated }))
    syncPresenceSharing(updated.shareActivity === true)
  }, [])

  const setListed = useCallback(async (value: boolean) => {
    const current = stateRef.current
    if (!current.account) throw new Error('Sign in first.')
    await api.setDirectoryListed(current.account, value)
    setState((latest) => ({ ...latest, listed: value, directory: latest.directory }))
  }, [])

  return {
    ...state,
    refresh,
    refreshDirectory,
    lookup,
    sendRequest,
    acceptRequest,
    declineRequest,
    cancelRequest,
    unfriend,
    openDirectMessage,
    updateSettings,
    setShareActivity,
    setListed,
  }
}
