/**
 * Listen party: the host publishes what is playing to RTDB and everyone in
 * the party follows it. Position updates use the host's clock only for
 * freshness; each guest tracks when it last saw a new state.
 */
import { currentSession, onAuthChange } from '@/lib/cloud-store'
import { loadAccount } from '@/features/lib/pchat/api'
import { getPchatRtdbToken } from '@/features/lib/pchat/notify'
import { normaliseTrack, type MusicTrack } from '@/features/lib/music/api'
import {
  addToQueue,
  cycleRepeat,
  getMusicPlayer,
  jumpTo,
  nextTrack,
  prevTrack,
  removeFromQueue,
  seek,
  subscribeMusicPlayer,
  syncPartyMusic,
  togglePlay,
  toggleShuffle,
  trackOf,
  type MusicRepeat,
} from '@/features/lib/music/player'
import type { RadioChannel } from '@/features/lib/radio/api'
import { getRadioPlayer, subscribeRadioPlayer, syncPartyRadio } from '@/features/lib/radio/player'
import type { ListenMediaKind, ListenPartyInvite } from '@/features/lib/social/listen-invite'

export type ListenPartyRole = 'host' | 'guest'
export type ListenPartyStatus = 'idle' | 'connecting' | 'active'

export type ListenPartyMeta = {
  id: string
  hostUid: string
  hostName: string
  hostHandle: string
  kind: ListenMediaKind
  title: string
  createdAt: number
  expiresAt: number
  /* When true, guests in a music party can control playback and the queue. */
  allowControl: boolean
}

export type ListenPartyMember = {
  uid: string
  name: string
  handle: string
  joinedAt: number
  /* Admins can control playback and toggle guest control. */
  admin: boolean
}

export type ListenPartyMusicState = {
  kind: 'music'
  queue: MusicTrack[]
  index: number
  position: number
  playing: boolean
  shuffle: boolean
  repeat: MusicRepeat
  at: number
}

export type ListenPartyRadioState = {
  kind: 'radio'
  channel: RadioChannel
  base: string
  playing: boolean
  at: number
}

export type ListenPartyState = ListenPartyMusicState | ListenPartyRadioState

export type ListenPartySnapshot = {
  role: ListenPartyRole | null
  status: ListenPartyStatus
  meta: ListenPartyMeta | null
  members: ListenPartyMember[]
  state: ListenPartyState | null
  error: string
}

const WORKER_URL = 'https://api.plutoniumnet.work'
const POLL_MS = 1500
const HOST_HEARTBEAT_MS = 2000
const HOST_DEBOUNCE_MS = 250
const STALE_MS = 15_000
const STALE_ERROR_COUNT = 4
const PARTY_TTL_MS = 4 * 60 * 60 * 1000
const MAX_QUEUE = 100

let snapshot: ListenPartySnapshot = {
  role: null,
  status: 'idle',
  meta: null,
  members: [],
  state: null,
  error: '',
}

const listeners = new Set<() => void>()

function publish(next: Partial<ListenPartySnapshot>) {
  snapshot = { ...snapshot, ...next }
  listeners.forEach((listener) => listener())
}

export function subscribeListenParty(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getListenParty() {
  return snapshot
}

let partyId = ''
let role: ListenPartyRole | null = null
let hostKind: ListenMediaKind | null = null
let pollTimer: number | null = null
let heartbeatTimer: number | null = null
let debounceTimer: number | null = null
let unsubscribePlayer: (() => void) | null = null
let pushing = false
let pushAgain = false
let lastStateAt = 0
let lastFreshAt = 0
let hostClockOffset: number | null = null
let pollErrors = 0
let generation = 0
/* Command ids the host already applied, so a repeated poll cannot run one twice. */
const handledCommands = new Set<string>()

function clearTimers() {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer)
    pollTimer = null
  }
  if (heartbeatTimer !== null) {
    window.clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
  if (debounceTimer !== null) {
    window.clearTimeout(debounceTimer)
    debounceTimer = null
  }
}

function stopRuntime() {
  generation += 1
  clearTimers()
  unsubscribePlayer?.()
  unsubscribePlayer = null
  partyId = ''
  role = null
  hostKind = null
  pushing = false
  pushAgain = false
  lastStateAt = 0
  lastFreshAt = 0
  hostClockOffset = null
  pollErrors = 0
  handledCommands.clear()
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
  if (!response.ok) throw new Error(`Party request failed: ${response.status}`)
  return response.json().catch(() => null)
}

