/**
 * Presence tracker. It publishes one activity at a time to RTDB while the
 * signed-in account has "Share my activity" on. Page hooks report foreground
 * activity; radio and music are detected from the global players.
 */
import { currentSession, getPathDoc, onAuthChange } from '@/lib/cloud-store'
import { getMusicPlayer, subscribeMusicPlayer, trackOf } from '@/lib/music/player'
import { getRadioPlayer, subscribeRadioPlayer } from '@/lib/radio/player'
import { listFriends } from '@/lib/social/api'
import { clearPresence, clearPresenceKeepalive, getRtdbToken, writePresence } from './api'
import {
  PRESENCE_HEARTBEAT_MS,
  normalizeActivityInput,
  type PresenceActivityInput,
  type PresencePayload,
} from './types'

const DEBOUNCE_MS = 700
const VISIBILITY_REFRESH_MS = 5 * 60_000

let startedCount = 0
let authUnsub: (() => void) | null = null
let radioUnsub: (() => void) | null = null
let musicUnsub: (() => void) | null = null

let generation = 0
let activeUid: string | null = null
let sharing = false
let visibleTo: string[] = []
let visibleLoadedAt = 0
let lastAccountCheck = 0
let lastToken = ''
let lastSignature = ''
let currentKey = ''
let currentStartedAt = 0

let heartbeatTimer: number | null = null
let publishTimer: number | null = null
let writeScheduled = false
let writeForce = false
let writeGen = 0
let chain: Promise<void> = Promise.resolve()

const localActivities = new Map<string, { activity: PresenceActivityInput; seq: number }>()
let localSeq = 0

function enqueue(task: () => Promise<void> | void) {
  chain = chain.then(task).catch((error) => {
    console.warn('[presence]', error instanceof Error ? error.message : error)
  })
}

function queueClear(uid: string, token: string) {
  enqueue(async () => {
    try {
      await clearPresence(uid, token)
    } catch {
      // Sign out or a page unload can race the request; stale records expire.
    }
  })
}

function localActivity(): PresenceActivityInput | null {
  let best: { activity: PresenceActivityInput; seq: number } | null = null
  for (const entry of localActivities.values()) {
    if (!best || entry.seq > best.seq) best = entry
  }
  return best ? normalizeActivityInput(best.activity) : null
}

function audioActivity(): PresenceActivityInput | null {
  const radio = getRadioPlayer()
  const radioActive = radio.state === 'playing' || radio.state === 'loading'
  if (radioActive && radio.channel) {
    const artist = radio.track?.artist?.trim() || undefined
    const song = radio.track?.title?.trim() || undefined
    return normalizeActivityInput({
      kind: 'radio',
      id: radio.channel.id,
      title: radio.channel.name,
      ...(artist ? { artist } : {}),
      ...(song ? { song } : {}),
    })
  }

  const music = getMusicPlayer()
  const musicActive = music.state === 'playing' || music.state === 'loading'
  if (musicActive) {
    const track = trackOf(music)
    if (track) {
      const artist = track.artist?.trim() || undefined
      const album = track.album?.trim() || undefined
      const source = track.source?.trim() || undefined
      return normalizeActivityInput({
        kind: 'music',
        id: String(track.id),
        title: track.title,
        ...(artist ? { artist } : {}),
        ...(album ? { album } : {}),
        ...(source ? { source } : {}),
      })
    }
  }

  return null
}

function effectiveActivity(): PresenceActivityInput | null {
  return localActivity() ?? audioActivity()
}

async function loadVisibleTo(uid: string) {
  try {
    const friends = await listFriends(uid)
    if (activeUid !== uid) return
    visibleTo = friends.map((friend) => friend.uid).filter(Boolean)
    visibleLoadedAt = Date.now()
  } catch {
    // Keep the last known list. The record still stays readable by its owner.
  }
}

