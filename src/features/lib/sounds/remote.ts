/*
 * Remote soundboard: plays a clip on an open friend's Plutonium client.
 *
 * The sender writes one short ping to RTDB under the friend's uid. Every open
 * client polls its own list, plays each fresh ping from a friend, then removes
 * it. It uses the same Worker RTDB gateway and token as presence.
 */
import { currentSession, onAuthChange } from '@/lib/cloud-store'
import { pushToast } from '@/lib/toast'
import { loadAccount } from '@/features/lib/pchat/api'
import { getRtdbToken } from '@/features/lib/presence/api'
import { listFriendUids } from '@/features/lib/social/api'
import { isBlockRemoteImages, isBlockRemoteSounds, subscribeFriendsPermissions } from '@/lib/friends-permissions'

const WORKER_URL = 'https://api.plutoniumnet.work'
const POLL_MS = 2500
const PING_TTL_MS = 60_000
const FRIEND_REFRESH_MS = 5 * 60_000
const MAX_SEEN = 300
const OPEN_HEARTBEAT_MS = 15_000
const OPEN_STALE_MS = 45_000
const OPEN_POLL_MS = 5_000
export const ACCESS_DENIED_SOUND =
  'https://api.plutoniumnet.work/soundboard/asset?u=%2Fmedia%2Fsounds%2Faccess-denied_Is238Ly.mp3'

export type RemoteSoundPing = {
  id: string
  from: string
  fromName: string
  name: string
  sound: string
  at: number
  denied: boolean
}

function listUrl(uid: string, token: string) {
  return `${WORKER_URL}/rtdb/soundboard_ping/${encodeURIComponent(uid)}?auth=${encodeURIComponent(token)}`
}

function entryUrl(uid: string, id: string, token: string) {
  return `${WORKER_URL}/rtdb/soundboard_ping/${encodeURIComponent(uid)}/${encodeURIComponent(id)}?auth=${encodeURIComponent(token)}`
}

function openUrl(uid: string, token: string) {
  return `${WORKER_URL}/rtdb/soundboard_open/${encodeURIComponent(uid)}?auth=${encodeURIComponent(token)}`
}

async function writeOpen(uid: string, token: string) {
  await fetch(openUrl(uid, token), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      at: Date.now(),
      blocked: isBlockRemoteSounds(),
      imagesBlocked: isBlockRemoteImages(),
    }),
    cache: 'no-store',
  }).catch(() => {})
}

/** Reads the open client record of a friend: online state and block flags. */
export async function fetchOpenFlags(
  uid: string,
  token: string,
): Promise<{ open: boolean; blocked: boolean; imagesBlocked: boolean }> {
  try {
    const response = await fetch(openUrl(uid, token), { cache: 'no-store' })
    if (!response.ok) return { open: false, blocked: false, imagesBlocked: false }
    const body = (await response.json().catch(() => null)) as {
      at?: unknown
      blocked?: unknown
      imagesBlocked?: unknown
    } | null
    const at = typeof body?.at === 'number' && Number.isFinite(body.at) ? body.at : 0
    return {
      open: at > 0 && Date.now() - at <= OPEN_STALE_MS,
      blocked: body?.blocked === true,
      imagesBlocked: body?.imagesBlocked === true,
    }
  } catch {
    return { open: false, blocked: false, imagesBlocked: false }
  }
}

async function clearOpen(uid: string, token: string) {
  await fetch(openUrl(uid, token), {
    method: 'DELETE',
    keepalive: true,
    cache: 'no-store',
  }).catch(() => {})
}

/**
 * Watches which friends have an open Plutonium client. This does not depend on
 * the activity-sharing switch.
 */
export function subscribeOpenClients(
  uids: string[],
  listener: (open: Set<string>) => void,
): () => void {
  const list = [...new Set(uids.filter((uid) => typeof uid === 'string' && uid))]
  let stopped = false
  let timer: number | null = null
  let polling = false
  let last = ''

  async function poll() {
    if (stopped || polling) return
    if (!list.length) {
      if (last !== '') {
        last = ''
        listener(new Set())
      }
      return
    }
    polling = true
    try {
      let token: string
      try {
        token = await getRtdbToken()
      } catch {
        return
      }
      if (stopped) return
      const rows = await Promise.all(
        list.map(async (uid) => {
          try {
            const response = await fetch(openUrl(uid, token), { cache: 'no-store' })
            if (!response.ok) return [uid, false] as const
            const body = (await response.json().catch(() => null)) as { at?: unknown } | null
            const at = typeof body?.at === 'number' && Number.isFinite(body.at) ? body.at : 0
            return [uid, at > 0 && Date.now() - at <= OPEN_STALE_MS] as const
          } catch {
            return [uid, false] as const
          }
        }),
      )
      if (stopped) return
      const open = new Set(rows.filter(([, online]) => online).map(([uid]) => uid))
      const key = [...open].sort().join('\n')
      if (key === last) return
      last = key
      listener(open)
    } finally {
      polling = false
    }
  }

  void poll()
  timer = window.setInterval(() => void poll(), OPEN_POLL_MS)

  return () => {
    stopped = true
    if (timer !== null) window.clearInterval(timer)
  }
}