function partyPath(id: string, sub = '') {
  return `/listen_party/${encodeURIComponent(id)}${sub}`
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const num = (value: unknown, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

function normalizeMeta(raw: unknown): ListenPartyMeta | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const id = text(record.id)
  const hostUid = text(record.hostUid)
  const kind = record.kind === 'music' || record.kind === 'radio' ? record.kind : null
  const expiresAt = num(record.expiresAt)
  if (!id || !hostUid || !kind || expiresAt <= 0) return null
  return {
    id,
    hostUid,
    hostName: text(record.hostName) || 'A member',
    hostHandle: text(record.hostHandle),
    kind,
    title: text(record.title),
    createdAt: num(record.createdAt),
    expiresAt,
    allowControl: record.allowControl === true,
  }
}

function normalizeMembers(raw: unknown): ListenPartyMember[] {
  if (!raw || typeof raw !== 'object') return []
  const list: ListenPartyMember[] = []
  for (const value of Object.values(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue
    const member = value as Record<string, unknown>
    const uid = text(member.uid)
    if (!uid) continue
    list.push({
      uid,
      name: text(member.name) || text(member.handle) || 'Listener',
      handle: text(member.handle),
      joinedAt: num(member.joinedAt),
      admin: member.admin === true,
    })
  }
  return list.sort((a, b) => a.joinedAt - b.joinedAt).slice(0, 32)
}

function normalizeChannel(raw: unknown): RadioChannel | null {
  if (!raw || typeof raw !== 'object') return null
  const channel = raw as Partial<RadioChannel>
  if (typeof channel.id !== 'string' || !channel.id) return null
  if (typeof channel.streamUrl !== 'string' || !channel.streamUrl) return null
  return {
    id: channel.id,
    name: typeof channel.name === 'string' ? channel.name : channel.id,
    provider: typeof channel.provider === 'string' ? channel.provider : '',
    providerLabel: typeof channel.providerLabel === 'string' ? channel.providerLabel : '',
    genre: typeof channel.genre === 'string' ? channel.genre : '',
    tags: Array.isArray(channel.tags)
      ? channel.tags.filter((tag): tag is string => typeof tag === 'string')
      : [],
    codec: typeof channel.codec === 'string' ? channel.codec : null,
    bitrate: typeof channel.bitrate === 'number' ? channel.bitrate : null,
    healthy: channel.healthy !== false,
    image: typeof channel.image === 'string' ? channel.image : null,
    streamUrl: channel.streamUrl,
    eventsUrl: typeof channel.eventsUrl === 'string' ? channel.eventsUrl : '',
    nowPlayingUrl: typeof channel.nowPlayingUrl === 'string' ? channel.nowPlayingUrl : '',
  }
}

function normalizeState(raw: unknown): ListenPartyState | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const at = num(record.at)
  if (at <= 0) return null
  const playing = record.playing === true
  if (record.kind === 'music') {
    const queue = Array.isArray(record.queue)
      ? record.queue
          .map(normaliseTrack)
          .filter((track): track is MusicTrack => track !== null)
          .slice(0, MAX_QUEUE)
      : []
    if (!queue.length) return null
    const index = Math.min(Math.max(0, Math.trunc(num(record.index))), queue.length - 1)
    const repeat: MusicRepeat =
      record.repeat === 'all' || record.repeat === 'one' ? record.repeat : 'off'
    return {
      kind: 'music',
      queue,
      index,
      position: Math.max(0, num(record.position)),
      playing,
      shuffle: record.shuffle === true,
      repeat,
      at,
    }
  }
  if (record.kind === 'radio') {
    const channel = normalizeChannel(record.channel)
    if (!channel) return null
    const base = text(record.base)
    if (!base) return null
    return { kind: 'radio', channel, base, playing, at }
  }
  return null
}

function hostState(kind: ListenMediaKind): ListenPartyState | null {
  if (kind === 'music') {
    const player = getMusicPlayer()
    const queue = player.queue
      .slice(0, MAX_QUEUE)
      .map((track) => normaliseTrack(track))
      .filter((track): track is MusicTrack => track !== null)
    if (!queue.length) return null
    const index = Math.min(Math.max(0, player.index), queue.length - 1)
    return {
      kind: 'music',
      queue,
      index,
      position: Math.max(0, player.position),
      playing: player.state === 'playing' || player.state === 'loading',
      shuffle: player.shuffle,
      repeat: player.repeat,
      at: Date.now(),
    }
  }
  const player = getRadioPlayer()
  if (!player.channel) return null
  return {
    kind: 'radio',
    channel: player.channel,
    base: player.base,
    playing: player.state === 'playing' || player.state === 'loading',
    at: Date.now(),
  }
}

function scheduleHostPush() {
  if (role !== 'host') return
  if (debounceTimer !== null) window.clearTimeout(debounceTimer)
  debounceTimer = window.setTimeout(() => {
    debounceTimer = null
    void pushHostState()
  }, HOST_DEBOUNCE_MS)
}

async function pushHostState() {
  if (role !== 'host' || !partyId || !hostKind) return
  if (pushing) {
    pushAgain = true
    return
  }
  pushing = true
  const id = partyId
  const kind = hostKind
  const gen = generation
  try {
    const state = hostState(kind)
    if (!state || gen !== generation) return
    publish({ state })
    await rtdb('PUT', partyPath(id, '/state'), state)
  } catch (error) {
    console.warn('[listen-party] could not push the party state:', error)
  } finally {
    pushing = false
    if (pushAgain) {
      pushAgain = false
      if (role === 'host') scheduleHostPush()
    }
  }
}

export async function startListenParty(kind: ListenMediaKind): Promise<void> {
  const user = currentSession()
  if (!user) throw new Error('Sign in to start a listen party.')
  if (role) throw new Error('Leave the current party first.')

  let title = ''
  if (kind === 'music') {
    const track = trackOf(getMusicPlayer())
    if (!track) throw new Error('Play a song first.')
    title = track.title
  } else {
    const channel = getRadioPlayer().channel
    if (!channel) throw new Error('Pick a station first.')
    title = channel.name
  }

  const account = await loadAccount(user.uid).catch(() => null)
  const id = crypto.randomUUID()
  const now = Date.now()
  const meta: ListenPartyMeta = {
    id,
    hostUid: user.uid,
    hostName: account?.name || user.displayName || account?.handle || 'A member',
    hostHandle: account?.handle || '',
    kind,
    title: title.slice(0, 120),
    createdAt: now,
    expiresAt: now + PARTY_TTL_MS,
    allowControl: false,
  }
  const member: ListenPartyMember = {
    uid: user.uid,
    name: meta.hostName,
    handle: meta.hostHandle,
    joinedAt: now,
    admin: false,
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
  hostKind = kind
  const gen = ++generation
  publish({ role: 'host', status: 'active', meta, members: [member], state: null, error: '' })
  const initial = hostState(kind)
  if (initial) {
    publish({ state: initial })
    await rtdb('PUT', partyPath(id, '/state'), initial).catch(() => {})
  }
  if (gen !== generation) return

  unsubscribePlayer = (kind === 'music' ? subscribeMusicPlayer : subscribeRadioPlayer)(() =>
    scheduleHostPush(),
  )
  heartbeatTimer = window.setInterval(() => void pushHostState(), HOST_HEARTBEAT_MS)
  pollTimer = window.setInterval(() => void pollParty(), POLL_MS)
}

export async function joinListenParty(invite: ListenPartyInvite): Promise<void> {
  const user = currentSession()
  if (!user) throw new Error('Sign in to join a listen party.')
  if (Date.now() >= invite.expiresAt) throw new Error('This party invite has expired.')
  if (invite.hostUid === user.uid) throw new Error('You are hosting this party.')
  if (role) await leaveListenParty()

  stopRuntime()
  partyId = invite.partyId
  role = 'guest'
  hostKind = invite.media
  const gen = ++generation
  const placeholder: ListenPartyMeta = {
    id: invite.partyId,
    hostUid: invite.hostUid,
    hostName: invite.hostName || 'A member',
    hostHandle: invite.hostHandle,
    kind: invite.media,
    title: invite.title,
    createdAt: 0,
    expiresAt: invite.expiresAt,
    allowControl: false,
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
    const member: ListenPartyMember = {
      uid: user.uid,
      name: account?.name || user.displayName || account?.handle || 'Listener',
      handle: account?.handle || '',
      joinedAt: Date.now(),
      admin: false,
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

export async function leaveListenParty(): Promise<void> {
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
      await rtdb('DELETE', partyPath(id, `/members/${encodeURIComponent(uid)}`))
    }
  } catch {
    // The host cleans up stale parties, and the record expires on its own.
  }
}

export function clearListenPartyError() {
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
      await rtdb('DELETE', partyPath(id, `/members/${encodeURIComponent(uid)}`))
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
      void processHostCommands(id, meta, members, record.commands)
      return
    }

    const state = normalizeState(record.state)
    if (!state) {
      publish({ meta, members })
      return
    }
    if (state.kind !== meta.kind) return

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
    if (state.kind === 'music') {
      const elapsed = state.playing
        ? Math.max(0, (Date.now() - hostClockOffset - state.at) / 1000)
        : 0
      syncPartyMusic({
        queue: state.queue,
        index: state.index,
        position: state.position + elapsed,
        playing: state.playing,
        shuffle: state.shuffle,
        repeat: state.repeat,
      })
    } else {
      syncPartyRadio({ channel: state.channel, base: state.base, playing: state.playing })
    }
  } catch {
    if (gen !== generation || currentRole !== role) return
    pollErrors += 1
    if (pollErrors >= STALE_ERROR_COUNT || (lastFreshAt && Date.now() - lastFreshAt > STALE_MS)) {
      await failParty('Lost connection to the party.')
    }
  }
}

/* ---- Guest control and shared queue -------------------------------------
 * The host owns the music player. A guest who is allowed to control sends a
 * command record to the party, and the host applies it to its own player.
 * The next state push then moves every listener to the same place.
 */

type PartyCommand = {
  id: string
  uid: string
  type: string
  at: number
  allow?: unknown
  memberUid?: unknown
  admin?: unknown
  position?: unknown
  index?: unknown
  track?: unknown
}

function normalizeCommands(raw: unknown): PartyCommand[] {
  if (!raw || typeof raw !== 'object') return []
  const list: PartyCommand[] = []
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue
    const record = value as Record<string, unknown>
    const id = text(record.id) || key
    const uid = text(record.uid)
    const type = text(record.type)
    if (!id || !uid || !type) continue
    list.push({
      id,
      uid,
      type,
      at: num(record.at),
      allow: record.allow,
      memberUid: record.memberUid,
      admin: record.admin,
      position: record.position,
      index: record.index,
      track: record.track,
    })
  }
  return list.sort((a, b) => a.at - b.at).slice(0, 32)
}