function stopHeartbeat() {
  if (heartbeatTimer !== null) {
    window.clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
}

function startHeartbeat(gen: number) {
  stopHeartbeat()
  heartbeatTimer = window.setInterval(() => {
    if (gen !== generation || !sharing || !activeUid) return
    const uid = activeUid
    if (Date.now() - visibleLoadedAt > VISIBILITY_REFRESH_MS) {
      void loadVisibleTo(uid).then(() => {
        if (gen === generation && sharing && activeUid === uid) queueWrite(false, gen)
      })
    }
    // Catch an opt-out made in another tab or device within a minute.
    if (Date.now() - lastAccountCheck > 60_000) {
      lastAccountCheck = Date.now()
      void getPathDoc(`accounts/${uid}`)
        .then((doc) => {
          if (gen !== generation || !sharing || activeUid !== uid) return
          if (doc?.shareActivity !== true) {
            resetSharingState()
            const token = lastToken || currentSession()?.idToken || ''
            if (token) queueClear(uid, token)
          }
        })
        .catch(() => {})
    }
    queueWrite(true, gen)
  }, PRESENCE_HEARTBEAT_MS)
}

async function writeNow(force: boolean, gen: number) {
  if (gen !== generation || !sharing || !activeUid) return
  const uid = activeUid

  let token: string
  try {
    token = await getRtdbToken()
  } catch {
    return
  }
  lastToken = token
  if (gen !== generation || !sharing || activeUid !== uid) return

  const input = effectiveActivity()
  if (input) {
    const key = JSON.stringify(input)
    if (key !== currentKey) {
      currentKey = key
      currentStartedAt = Date.now()
    }
  } else {
    currentKey = ''
    currentStartedAt = 0
  }

  const visible: Record<string, true> = {}
  for (const friendUid of [...new Set(visibleTo)].sort()) {
    if (friendUid && friendUid !== uid) visible[friendUid] = true
  }

  const activity = input ? { ...input, startedAt: currentStartedAt || Date.now() } : undefined
  const signature = JSON.stringify({ uid, visible, activity: activity ?? null })
  if (!force && signature === lastSignature) return

  const payload: PresencePayload = {
    uid,
    updatedAt: Date.now(),
    ...(Object.keys(visible).length ? { visibleTo: visible } : {}),
    ...(activity ? { activity } : {}),
  }
  await writePresence(uid, payload, token)
  lastSignature = signature
}

function queueWrite(force: boolean, gen: number) {
  writeForce = writeForce || force
  writeGen = gen
  if (writeScheduled) return
  writeScheduled = true
  enqueue(async () => {
    writeScheduled = false
    const nextForce = writeForce
    const nextGen = writeGen
    writeForce = false
    await writeNow(nextForce, nextGen)
  })
}

function scheduleEvaluate() {
  if (!sharing || !activeUid) return
  if (publishTimer !== null) window.clearTimeout(publishTimer)
  publishTimer = window.setTimeout(() => {
    publishTimer = null
    queueWrite(false, generation)
  }, DEBOUNCE_MS)
}

function resetSharingState() {
  sharing = false
  visibleTo = []
  visibleLoadedAt = 0
  lastAccountCheck = 0
  lastSignature = ''
  currentKey = ''
  currentStartedAt = 0
  stopHeartbeat()
  if (publishTimer !== null) {
    window.clearTimeout(publishTimer)
    publishTimer = null
  }
}

function activateSharing(gen: number) {
  if (gen !== generation || !activeUid) return
  sharing = true
  const uid = activeUid
  startHeartbeat(gen)
  scheduleEvaluate()
  void loadVisibleTo(uid).then(() => {
    if (gen !== generation || !sharing || activeUid !== uid) return
    queueWrite(false, gen)
  })
}

function handleAuthChange(user: ReturnType<typeof currentSession>) {
  const nextUid = user?.uid ?? null
  if (nextUid && nextUid === activeUid) {
    if (user?.idToken) lastToken = user.idToken
    return
  }

  const prevUid = activeUid
  const prevToken = lastToken || currentSession()?.idToken || ''
  generation += 1
  const gen = generation
  resetSharingState()

  activeUid = nextUid
  lastToken = user?.idToken || ''
  if (prevUid && prevToken) queueClear(prevUid, prevToken)
  if (!nextUid || !user) return

  void getPathDoc(`accounts/${nextUid}`)
    .then((doc) => {
      if (gen !== generation) return
      lastAccountCheck = Date.now()
      if (doc?.shareActivity !== true) {
        const token = lastToken
        if (token) queueClear(nextUid, token)
        return
      }
      activateSharing(gen)
    })
    .catch(() => {
      if (gen !== generation) return
      const token = lastToken
      if (token) queueClear(nextUid, token)
    })
}

function handlePageHide() {
  if (!activeUid || !sharing) return
  const token = currentSession()?.idToken || lastToken
  if (token) clearPresenceKeepalive(activeUid, token)
  lastSignature = ''
}

function handlePageShow(event: PageTransitionEvent) {
  if (!event.persisted || !sharing || !activeUid) return
  lastSignature = ''
  startHeartbeat(generation)
  queueWrite(true, generation)
}

export function startPresenceTracker(): () => void {
  startedCount += 1
  if (startedCount === 1) {
    radioUnsub = subscribeRadioPlayer(scheduleEvaluate)
    musicUnsub = subscribeMusicPlayer(scheduleEvaluate)
    authUnsub = onAuthChange(handleAuthChange)
    window.addEventListener('pagehide', handlePageHide)
    window.addEventListener('pageshow', handlePageShow)
  }

  let stopped = false
  return () => {
    if (stopped) return
    stopped = true
    startedCount -= 1
    if (startedCount > 0) return

    generation += 1
    authUnsub?.()
    authUnsub = null
    radioUnsub?.()
    radioUnsub = null
    musicUnsub?.()
    musicUnsub = null
    window.removeEventListener('pagehide', handlePageHide)
    window.removeEventListener('pageshow', handlePageShow)

    const prevUid = activeUid
    const prevToken = lastToken || currentSession()?.idToken || ''
    resetSharingState()
    activeUid = null
    if (prevUid && prevToken) queueClear(prevUid, prevToken)
  }
}

/** Called by the friends page after the account's opt-in changes. */
export function syncPresenceSharing(enabled: boolean) {
  if (!activeUid) return
  const uid = activeUid
  const token = lastToken || currentSession()?.idToken || ''

  if (!enabled) {
    if (!sharing) {
      if (token) queueClear(uid, token)
      return
    }
    resetSharingState()
    if (token) queueClear(uid, token)
    return
  }

  if (sharing) return
  activateSharing(generation)
}

export function setLocalActivity(owner: string, activity: PresenceActivityInput | null) {
  if (!activity) {
    clearLocalActivity(owner)
    return
  }
  const normalized = normalizeActivityInput(activity)
  if (!normalized) {
    clearLocalActivity(owner)
    return
  }
  localActivities.set(owner, { activity: normalized, seq: ++localSeq })
  scheduleEvaluate()
}

export function clearLocalActivity(owner: string) {
  if (localActivities.delete(owner)) scheduleEvaluate()
}
