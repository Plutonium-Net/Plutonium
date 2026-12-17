/**
 * Realtime Database access for rich presence. The Worker's /rtdb gateway
 * forwards to Firebase RTDB. Firebase ID tokens authenticate with the REST
 * `auth` query parameter, not with an Authorization header.
 */
import { getAuthHeader } from '@/lib/cloud-store'
import {
  PRESENCE_STALE_MS,
  normalizeActivity,
  type PresenceActivity,
  type PresencePayload,
} from './types'

const WORKER_URL = 'https://api.plutoniumnet.work'

export type PresenceRecord = {
  uid: string
  updatedAt: number
  activity: PresenceActivity | null
}

export async function getRtdbToken(): Promise<string> {
  const headers = await getAuthHeader()
  return headers.Authorization.replace(/^Bearer\s+/i, '')
}

function presenceUrl(uid: string, token: string) {
  return `${WORKER_URL}/rtdb/presence/${encodeURIComponent(uid)}?auth=${encodeURIComponent(token)}`
}

export async function writePresence(uid: string, payload: PresencePayload, token?: string): Promise<void> {
  const authToken = token ?? (await getRtdbToken())
  const response = await fetch(presenceUrl(uid, authToken), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Presence write failed: ${response.status}`)
}

export async function clearPresence(uid: string, token?: string): Promise<void> {
  const authToken = token ?? (await getRtdbToken())
  const response = await fetch(presenceUrl(uid, authToken), {
    method: 'DELETE',
    keepalive: true,
    cache: 'no-store',
  })
  if (!response.ok && response.status !== 404) {
    throw new Error(`Presence clear failed: ${response.status}`)
  }
}

/** Fire-and-forget removal for pagehide, where async work may not finish. */
export function clearPresenceKeepalive(uid: string, token: string): void {
  try {
    void fetch(presenceUrl(uid, token), { method: 'DELETE', keepalive: true }).catch(() => {})
  } catch {
    // The page is already going away.
  }
}

export function normalizePresence(uid: string, raw: unknown): PresenceRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const updatedAt =
    typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt) && record.updatedAt > 0
      ? record.updatedAt
      : 0
  if (!updatedAt) return null
  if (Date.now() - updatedAt > PRESENCE_STALE_MS) return null
  return {
    uid,
    updatedAt,
    activity: normalizeActivity(record.activity),
  }
}

async function loadPresenceWithToken(uid: string, token: string): Promise<PresenceRecord | null> {
  if (!uid) return null
  const response = await fetch(presenceUrl(uid, token), {
    method: 'GET',
    cache: 'no-store',
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Presence read failed: ${response.status}`)
  const raw = (await response.json().catch(() => null)) as unknown
  return normalizePresence(uid, raw)
}

export async function loadPresence(uid: string): Promise<PresenceRecord | null> {
  if (!uid) return null
  return loadPresenceWithToken(uid, await getRtdbToken())
}

/** Loads the shared presence of each uid. Offline or unshared users are omitted. */
export async function loadPresences(uids: string[]): Promise<Record<string, PresenceRecord>> {
  const unique = [...new Set(uids.filter((uid) => typeof uid === 'string' && uid))]
  if (!unique.length) return {}

  let token: string
  try {
    token = await getRtdbToken()
  } catch {
    return {}
  }

  const rows = await Promise.all(
    unique.map(async (uid) => {
      const record = await loadPresenceWithToken(uid, token).catch(() => null)
      return [uid, record] as const
    }),
  )
  const output: Record<string, PresenceRecord> = {}
  for (const [uid, record] of rows) {
    if (record) output[uid] = record
  }
  return output
}

/** Polls the given uids and calls the listener only when the result changes. */
export function subscribePresence(
  uids: string[],
  listener: (presence: Record<string, PresenceRecord>) => void,
  intervalMs = 10_000,
): () => void {
  let stopped = false
  let last = ''
  let timer: ReturnType<typeof setInterval> | null = null

  async function poll() {
    if (stopped) return
    const next = await loadPresences(uids).catch(() => null)
    if (stopped || !next) return
    const key = JSON.stringify(next)
    if (key === last) return
    last = key
    listener(next)
  }

  void poll()
  timer = setInterval(() => void poll(), Math.max(1_000, intervalMs))

  return () => {
    stopped = true
    if (timer !== null) clearInterval(timer)
  }
}