async function removePartyCommand(id: string, commandId: string) {
  await rtdb('DELETE', partyPath(id, `/commands/${encodeURIComponent(commandId)}`)).catch(() => {})
}

function applyMusicCommand(command: PartyCommand) {
  switch (command.type) {
    case 'toggle':
      togglePlay()
      break
    case 'next':
      nextTrack()
      break
    case 'prev':
      prevTrack()
      break
    case 'shuffle':
      toggleShuffle()
      break
    case 'repeat':
      cycleRepeat()
      break
    case 'seek': {
      const position = num(command.position, -1)
      if (position >= 0) seek(position)
      break
    }
    case 'jump': {
      const index = Math.trunc(num(command.index, -1))
      if (index >= 0) jumpTo(index)
      break
    }
    case 'add': {
      const track = normaliseTrack(command.track)
      if (track) addToQueue(track)
      break
    }
    case 'remove': {
      const index = Math.trunc(num(command.index, -1))
      if (index >= 0) removeFromQueue(index)
      break
    }
  }
}

async function processHostCommands(
  id: string,
  meta: ListenPartyMeta,
  members: ListenPartyMember[],
  raw: unknown,
) {
  if (role !== 'host' || id !== partyId) return
  let currentMeta = meta
  let currentMembers = members
  for (const command of normalizeCommands(raw)) {
    if (handledCommands.has(command.id)) continue
    handledCommands.add(command.id)

    const sender = currentMembers.find((member) => member.uid === command.uid)
    const senderIsHost = command.uid === currentMeta.hostUid
    const senderIsAdmin = senderIsHost || Boolean(sender?.admin)
    if (!sender && !senderIsHost) {
      await removePartyCommand(id, command.id)
      continue
    }

    if (command.type === 'setControl') {
      if (!senderIsAdmin) {
        await removePartyCommand(id, command.id)
        continue
      }
      const allow = command.allow === true
      if (allow !== currentMeta.allowControl) {
        currentMeta = { ...currentMeta, allowControl: allow }
        publish({ meta: currentMeta })
        await rtdb('PUT', partyPath(id, '/meta'), currentMeta).catch((error) => {
          console.warn('[listen-party] could not update the control setting:', error)
        })
      }
    } else if (command.type === 'setAdmin') {
      if (!senderIsHost) {
        await removePartyCommand(id, command.id)
        continue
      }
      const targetUid = text(command.memberUid)
      const target = currentMembers.find((member) => member.uid === targetUid)
      if (!target || targetUid === currentMeta.hostUid) {
        await removePartyCommand(id, command.id)
        continue
      }
      const nextMember: ListenPartyMember = { ...target, admin: command.admin === true }
      currentMembers = currentMembers.map((member) =>
        member.uid === targetUid ? nextMember : member,
      )
      publish({ members: currentMembers })
      await rtdb(
        'PUT',
        partyPath(id, `/members/${encodeURIComponent(targetUid)}`),
        nextMember,
      ).catch((error) => {
        console.warn('[listen-party] could not update the member role:', error)
      })
    } else {
      if (!(senderIsAdmin || currentMeta.allowControl) || currentMeta.kind !== 'music') {
        await removePartyCommand(id, command.id)
        continue
      }
      applyMusicCommand(command)
    }
    await removePartyCommand(id, command.id)
  }
}

