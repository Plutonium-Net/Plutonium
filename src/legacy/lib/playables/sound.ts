// Sound for the playable games, pChat and shared UI cues. Each effect is a WAV
// file under public/audio/ in an organised folder. This module owns the mute
// state and plays the matching file.
import { useEffect, useState } from 'react'

export type SoundName =
  | 'select'
  | 'move'
  | 'capture'
  | 'castle'
  | 'check'
  | 'promote'
  | 'win'
  | 'draw'
  | 'drop'
  | 'hit'
  | 'miss'
  | 'sink'
  | 'reveal'
  | 'flag'
  | 'boom'
  | 'enpassant'
  | 'key'
  | 'error'
  | 'chime'
  | 'send'
  | 'receive'
  | 'notify'
  | 'c4select'
  | 'c4drop'
  | 'c4land'
  | 'c4win'
  | 'c4draw'
  | 'c4spill'
  | 'c4undo'
  | 'c4new'
  | 'c4error'

const FILES: Record<SoundName, string> = {
  select: '/audio/games/select.wav',
  move: '/audio/games/move.wav',
  capture: '/audio/games/capture.wav',
  castle: '/audio/games/castle.wav',
  check: '/audio/games/check.wav',
  promote: '/audio/games/promote.wav',
  win: '/audio/games/win.wav',
  draw: '/audio/games/draw.wav',
  drop: '/audio/games/drop.wav',
  hit: '/audio/games/hit.wav',
  miss: '/audio/games/miss.wav',
  sink: '/audio/games/sink.wav',
  reveal: '/audio/games/reveal.wav',
  flag: '/audio/games/flag.wav',
  boom: '/audio/games/boom.wav',
  enpassant: '/audio/games/enpassant.wav',
  key: '/audio/games/key.wav',
  error: '/audio/ui/error.wav',
  chime: '/audio/ui/chime.wav',
  send: '/audio/chat/send.wav',
  receive: '/audio/chat/receive.wav',
  notify: '/audio/chat/notify.wav',
  c4select: '/audio/connect4/c4select.wav',
  c4drop: '/audio/connect4/c4drop.wav',
  c4land: '/audio/connect4/c4land.wav',
  c4win: '/audio/connect4/c4win.wav',
  c4draw: '/audio/connect4/c4draw.wav',
  c4spill: '/audio/connect4/c4spill.wav',
  c4undo: '/audio/connect4/c4undo.wav',
  c4new: '/audio/connect4/c4new.wav',
  c4error: '/audio/connect4/c4error.wav',
}

const STORAGE_KEY = 'plutonium.playables.sound'

function readMuted() {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'off'
  } catch {
    return false
  }
}

let muted = readMuted()
const listeners = new Set<(muted: boolean) => void>()

export function isMuted() {
  return muted
}

export function setMuted(next: boolean) {
  muted = next
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? 'off' : 'on')
  } catch {
    // Private mode or a blocked store: the choice just does not persist.
  }
  listeners.forEach((listener) => listener(muted))
}

export function subscribeMuted(listener: (muted: boolean) => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Mute state for UI toggles; shared across every game. */
export function useMuted() {
  const [value, setValue] = useState(readMuted)
  useEffect(() => subscribeMuted(setValue), [])
  return [value, () => setMuted(!value)] as const
}

const players = new Map<SoundName, HTMLAudioElement>()

function preloadAll() {
  if (typeof Audio === 'undefined') return
  for (const name of Object.keys(FILES) as SoundName[]) player(name)
}

function player(name: SoundName) {
  let sound = players.get(name)
  if (!sound) {
    sound = new Audio(FILES[name])
    sound.preload = 'auto'
    players.set(name, sound)
  }
  return sound
}

/** Play one of the named effects. Safe to call from any handler; never throws. */
export function play(name: SoundName) {
  if (muted || typeof window === 'undefined') return
  try {
    if (players.size === 0) preloadAll()
    const sound = player(name)
    sound.currentTime = 0
    void sound.play().catch(() => undefined)
  } catch {
    // Audio is optional.
  }
}