function parsePing(id: string, raw: unknown): RemoteSoundPing | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const from = typeof record.from === 'string' ? record.from : ''
  const name = typeof record.name === 'string' ? record.name.slice(0, 120) : ''
  const sound = typeof record.sound === 'string' ? record.sound : ''
  const at = typeof record.at === 'number' && Number.isFinite(record.at) ? record.at : 0
  if (!from || !name || !sound || !at) return null
  return {
    id,
    from,
    fromName:
      typeof record.fromName === 'string' && record.fromName.trim()
        ? record.fromName.trim().slice(0, 80)
        : 'A friend',
    name,
    sound,
    at,
    denied: record.denied === true,
  }
}

/** Sends one sound to the friend's open client. */
export async function sendSoundToClient(
  peerUid: string,
  sound: { name: string; sound: string },
): Promise<void> {
  const user = currentSession()
  if (!user) throw new Error("Sign in to play sounds on a friend's client.")
  if (!peerUid || peerUid === user.uid) throw new Error('Pick a friend first.')
  if (!sound.sound) throw new Error('This sound has no audio.')

  const token = await getRtdbToken()
  const flags = await fetchOpenFlags(peerUid, token)
  if (flags.blocked) {
    playAccessDenied(1)
    pushToast('ACCESS DENIED — this friend turned off soundboard sounds.', 'block')
    throw new Error('ACCESS DENIED')
  }
  const account = await loadAccount(user.uid).catch(() => null)
  const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  const payload = {
    from: user.uid,
    fromName: account?.name || account?.handle || user.displayName || 'A friend',
    name: sound.name.slice(0, 120),
    sound: sound.sound,
    at: Date.now(),
  }

  const response = await fetch(entryUrl(peerUid, id, token), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Could not send the sound (${response.status})`)
}

/** Answers a blocked sound with ACCESS DENIED, sent to the friend's client. */
async function sendAccessDenied(peerUid: string, senderUid: string, senderName: string, token: string) {
  const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  const payload = {
    from: senderUid,
    fromName: senderName,
    name: 'ACCESS DENIED',
    sound: ACCESS_DENIED_SOUND,
    at: Date.now(),
    denied: true,
  }
  await fetch(entryUrl(peerUid, id, token), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
  }).catch(() => {})
}

/* Autoplay is often blocked before the first click. Pending clips play on the
 * first gesture in the page instead of being lost. */
const pendingClips: { ping: RemoteSoundPing; volume: number }[] = []
let gestureBound = false

/** Plays the ACCESS DENIED soundbite on this client at full volume. */
export function playAccessDenied(volume = 1) {
  playClip(
    {
      id: `access_denied_${Date.now()}`,
      from: '',
      fromName: '',
      name: 'ACCESS DENIED',
      sound: ACCESS_DENIED_SOUND,
      at: Date.now(),
      denied: true,
    },
    volume,
  )
}

function playClip(ping: RemoteSoundPing, volume = 1) {
  const level = Math.min(1, Math.max(0, volume))
  let audio: HTMLAudioElement
  try {
    audio = new Audio(ping.sound)
  } catch {
    return
  }
  audio.volume = level
  void audio.play().catch(() => {
    if (!pendingClips.some((item) => item.ping.id === ping.id)) pendingClips.push({ ping, volume: level })
    if (gestureBound) return
    gestureBound = true
    const flush = () => {
      window.removeEventListener('pointerdown', flush)
      window.removeEventListener('keydown', flush)
      gestureBound = false
      const queued = pendingClips.splice(0)
      for (const item of queued) {
        const next = new Audio(item.ping.sound)
        next.volume = item.volume
        void next.play().catch(() => {})
      }
    }
    window.addEventListener('pointerdown', flush, { once: true })
    window.addEventListener('keydown', flush, { once: true })
  })
}

/**
 * Listens for incoming sound pings on this account and plays them. Mounted
 * once in the app shell, so any open page can receive a sound.
 */
export function startSoundboardListener(): () => void {
  let stopped = false
  let uid = ''
  let polling = false
  let timer: number | null = null
  let heartbeatTimer: number | null = null
  let heartbeatToken = ''
  let selfName = 'A friend'
  let friendsFor = ''
  let friendsAt = 0
  let friendSet = new Set<string>()
  let friendsRequest: Promise<Set<string>> | null = null
  const seen = new Set<string>()

  async function loadFriendsFor(targetUid: string): Promise<Set<string>> {
    if (friendsFor === targetUid && Date.now() - friendsAt < FRIEND_REFRESH_MS) return friendSet
    if (friendsRequest) return friendsRequest
    friendsRequest = listFriendUids(targetUid)
      .then((list) => {
        const set = new Set(list)
        if (targetUid === uid) {
          friendsFor = targetUid
          friendsAt = Date.now()
          friendSet = set
        }
        return set
      })
      .catch(() => friendSet)
      .finally(() => {
        friendsRequest = null
      })
    return friendsRequest
  }

  async function removePing(targetUid: string, id: string, token: string) {
    await fetch(entryUrl(targetUid, id, token), {
      method: 'DELETE',
      keepalive: true,
      cache: 'no-store',
    }).catch(() => {})
  }

  async function poll() {
    if (stopped || polling || !uid) return
    polling = true
    const liveUid = uid
    try {
      let token: string
      try {
        token = await getRtdbToken()
      } catch {
        return
      }
      if (stopped || liveUid !== uid) return

      const response = await fetch(listUrl(liveUid, token), { cache: 'no-store' })
      if (!response.ok) return
      const body = (await response.json().catch(() => null)) as unknown
      if (stopped || liveUid !== uid) return
      if (!body || typeof body !== 'object') return

      for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
        const ping = parsePing(key, value)
        if (!ping) continue
        if (seen.has(ping.id)) {
          void removePing(liveUid, ping.id, token)
          continue
        }
        if (Date.now() - ping.at > PING_TTL_MS || ping.from === liveUid) {
          seen.add(ping.id)
          void removePing(liveUid, ping.id, token)
          continue
        }

        const friends = await loadFriendsFor(liveUid)
        if (stopped || liveUid !== uid) return
        seen.add(ping.id)
        if (seen.size > MAX_SEEN) {
          const first = seen.values().next().value
          if (typeof first === 'string') seen.delete(first)
        }
        void removePing(liveUid, ping.id, token)

        if (!friends.has(ping.from)) continue
        if (ping.denied) {
          // A friend blocked this sound. Tell this sender ACCESS DENIED at full volume.
          playClip(ping, 1)
          pushToast(`ACCESS DENIED — ${ping.fromName} turned off soundboard sounds.`, 'block')
          continue
        }
        if (isBlockRemoteSounds()) {
          void sendAccessDenied(ping.from, liveUid, selfName, token)
          continue
        }
        playClip(ping)
        pushToast(`${ping.fromName} played "${ping.name}" on your client`, 'graphic_eq')
      }
    } catch {
      // The next poll tries again.
    } finally {
      polling = false
    }
  }

  function stopPolling() {
    if (timer !== null) {
      window.clearInterval(timer)
      timer = null
    }
  }

  function stopHeartbeat() {
    if (heartbeatTimer !== null) {
      window.clearInterval(heartbeatTimer)
      heartbeatTimer = null
    }
  }

  async function beatOpen(liveUid: string) {
    if (stopped || liveUid !== uid) return
    try {
      heartbeatToken = await getRtdbToken()
    } catch {
      return
    }
    if (stopped || liveUid !== uid) return
    await writeOpen(liveUid, heartbeatToken)
  }

  function startHeartbeat(liveUid: string) {
    stopHeartbeat()
    void beatOpen(liveUid)
    heartbeatTimer = window.setInterval(() => void beatOpen(liveUid), OPEN_HEARTBEAT_MS)
  }

  function handlePageHide() {
    if (uid && heartbeatToken) void clearOpen(uid, heartbeatToken)
  }

  const stopPermissions = subscribeFriendsPermissions(() => {
    if (uid) void beatOpen(uid)
  })

  const stopAuth = onAuthChange((user) => {
    const nextUid = user?.uid ?? ''
    if (nextUid === uid) return
    if (uid && heartbeatToken) void clearOpen(uid, heartbeatToken)
    stopPolling()
    stopHeartbeat()
    uid = nextUid
    heartbeatToken = ''
    selfName = user?.displayName || 'A friend'
    seen.clear()
    friendsFor = ''
    friendsAt = 0
    friendSet = new Set()
    if (!uid) {
      return
    }
    const liveUid = uid
    void loadAccount(liveUid)
      .then((account) => {
        if (liveUid === uid) selfName = account?.name || account?.handle || selfName
      })
      .catch(() => {})
    void poll()
    timer = window.setInterval(() => void poll(), POLL_MS)
    startHeartbeat(uid)
  })

  window.addEventListener('pagehide', handlePageHide)

  return () => {
    stopped = true
    stopPermissions()
    stopAuth()
    stopPolling()
    stopHeartbeat()
    window.removeEventListener('pagehide', handlePageHide)
    if (uid && heartbeatToken) void clearOpen(uid, heartbeatToken)
  }
}
