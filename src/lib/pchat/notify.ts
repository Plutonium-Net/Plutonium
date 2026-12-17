/**
 * Push pointers for pChat notifications. Only conversation ids, sender uids
 * and timestamps go to RTDB. Messages stay encrypted in Firestore.
 */
import { getAuthHeader } from '@/lib/cloud-store'

const WORKER_URL = 'https://api.plutoniumnet.work'

export type PchatInboxPush = {
  convId: string
  from: string
  at: number
}

export async function getPchatRtdbToken(): Promise<string> {
  const headers = await getAuthHeader()
  return headers.Authorization.replace(/^Bearer\s+/i, '')
}

let databaseUrlPromise: Promise<string> | null = null

/** Kept in one place so EventSource can open the streaming REST endpoint. */
export function getPchatRtdbDatabaseUrl(): Promise<string> {
  if (!databaseUrlPromise) {
    databaseUrlPromise = fetch(`${WORKER_URL}/config`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`Config failed: ${response.status}`)
        const config = (await response.json()) as { databaseURL?: unknown }
        if (typeof config.databaseURL !== 'string' || !/^https?:\/\//i.test(config.databaseURL)) {
          throw new Error('The config has no database URL')
        }
        return config.databaseURL.replace(/\/+$/, '')
      })
      .catch((error) => {
        databaseUrlPromise = null
        throw error
      })
  }
  return databaseUrlPromise
}

async function rtdbPut(path: string, value: unknown, token: string): Promise<void> {
  const response = await fetch(`${WORKER_URL}/rtdb${path}?auth=${encodeURIComponent(token)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`RTDB write failed: ${response.status}`)
}

async function rtdbDelete(path: string, token: string): Promise<void> {
  const response = await fetch(`${WORKER_URL}/rtdb${path}?auth=${encodeURIComponent(token)}`, {
    method: 'DELETE',
    keepalive: true,
    cache: 'no-store',
  })
  if (!response.ok && response.status !== 404) {
    throw new Error(`RTDB delete failed: ${response.status}`)
  }
}

/** Writes a pointer to the recipient's inbox after a message reaches Firestore. */
export async function publishInboxEvent(
  peerUid: string,
  convId: string,
  fromUid: string,
  at: number,
): Promise<void> {
  if (!peerUid || !convId || !fromUid) return
  const token = await getPchatRtdbToken()
  await rtdbPut(
    `/pchat_inbox/${encodeURIComponent(peerUid)}/${encodeURIComponent(convId)}`,
    { convId, from: fromUid, at },
    token,
  )
}

const syncedAllow = new Map<string, string>()
const syncChains = new Map<string, Promise<void>>()

/**
 * Mirrors the friend uids that may push to this account's inbox. RTDB rules
 * check this list so non-friends cannot make the app read Firestore.
 */
export function syncInboxAllow(uid: string, friendUids: string[]): Promise<void> {
  const list = [
    ...new Set(
      friendUids.filter(
        (friendUid) => typeof friendUid === 'string' && friendUid && friendUid !== uid,
      ),
    ),
  ].sort()
  const signature = list.join('\n')
  if (syncedAllow.get(uid) === signature) return Promise.resolve()

  const previous = syncChains.get(uid) ?? Promise.resolve()
  const run = previous
    .catch(() => {})
    .then(async () => {
      if (syncedAllow.get(uid) === signature) return
      const token = await getPchatRtdbToken()
      const path = `/pchat_inbox_allow/${encodeURIComponent(uid)}`
      if (list.length) {
        const allow: Record<string, true> = {}
        for (const friendUid of list) allow[friendUid] = true
        await rtdbPut(path, allow, token)
      } else {
        await rtdbDelete(path, token)
      }
      syncedAllow.set(uid, signature)
    })

  syncChains.set(uid, run)
  void run
    .finally(() => {
      if (syncChains.get(uid) === run) syncChains.delete(uid)
    })
    .catch(() => {})
  return run
}
