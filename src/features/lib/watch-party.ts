/**
 * Watch party: the host shares one title, season and episode with everyone in
 * the party. The media player is an iframe without a control API, so the party
 * syncs what is open and one synced "start together" moment, not the iframe's
 * own playback position.
 *
 * The transport copies listen-party: a small record on the RTDB worker holds
 * the party meta, members and the current state. Host clocks are mapped to the
 * guest clock with an offset taken from the state timestamp, so startAt is a
 * host-clock value on the wire and a local-clock value in the snapshot helper.
 */
import { currentSession, onAuthChange } from '@/lib/cloud-store'
import { loadAccount } from '@/features/lib/pchat/api'
import { getPchatRtdbToken } from '@/features/lib/pchat/notify'
import type {
  MediaDetails,
  MediaItem,
  MediaKind,
  MediaSeason,
} from '@/features/lib/media'
import type { ListenPartyInvite } from '@/features/lib/social/listen-invite'

export type WatchShare = {
  id: string
  kind: MediaKind
  name: string
  year: string
  posterPath: string | null
  overview: string
  rating: string
  cert: string
  runtime: string
  seasons: MediaSeason[]
}

export type WatchPartyMeta = {
  id: string
  hostUid: string
  hostName: string
  hostHandle: string
  title: string
  createdAt: number
  expiresAt: number
}

export type WatchPartyMember = {
  uid: string
  name: string
  handle: string
  joinedAt: number
}

export type WatchPartyState = {
  kind: 'watch'
  item: WatchShare
  season: number
  episode: number
  /* Host-clock time for the synced start, or null when waiting for the host. */
  startAt: number | null
  /* Host-clock time when this state was written (also the heartbeat). */
  at: number
}

export type WatchPartySnapshot = {
  role: 'host' | 'guest' | null
  status: 'idle' | 'connecting' | 'active'
  meta: WatchPartyMeta | null
  members: WatchPartyMember[]
  state: WatchPartyState | null
  error: string
}

const WORKER_URL = 'https://api.plutoniumnet.work'
const PARTY_PATH = '/watch_party'
const POLL_MS = 1500
const HOST_HEARTBEAT_MS = 2000
const STALE_MS = 15_000
const STALE_ERROR_COUNT = 4
const PARTY_TTL_MS = 4 * 60 * 60 * 1000
const MAX_MEMBERS = 32

let snapshot: WatchPartySnapshot = {
  role: null,
  status: 'idle',
  meta: null,
  members: [],
  state: null,
  error: '',
}

const listeners = new Set<() => void>()

function publish(next: Partial<WatchPartySnapshot>) {
  snapshot = { ...snapshot, ...next }
  listeners.forEach((listener) => listener())
}

export function subscribeWatchParty(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getWatchParty() {
  return snapshot
}

let partyId = ''
let role: 'host' | 'guest' | null = null
let pollTimer: number | null = null
let heartbeatTimer: number | null = null
let hostStateValue: WatchPartyState | null = null
let lastStateAt = 0
let lastFreshAt = 0
let hostClockOffset: number | null = null
let pollErrors = 0
let generation = 0
let pushing = false
let pushAgain = false

export function watchPartyIsHost(party: WatchPartySnapshot = snapshot) {
  return party.role === 'host'
}

/* The synced start in this browser's clock, or null when not set yet. */
export function watchPartyLocalStart(state: WatchPartyState | null = snapshot.state): number | null {
  if (!state || state.startAt === null) return null
  if (role === 'host' || hostClockOffset === null) return state.startAt
  return state.startAt - hostClockOffset
}

function clearTimers() {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer)
    pollTimer = null
  }
  if (heartbeatTimer !== null) {
    window.clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
}

function stopRuntime() {
  generation += 1
  clearTimers()
  partyId = ''
  role = null
  hostStateValue = null
  lastStateAt = 0
  lastFreshAt = 0
  hostClockOffset = null
  pollErrors = 0
  pushing = false
  pushAgain = false
}

