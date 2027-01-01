/*
 * Remote screens: a verified admin shows one image full screen on a friend's
 * open Plutonium client.
 *
 * It uses the same Worker RTDB gateway and token as the remote soundboard. The
 * admin writes one short ping under the friend's uid. Every open client polls
 * its own list, checks that the sender is a friend, removes the ping, then
 * shows the image full screen. The friend can disable it at any time.
 */
import { currentSession, onAuthChange } from '@/lib/cloud-store'
import { pushToast } from '@/lib/toast'
import { getAdminVerified } from '@/features/lib/admin'
import { loadAccount } from '@/features/lib/pchat/api'
import { getRtdbToken } from '@/features/lib/presence/api'
import { listFriendUids } from '@/features/lib/social/api'
import { isBlockRemoteImages, subscribeFriendsPermissions } from '@/lib/friends-permissions'
import { fetchOpenFlags } from '@/features/lib/sounds/remote'

const WORKER_URL = 'https://api.plutoniumnet.work'
const POLL_MS = 2500
const PING_TTL_MS = 60_000
const FRIEND_REFRESH_MS = 5 * 60_000
const MAX_SEEN = 300

/* The image travels inside the ping as a data URL or an http(s) link. RTDB
 * writes have a size limit, so local files are shrunk before sending. */
export const MAX_IMAGE_CHARS = 1_500_000
const MAX_EDGE = 1600

export type ScreenImage = {
  id: string
  from: string
  fromName: string
  image: string
  at: number
}

function listUrl(uid: string, token: string) {
  return `${WORKER_URL}/rtdb/screen_ping/${encodeURIComponent(uid)}?auth=${encodeURIComponent(token)}`
}

function entryUrl(uid: string, id: string, token: string) {
  return `${WORKER_URL}/rtdb/screen_ping/${encodeURIComponent(uid)}/${encodeURIComponent(id)}?auth=${encodeURIComponent(token)}`
}

/* --------------------------------------------------------------- images */

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('That file is not a readable image.'))
    img.src = src
  })
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(new Error('Could not read that image.'))
    reader.readAsDataURL(file)
  })
}

/**
 * Turns a picked image file into a data URL small enough to send inside one
 * RTDB ping. Large images are scaled down and saved as JPEG until they fit.
 */
export async function fileToScreenImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Pick an image file.')

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await loadImageElement(objectUrl)
    const width = img.naturalWidth || img.width
    const height = img.naturalHeight || img.height
    if (!width || !height) throw new Error('That image has no size.')
    const longest = Math.max(width, height)

    for (const edge of [MAX_EDGE, 1200, 900, 640]) {
      const scale = Math.min(1, edge / longest)
      const w = Math.max(1, Math.round(width * scale))
      const h = Math.max(1, Math.round(height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) break
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
      for (const quality of [0.85, 0.7, 0.55, 0.4]) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality)
        if (dataUrl.length <= MAX_IMAGE_CHARS) return dataUrl
      }
    }
    throw new Error('That image is too large to send. Try a smaller image.')
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

/** True for image data URLs and http(s) links. */
export function isAllowedImageSrc(value: string) {
  if (!value) return false
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(value)) return true
  return /^https?:\/\//i.test(value)
}

/* ------------------------------------------------------------- sender */

/** Sends one image to a friend's open client. Admin verified accounts only. */
export async function sendScreenToClient(
  peerUid: string,
  image: string,
): Promise<void> {
  const user = currentSession()
  if (!user) throw new Error('Sign in first.')
  if (!getAdminVerified()) throw new Error('Verify the admin password first.')
  if (!peerUid || peerUid === user.uid) throw new Error('Pick a friend first.')
  const src = image.trim()
  if (!isAllowedImageSrc(src)) throw new Error('Pick an image file or an image link.')
  if (src.length > MAX_IMAGE_CHARS) throw new Error('That image is too large to send.')

  const friends = await listFriendUids(user.uid)
  if (!friends.includes(peerUid)) throw new Error('You can only send screens to friends.')

  const token = await getRtdbToken()
  const flags = await fetchOpenFlags(peerUid, token)
  if (flags.imagesBlocked) {
    throw new Error('ACCESS DENIED — this friend turned off images from friends.')
  }
  const account = await loadAccount(user.uid).catch(() => null)
  const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  const payload = {
    from: user.uid,
    fromName: account?.name || account?.handle || user.displayName || 'An admin',
    image: src,
    at: Date.now(),
  }

  const response = await fetch(entryUrl(peerUid, id, token), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Could not send the screen (${response.status})`)
}

/* ---------------------------------------------------- active screen store */

const listeners = new Set<() => void>()
let active: ScreenImage | null = null

export function subscribeScreen(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getActiveScreen() {
  return active
}

/** Hides the image on this client. Also leaves fullscreen when the overlay set it. */
export function dismissScreen() {
  if (!active) return
  active = null
  listeners.forEach((listener) => listener())
}

function parsePing(id: string, raw: unknown): ScreenImage | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const from = typeof record.from === 'string' ? record.from : ''
  const image = typeof record.image === 'string' ? record.image : ''
  const at = typeof record.at === 'number' && Number.isFinite(record.at) ? record.at : 0
  if (!from || !at || !isAllowedImageSrc(image)) return null
  return {
    id,
    from,
    fromName:
      typeof record.fromName === 'string' && record.fromName.trim()
        ? record.fromName.trim().slice(0, 80)
        : 'An admin',
    image,
    at,
  }
}

function showScreen(ping: ScreenImage) {
  active = ping
  listeners.forEach((listener) => listener())
}

/**
 * Listens for incoming screen pings on this account and shows the image full
 * screen. Mounted once in the app shell, so any open page can receive one.
 */
export function startScreenListener(): () => void {
  let stopped = false
  let uid = ''
  let polling = false
  let timer: number | null = null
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
        if (isBlockRemoteImages()) continue
        showScreen(ping)
        pushToast(`${ping.fromName} displayed an image on your screen`, 'image')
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

  const stopPermissions = subscribeFriendsPermissions(() => {
    if (isBlockRemoteImages()) dismissScreen()
  })

  const stopAuth = onAuthChange((user) => {
    const nextUid = user?.uid ?? ''
    if (nextUid === uid) return
    stopPolling()
    uid = nextUid
    seen.clear()
    friendsFor = ''
    friendsAt = 0
    friendSet = new Set()
    if (!uid) return
    void poll()
    timer = window.setInterval(() => void poll(), POLL_MS)
  })

  return () => {
    stopped = true
    stopPermissions()
    stopAuth()
    stopPolling()
  }
}
