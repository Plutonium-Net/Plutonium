import { getDoc, isSignedIn, onAuthChange, setDoc } from '@/lib/cloud-store'
import { normaliseTrack, type MusicTrack } from './api'
import {
  getMusicPlayer,
  restoreMusic,
  subscribeMusicPlayer,
  type MusicRepeat,
} from './player'

/*
 * Music follows the account the way the radio does: the queue, where it was,
 * how far in, and the volume settings live in one cloud document per user and
 * are written after things settle. Signed out, nothing is read or written.
 */
const DOC = 'music_player'
const WRITE_DELAY_MS = 1200
/* Positions are only saved every few seconds, not on every timeupdate. */
const POSITION_STEP = 5
const MAX_QUEUE = 200

let syncedUid: string | null | undefined
let hydrated = false
let dirty = false
let timer: number | null = null
let lastPushed = ''

function payload() {
  const player = getMusicPlayer()
  return {
    queue: player.queue.slice(0, MAX_QUEUE),
    index: player.index,
    position: Math.round(player.position),
    volume: player.volume,
    muted: player.muted,
    shuffle: player.shuffle,
    repeat: player.repeat,
    playing: player.state === 'playing',
  }
}

/* What counts as a change worth writing; the exact position is bucketed. */
function signature() {
  const player = getMusicPlayer()
  return JSON.stringify({
    queue: player.queue.slice(0, MAX_QUEUE).map((track) => `${track.source ?? ''}:${track.id}`),
    index: player.index,
    position: Math.floor(player.position / POSITION_STEP),
    volume: Math.round(player.volume * 100),
    muted: player.muted,
    shuffle: player.shuffle,
    repeat: player.repeat,
  })
}

function schedulePush() {
  if (!hydrated) {
    dirty = true
    return
  }
  if (timer !== null) window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    timer = null
    void push()
  }, WRITE_DELAY_MS)
}

async function push() {
  if (!isSignedIn() || !hydrated) return
  const hash = signature()
  if (hash === lastPushed) return
  lastPushed = hash
  try {
    await setDoc(DOC, { ...payload(), lastSync: new Date() })
  } catch (error) {
    console.warn('[music] Cloud push failed:', error)
  }
}

function repeatFrom(raw: unknown): MusicRepeat {
  return raw === 'all' || raw === 'one' ? raw : 'off'
}

async function hydrate() {
  try {
    const doc = await getDoc(DOC)
    if (doc) {
      const queue = Array.isArray(doc.queue)
        ? doc.queue.map(normaliseTrack).filter((track): track is MusicTrack => track !== null)
        : []

      restoreMusic({
        queue,
        index: typeof doc.index === 'number' ? doc.index : 0,
        position: typeof doc.position === 'number' ? doc.position : 0,
        volume: typeof doc.volume === 'number' ? doc.volume : undefined,
        muted: typeof doc.muted === 'boolean' ? doc.muted : undefined,
        shuffle: typeof doc.shuffle === 'boolean' ? doc.shuffle : undefined,
        repeat: repeatFrom(doc.repeat),
      })
    }
  } catch (error) {
    console.warn('[music] Cloud pull failed:', error)
  } finally {
    hydrated = true
    lastPushed = signature()
    if (dirty) {
      dirty = false
      schedulePush()
    }
  }
}

onAuthChange((user) => {
  const uid = user?.uid ?? null
  if (uid === syncedUid) return
  syncedUid = uid
  hydrated = false
  dirty = false
  lastPushed = ''
  if (timer !== null) {
    window.clearTimeout(timer)
    timer = null
  }
  if (!uid) return
  void hydrate()
})

subscribeMusicPlayer(() => schedulePush())