async function rtdb(method: 'GET' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<unknown> {
  const token = await getPchatRtdbToken()
  const init: RequestInit = { method, cache: 'no-store' }
  if (method === 'DELETE') init.keepalive = true
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(body)
  }
  const response = await fetch(`${WORKER_URL}/rtdb${path}?auth=${encodeURIComponent(token)}`, init)
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Watch party request failed: ${response.status}`)
  return response.json().catch(() => null)
}

function partyPath(id: string, sub = '') {
  return `${PARTY_PATH}/${encodeURIComponent(id)}${sub}`
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const num = (value: unknown, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

function normalizeKind(value: unknown): MediaKind | null {
  return value === 'movie' || value === 'tv' || value === 'anime' ? value : null
}

function normalizeShare(raw: unknown): WatchShare | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const kind = normalizeKind(record.kind)
  const id = text(record.id)
  if (!kind || !id) return null
  const seasons: MediaSeason[] = Array.isArray(record.seasons)
    ? record.seasons
        .filter((season): season is Record<string, unknown> => Boolean(season) && typeof season === 'object')
        .map((season) => ({
          number: Math.trunc(num(season.number, 1)),
          name: text(season.name) || `Season ${Math.trunc(num(season.number, 1))}`,
          episodes: Math.max(0, Math.trunc(num(season.episodes))),
        }))
        .filter((season) => season.number > 0)
        .slice(0, 100)
    : []
  return {
    id,
    kind,
    name: text(record.name) || 'Untitled',
    year: text(record.year) || 'N/A',
    posterPath: typeof record.posterPath === 'string' ? record.posterPath : null,
    overview: text(record.overview),
    rating: text(record.rating) || 'N/A',
    cert: text(record.cert),
    runtime: text(record.runtime),
    seasons,
  }
}

function shareOf(item: MediaItem | MediaDetails): WatchShare {
  const details = item as Partial<MediaDetails>
  return {
    id: String(item.id),
    kind: item.kind,
    name: item.name,
    year: item.year || 'N/A',
    posterPath: item.posterPath ?? null,
    overview: item.overview || '',
    rating: item.rating || 'N/A',
    cert: typeof details.cert === 'string' ? details.cert : '',
    runtime: typeof details.runtime === 'string' ? details.runtime : '',
    seasons: Array.isArray(details.seasons)
      ? details.seasons.map((season) => ({
          number: season.number,
          name: season.name,
          episodes: season.episodes,
        }))
      : [],
  }
}

function normalizeMeta(raw: unknown): WatchPartyMeta | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const id = text(record.id)
  const hostUid = text(record.hostUid)
  const expiresAt = num(record.expiresAt)
  if (!id || !hostUid || expiresAt <= 0) return null
  return {
    id,
    hostUid,
    hostName: text(record.hostName) || 'A member',
    hostHandle: text(record.hostHandle),
    title: text(record.title),
    createdAt: num(record.createdAt),
    expiresAt,
  }
}

function normalizeMembers(raw: unknown): WatchPartyMember[] {
  if (!raw || typeof raw !== 'object') return []
  const list: WatchPartyMember[] = []
  for (const value of Object.values(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue
    const member = value as Record<string, unknown>
    const uid = text(member.uid)
    if (!uid) continue
    list.push({
      uid,
      name: text(member.name) || text(member.handle) || 'Watcher',
      handle: text(member.handle),
      joinedAt: num(member.joinedAt),
    })
  }
  return list.sort((a, b) => a.joinedAt - b.joinedAt).slice(0, MAX_MEMBERS)
}

function normalizeState(raw: unknown): WatchPartyState | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const at = num(record.at)
  if (at <= 0) return null
  const item = normalizeShare(record.item)
  if (!item) return null
  const rawStart = record.startAt
  const startAt =
    typeof rawStart === 'number' && Number.isFinite(rawStart) && rawStart > 0 ? rawStart : null
  return {
    kind: 'watch',
    item,
    season: Math.max(1, Math.trunc(num(record.season, 1))),
    episode: Math.max(1, Math.trunc(num(record.episode, 1))),
    startAt,
    at,
  }
}

function hostState(): WatchPartyState | null {
  if (!hostStateValue) return null
  return { ...hostStateValue, at: Date.now() }
}

async function pushHostState() {
  if (role !== 'host' || !partyId) return
  if (pushing) {
    pushAgain = true
    return
  }
  pushing = true
  const id = partyId
  const gen = generation
  try {
    const state = hostState()
    if (!state || gen !== generation) return
    publish({ state })
    await rtdb('PUT', partyPath(id, '/state'), state)
  } catch (error) {
    console.warn('[watch-party] could not push the party state:', error)
  } finally {
    pushing = false
    if (pushAgain) {
      pushAgain = false
      if (role === 'host') void pushHostState()
    }
  }
}

export async function startWatchParty(input: {
  item: MediaItem | MediaDetails
  season?: number
  episode?: number
}): Promise<void> {
  const user = currentSession()
  if (!user) throw new Error('Sign in to start a watch party.')
  if (role) throw new Error('Leave the current party first.')
  if (!input.item || !input.item.id) throw new Error('Open a title first.')

  const share = shareOf(input.item)
  if (!normalizeShare(share)) throw new Error('That title cannot be shared.')

  const account = await loadAccount(user.uid).catch(() => null)
  const id = crypto.randomUUID()
  const now = Date.now()
  const meta: WatchPartyMeta = {
    id,
    hostUid: user.uid,
    hostName: account?.name || user.displayName || account?.handle || 'A member',
    hostHandle: account?.handle || '',
    title: share.name.slice(0, 120),
    createdAt: now,
    expiresAt: now + PARTY_TTL_MS,
  }
  const member: WatchPartyMember = {
    uid: user.uid,
    name: meta.hostName,
    handle: meta.hostHandle,
    joinedAt: now,
  }

  await rtdb('PUT', partyPath(id, '/meta'), meta)
  try {
    await rtdb('PUT', partyPath(id, `/members/${encodeURIComponent(user.uid)}`), member)
  } catch (error) {
    await rtdb('DELETE', partyPath(id)).catch(() => {})
    throw error
  }

  stopRuntime()
  partyId = id
  role = 'host'
  const gen = ++generation
  const initial: WatchPartyState = {
    kind: 'watch',
    item: share,
    season: Math.max(1, Math.trunc(input.season ?? 1)),
    episode: Math.max(1, Math.trunc(input.episode ?? 1)),
    startAt: null,
    at: Date.now(),
  }
  hostStateValue = initial
  publish({ role: 'host', status: 'active', meta, members: [member], state: initial, error: '' })
  await rtdb('PUT', partyPath(id, '/state'), initial).catch(() => {})
  if (gen !== generation) return

  heartbeatTimer = window.setInterval(() => void pushHostState(), HOST_HEARTBEAT_MS)
  pollTimer = window.setInterval(() => void pollParty(), POLL_MS)
}

export async function joinWatchParty(invite: ListenPartyInvite): Promise<void> {
  const user = currentSession()
  if (!user) throw new Error('Sign in to join a watch party.')
  if (Date.now() >= invite.expiresAt) throw new Error('This party invite has expired.')
  if (invite.hostUid === user.uid) throw new Error('You are hosting this party.')
  if (role) await leaveWatchParty()

  stopRuntime()
  partyId = invite.partyId
  role = 'guest'
  const gen = ++generation
  const placeholder: WatchPartyMeta = {
    id: invite.partyId,
    hostUid: invite.hostUid,
    hostName: invite.hostName || 'A member',
    hostHandle: invite.hostHandle,
    title: invite.title,
    createdAt: 0,
    expiresAt: invite.expiresAt,
  }
  publish({
    role: 'guest',
    status: 'connecting',
    meta: placeholder,
    members: [],
    state: null,
    error: '',
  })

  try {
    const account = await loadAccount(user.uid).catch(() => null)
    const member: WatchPartyMember = {
      uid: user.uid,
      name: account?.name || user.displayName || account?.handle || 'Watcher',
      handle: account?.handle || '',
      joinedAt: Date.now(),
    }
    await rtdb('PUT', partyPath(invite.partyId, `/members/${encodeURIComponent(user.uid)}`), member)
  } catch (error) {
    if (gen === generation) {
      stopRuntime()
      publish({
        role: null,
        status: 'idle',
        meta: null,
        members: [],
        state: null,
        error: error instanceof Error ? error.message : 'Could not join that party.',
      })
    }
    throw error
  }
  if (gen !== generation) return

  void pollParty()
  pollTimer = window.setInterval(() => void pollParty(), POLL_MS)
}

async function removeMember(id: string, uid: string) {
  await rtdb('DELETE', partyPath(id, `/members/${encodeURIComponent(uid)}`)).catch(() => {})
}

export async function leaveWatchParty(): Promise<void> {
  const id = partyId
  const previousRole = role
  const uid = currentSession()?.uid ?? ''
  stopRuntime()
  publish({ role: null, status: 'idle', meta: null, members: [], state: null, error: '' })
  if (!id) return
  try {
    if (previousRole === 'host') {
      await rtdb('DELETE', partyPath(id))
    } else if (previousRole === 'guest' && uid) {
      await removeMember(id, uid)
    }
  } catch {
    // The host cleans up stale parties, and the record expires on its own.
  }
}

export function clearWatchPartyError() {
  if (snapshot.error) publish({ error: '' })
}

async function failParty(message: string) {
  const id = partyId
  const previousRole = role
  const uid = currentSession()?.uid ?? ''
  stopRuntime()
  publish({ role: null, status: 'idle', meta: null, members: [], state: null, error: message })
  if (!id) return
  try {
    if (previousRole === 'host') {
      await rtdb('DELETE', partyPath(id))
    } else if (previousRole === 'guest' && uid) {
      await removeMember(id, uid)
    }
  } catch {
    // Nothing else to clean up.
  }
}

async function pollParty() {
  const id = partyId
  const currentRole = role
  if (!id || !currentRole) return
  const gen = generation
  try {
    const raw = await rtdb('GET', partyPath(id))
    if (gen !== generation || id !== partyId || currentRole !== role) return
    if (!raw || typeof raw !== 'object') {
      await failParty('The party ended.')
      return
    }
    const record = raw as Record<string, unknown>
    const meta = normalizeMeta(record.meta)
    if (!meta || meta.id !== id) {
      await failParty('The party ended.')
      return
    }
    if (Date.now() >= meta.expiresAt) {
      await failParty('The party ended.')
      return
    }
    const members = normalizeMembers(record.members)
    pollErrors = 0

    if (currentRole === 'host') {
      publish({ meta, members, status: 'active' })
      return
    }

    const state = normalizeState(record.state)
    if (!state) {
      publish({ meta, members })
      return
    }
    if (state.at !== lastStateAt) {
      lastStateAt = state.at
      lastFreshAt = Date.now()
    }
    if (hostClockOffset === null) hostClockOffset = Date.now() - state.at
    if (lastFreshAt && Date.now() - lastFreshAt > STALE_MS) {
      await failParty('The host left the party.')
      return
    }
    publish({ meta, members, state, status: 'active', error: '' })
  } catch {
    if (gen !== generation || currentRole !== role) return
    pollErrors += 1
    if (pollErrors >= STALE_ERROR_COUNT || (lastFreshAt && Date.now() - lastFreshAt > STALE_MS)) {
      await failParty('Lost connection to the party.')
    }
  }
}

/* Host: change the shared episode and clear the synced start. */
export async function hostSetWatch(season: number, episode: number): Promise<void> {
  if (role !== 'host' || !hostStateValue) return
  hostStateValue = {
    ...hostStateValue,
    season: Math.max(1, Math.trunc(season)),
    episode: Math.max(1, Math.trunc(episode)),
    startAt: null,
  }
  await pushHostState()
}

/* Host: give everyone a short lead time, then all players load the same title. */
export async function hostStartTogether(leadMs = 4000): Promise<void> {
  if (role !== 'host' || !hostStateValue) return
  const lead = Math.max(0, Math.min(30_000, Number.isFinite(leadMs) ? leadMs : 4000))
  hostStateValue = { ...hostStateValue, startAt: Date.now() + lead }
  await pushHostState()
}

let trackedUid: string | null | undefined
onAuthChange((user) => {
  const uid = user?.uid ?? null
  if (trackedUid === undefined) {
    trackedUid = uid
    return
  }
  if (uid === trackedUid) return
  trackedUid = uid
  if (role) void leaveWatchParty()
})
