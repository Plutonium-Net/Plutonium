import { useSyncExternalStore } from 'react'
import { normaliseTrack, trackKey, type MusicTrack } from './api'
import { getMusicPlayer, subscribeMusicPlayer, trackOf } from './player'

/*
 * Recently played music. Each track is saved when it actually starts playing,
 * newest first, and kept on this device in localStorage. Pausing or resuming
 * the same track does not add a second copy.
 */
const STORAGE_KEY = 'pluto:music:recent'
const VERSION = 1
const MAX_RECENT = 50

function loadRecent(): MusicTrack[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return []
    const record = parsed as { v?: unknown; tracks?: unknown }
    if (record.v !== VERSION || !Array.isArray(record.tracks)) return []
    const seen = new Set<string>()
    const tracks: MusicTrack[] = []
    for (const entry of record.tracks) {
      const track = normaliseTrack(entry)
      if (!track) continue
      const key = trackKey(track)
      if (seen.has(key)) continue
      seen.add(key)
      tracks.push(track)
      if (tracks.length >= MAX_RECENT) break
    }
    return tracks
  } catch {
    return []
  }
}

function persist(tracks: MusicTrack[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: VERSION, tracks }))
  } catch {
    /* storage can be blocked; the list still works until reload */
  }
}

let recent: MusicTrack[] = loadRecent()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

export function subscribeRecentTracks(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getRecentTracks() {
  return recent
}

export function useRecentTracks() {
  return useSyncExternalStore(subscribeRecentTracks, getRecentTracks, getRecentTracks)
}

export function clearRecentTracks() {
  if (!recent.length) return
  recent = []
  persist(recent)
  emit()
}

function recordTrack(track: MusicTrack) {
  const key = trackKey(track)
  if (recent.length && trackKey(recent[0]) === key) return
  recent = [track, ...recent.filter((entry) => trackKey(entry) !== key)].slice(0, MAX_RECENT)
  persist(recent)
  emit()
}

/* The last track that started playing, so a pause and resume is not saved twice. */
let lastStartedKey: string | null = null

function checkPlayer() {
  const player = getMusicPlayer()
  if (player.state !== 'playing') return
  const track = trackOf(player)
  if (!track) return
  const key = trackKey(track)
  if (key === lastStartedKey) return
  lastStartedKey = key
  recordTrack(track)
}

let watching = false

/* Set up once when this module loads, so any page that starts music records it. */
function watchPlayer() {
  if (watching) return
  watching = true
  subscribeMusicPlayer(checkPlayer)
  checkPlayer()
}

watchPlayer()
