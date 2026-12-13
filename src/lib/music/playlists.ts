import { getDoc, isSignedIn, onAuthChange, setDoc } from '@/lib/cloud-store'
import { normaliseTrack, trackKey, type MusicTrack } from './api'

/*
 * Playlists belong to the signed in user and live in the same cloud store as
 * the radio state, one document per account. Signed out means none at all:
 * nothing is read, nothing is written and the page asks you to sign in.
 */
export type MusicPlaylist = {
  id: string
  name: string
  tracks: MusicTrack[]
  createdAt: number
}

export type PlaylistStatus = 'signed-out' | 'loading' | 'ready' | 'error'

export type PlaylistSnapshot = {
  user: string | null
  status: PlaylistStatus
  playlists: MusicPlaylist[]
  activeId: string | null
}

const DOC = 'music_playlists'
const WRITE_DELAY_MS = 1200
const MAX_PLAYLISTS = 60
const MAX_TRACKS = 400

let state: PlaylistSnapshot = { user: null, status: 'signed-out', playlists: [], activeId: null }

const listeners = new Set<() => void>()

let timer: number | null = null
let lastPushed = ''
let hydratedFor: string | null = null
let pending = false

function publish(next: Partial<PlaylistSnapshot>) {
  state = { ...state, ...next }
  listeners.forEach((listener) => listener())
}

export function subscribePlaylists(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getPlaylists() {
  return state
}

export function activePlaylist(snapshot: PlaylistSnapshot = state): MusicPlaylist | null {
  return snapshot.playlists.find((playlist) => playlist.id === snapshot.activeId) ?? null
}

function schedulePush() {
  if (!state.user) return
  if (state.status !== 'ready') {
    pending = true
    return
  }
  if (timer !== null) window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    timer = null
    void push()
  }, WRITE_DELAY_MS)
}

async function push() {
  if (!isSignedIn() || !state.user) return
  const playlists = state.playlists
  const hash = JSON.stringify(playlists)
  if (hash === lastPushed) return
  lastPushed = hash
  try {
    await setDoc(DOC, { playlists, lastSync: new Date() })
  } catch (error) {
    console.warn('[music] Playlist push failed:', error)
  }
}

function normalisePlaylist(raw: unknown): MusicPlaylist | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Partial<MusicPlaylist>
  if (typeof value.id !== 'string' || !value.id) return null
  if (typeof value.name !== 'string' || !value.name.trim()) return null

  const tracks = Array.isArray(value.tracks)
    ? value.tracks.map(normaliseTrack).filter((track): track is MusicTrack => track !== null)
    : []

  return {
    id: value.id,
    name: value.name.trim().slice(0, 60),
    tracks: tracks.slice(0, MAX_TRACKS),
    createdAt: typeof value.createdAt === 'number' ? value.createdAt : Date.now(),
  }
}

async function hydrate(uid: string) {
  publish({ status: 'loading' })
  try {
    const doc = await getDoc(DOC)
    if (state.user !== uid) return
    const raw = doc && Array.isArray(doc.playlists) ? doc.playlists : []
    const playlists = raw
      .map(normalisePlaylist)
      .filter((playlist): playlist is MusicPlaylist => playlist !== null)
      .slice(0, MAX_PLAYLISTS)
    lastPushed = JSON.stringify(playlists)
    publish({ status: 'ready', playlists })
  } catch (error) {
    console.warn('[music] Playlist pull failed:', error)
    publish({ status: 'error' })
  }

  if (pending) {
    pending = false
    schedulePush()
  }
}

onAuthChange((user) => {
  const uid = user?.uid ?? null
  if (uid === hydratedFor) return
  hydratedFor = uid
  if (timer !== null) {
    window.clearTimeout(timer)
    timer = null
  }
  pending = false
  lastPushed = ''

  if (!uid) {
    publish({ user: null, status: 'signed-out', playlists: [], activeId: null })
    return
  }

  publish({ user: uid, status: 'loading', playlists: [], activeId: null })
  void hydrate(uid)
})

function mutate(playlists: MusicPlaylist[], extra: Partial<PlaylistSnapshot> = {}) {
  publish({ playlists, ...extra })
  schedulePush()
}

export function createPlaylist(name: string): string | null {
  if (!state.user) return null
  const trimmed = name.trim().slice(0, 60)
  if (!trimmed) return null

  const id = `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
  const playlist: MusicPlaylist = { id, name: trimmed, tracks: [], createdAt: Date.now() }
  mutate([playlist, ...state.playlists].slice(0, MAX_PLAYLISTS), { activeId: id })
  return id
}

export function deletePlaylist(id: string) {
  const playlists = state.playlists.filter((playlist) => playlist.id !== id)
  const activeId = state.activeId === id ? (playlists[0]?.id ?? null) : state.activeId
  mutate(playlists, { activeId })
}

export function renamePlaylist(id: string, name: string) {
  const trimmed = name.trim().slice(0, 60)
  if (!trimmed) return
  mutate(
    state.playlists.map((playlist) => (playlist.id === id ? { ...playlist, name: trimmed } : playlist)),
  )
}

export function addToPlaylist(id: string, track: MusicTrack) {
  const playlist = state.playlists.find((entry) => entry.id === id)
  if (!playlist) return
  if (playlist.tracks.some((entry) => trackKey(entry) === trackKey(track))) return
  if (playlist.tracks.length >= MAX_TRACKS) return

  mutate(
    state.playlists.map((entry) =>
      entry.id === id ? { ...entry, tracks: [...entry.tracks, track] } : entry,
    ),
  )
}

export function removeFromPlaylist(id: string, track: MusicTrack) {
  mutate(
    state.playlists.map((entry) =>
      entry.id === id
        ? { ...entry, tracks: entry.tracks.filter((item) => trackKey(item) !== trackKey(track)) }
        : entry,
    ),
  )
}

export function setActivePlaylist(id: string | null) {
  publish({ activeId: id })
}