async function sendPartyCommand(type: string, data: Record<string, unknown> = {}) {
  if (role !== 'guest' || !partyId) return
  const uid = currentSession()?.uid
  if (!uid) return
  const id = crypto.randomUUID()
  const command = { ...data, id, uid, type, at: Date.now() }
  await rtdb('PUT', partyPath(partyId, `/commands/${encodeURIComponent(id)}`), command)
}

export function listenPartyIsHost(party: ListenPartySnapshot = snapshot) {
  return party.role === 'host'
}

export function listenPartyIsAdmin(party: ListenPartySnapshot = snapshot) {
  if (!party.meta) return false
  if (party.role === 'host') return true
  if (party.role !== 'guest') return false
  const uid = currentSession()?.uid ?? ''
  return party.members.some((member) => member.uid === uid && member.admin)
}

/* True when the current user may change playback or the queue. */
export function listenPartyCanControl(party: ListenPartySnapshot = snapshot) {
  if (!party.role || !party.meta) return false
  if (party.role === 'host') return true
  if (party.meta.kind !== 'music') return false
  return party.meta.allowControl || listenPartyIsAdmin(party)
}

/* Host writes the setting at once. An admin guest asks the host to change it. */
export async function setListenPartyControl(allow: boolean) {
  if (role === 'host' && snapshot.meta) {
    const nextMeta: ListenPartyMeta = { ...snapshot.meta, allowControl: allow }
    publish({ meta: nextMeta })
    try {
      await rtdb('PUT', partyPath(partyId, '/meta'), nextMeta)
    } catch (error) {
      console.warn('[listen-party] could not update the control setting:', error)
    }
    return
  }
  if (role === 'guest' && listenPartyIsAdmin()) {
    await sendPartyCommand('setControl', { allow })
  }
}

/* Only the host can make or remove an admin. */
export async function setListenPartyAdmin(memberUid: string, admin: boolean) {
  if (role !== 'host' || !snapshot.meta || !snapshot.members.length) return
  if (memberUid === snapshot.meta.hostUid) return
  const member = snapshot.members.find((entry) => entry.uid === memberUid)
  if (!member) return
  const nextMember: ListenPartyMember = { ...member, admin }
  publish({ members: snapshot.members.map((entry) => (entry.uid === memberUid ? nextMember : entry)) })
  try {
    await rtdb('PUT', partyPath(partyId, `/members/${encodeURIComponent(memberUid)}`), nextMember)
  } catch (error) {
    console.warn('[listen-party] could not update the member role:', error)
  }
}

/* One entry point for party playback actions. The host changes its own player.
 * A guest with control sends a command. Returns false when not allowed. */
function partyPlayerAction(action: string, data: Record<string, unknown> | undefined, local: () => void) {
  if (snapshot.role === 'host') {
    local()
    return true
  }
  if (snapshot.role === 'guest' && listenPartyCanControl()) {
    void sendPartyCommand(action, data).catch((error) => {
      console.warn('[listen-party] could not send the command:', error)
    })
    return true
  }
  return false
}

export function partyTogglePlay() {
  return partyPlayerAction('toggle', undefined, togglePlay)
}

export function partyNextTrack() {
  return partyPlayerAction('next', undefined, nextTrack)
}

export function partyPrevTrack() {
  return partyPlayerAction('prev', undefined, prevTrack)
}

export function partyToggleShuffle() {
  return partyPlayerAction('shuffle', undefined, toggleShuffle)
}

export function partyCycleRepeat() {
  return partyPlayerAction('repeat', undefined, cycleRepeat)
}

export function partySeek(position: number) {
  return partyPlayerAction('seek', { position }, () => seek(position))
}

export function partyJumpTo(index: number) {
  return partyPlayerAction('jump', { index }, () => jumpTo(index))
}

export function partyAddTrack(track: MusicTrack) {
  return partyPlayerAction('add', { track }, () => addToQueue(track))
}

export function partyRemoveTrack(index: number) {
  return partyPlayerAction('remove', { index }, () => removeFromQueue(index))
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
  if (role) void leaveListenParty()
})
