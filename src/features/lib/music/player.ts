import { claimPlayback, onPlaybackClaim } from '@/features/lib/playback-gate'
import { streamUrl, subscribeMusicServer, trackKey, type MusicTrack } from './api'
import { attachAnalyser } from './analyser'

export type MusicState = 'idle' | 'loading' | 'playing' | 'paused' | 'error'
export type MusicRepeat = 'off' | 'all' | 'one'

export type SavedMusicState = {
  queue: MusicTrack[]
  index: number
  position: number
  volume?: number
  muted?: boolean
  shuffle?: boolean
  repeat?: MusicRepeat
}

export type MusicSnapshot = {
  queue: MusicTrack[]
  index: number
  state: MusicState
  position: number
  duration: number
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: MusicRepeat
  error: string | null
}

let player: MusicSnapshot = {
  queue: [],
  index: -1,
  state: 'idle',
  position: 0,
  duration: 0,
  volume: 0.85,
  muted: false,
  shuffle: false,
  repeat: 'off',
  error: null,
}

const listeners = new Set<() => void>()
let audio: HTMLAudioElement | null = null
/* Position to resume at, waiting for its track to be loaded. */
let resume: { key: string; position: number } | null = null

function publish(next: Partial<MusicSnapshot>) {
  player = { ...player, ...next }
  listeners.forEach((listener) => listener())
}

export function subscribeMusicPlayer(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getMusicPlayer() {
  return player
}

export function trackOf(state: MusicSnapshot): MusicTrack | null {
  return state.index >= 0 ? (state.queue[state.index] ?? null) : null
}

/* One detached element, so the song survives navigating away from the page. */
function element() {
  if (audio) return audio

  const media = new Audio()
  media.preload = 'auto'
  // The stream route sends ACAO:*, so keeping the graph readable costs nothing
  // and lets an analyser be attached later the same way radio does it.
  media.crossOrigin = 'anonymous'
  media.volume = player.volume
  media.muted = player.muted

  media.addEventListener('playing', () => publish({ state: 'playing', error: null }))
  media.addEventListener('waiting', () => {
    if (player.state === 'playing' || player.state === 'loading') publish({ state: 'loading' })
  })
  media.addEventListener('pause', () => {
    if (player.state !== 'idle' && player.state !== 'error') publish({ state: 'paused' })
  })
  media.addEventListener('timeupdate', () => publish({ position: media.currentTime }))
  media.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(media.duration) && media.duration > 0) publish({ duration: media.duration })
  })
  media.addEventListener('ended', () => advance(true))
  media.addEventListener('error', () => {
    if (media.src) publish({ state: 'error', error: 'Stream unavailable' })
  })

  audio = media
  // Built on the first play, inside the click that starts it, so the graph is
  // allowed to run and the bottom trace has real levels from the first frame.
  attachAnalyser(media)
  return media
}

function load(index: number, autoplay = true) {
  const track = player.queue[index]
  if (!track) return

  const media = element()
  publish({
    index,
    state: autoplay ? 'loading' : 'paused',
    position: 0,
    duration: track.duration ?? 0,
    error: null,
  })
  media.src = streamUrl(track)

  /* A restored session resumes where it left off once the track can seek. */
  if (resume && resume.key === trackKey(track)) {
    const target = resume.position
    resume = null
    const apply = () => {
      if (target > 0 && Number.isFinite(media.duration) && target < media.duration - 1) {
        media.currentTime = target
        publish({ position: target })
      }
    }
    if (media.readyState >= 1) apply()
    else media.addEventListener('loadedmetadata', apply, { once: true })
  } else {
    resume = null
  }

  if (!autoplay) return
  claimPlayback('music')
  void media.play().catch(() => publish({ state: 'error', error: 'Stream unavailable' }))
}

function advance(auto: boolean) {
  const { queue, index, repeat, shuffle } = player
  if (!queue.length) return

  if (auto && repeat === 'one') {
    const media = element()
    media.currentTime = 0
    void media.play().catch(() => publish({ state: 'error', error: 'Stream unavailable' }))
    return
  }

  const last = index >= queue.length - 1
  if (auto && last && repeat === 'off') {
    publish({ state: 'paused', position: 0 })
    return
  }

  let next = (index + 1) % queue.length
  if (shuffle && queue.length > 1) {
    while (next === index) next = Math.floor(Math.random() * queue.length)
  }
  load(next)
}

export function playQueue(tracks: MusicTrack[], startIndex = 0) {
  if (!tracks.length) return
  const index = Math.min(Math.max(0, startIndex), tracks.length - 1)
  publish({ queue: tracks, index, position: 0, duration: tracks[index].duration ?? 0 })
  load(index)
}

/* Puts a saved session back without starting playback. */
export function restoreMusic(saved: SavedMusicState) {
  const volume =
    typeof saved.volume === 'number' ? Math.min(1, Math.max(0, saved.volume)) : player.volume
  const muted = typeof saved.muted === 'boolean' ? saved.muted : player.muted
  const shuffle = typeof saved.shuffle === 'boolean' ? saved.shuffle : player.shuffle
  const repeat = saved.repeat ?? player.repeat

  if (audio) {
    audio.volume = volume
    audio.muted = muted
  }

  /* Local activity wins: never replace a queue the user started themselves. */
  if (player.queue.length || !saved.queue.length) {
    publish({ volume, muted, shuffle, repeat })
    return
  }

  const index = Math.min(Math.max(0, saved.index), saved.queue.length - 1)
  const track = saved.queue[index]
  const position = Math.max(0, saved.position || 0)

  resume = { key: trackKey(track), position }
  publish({
    queue: saved.queue,
    index,
    state: 'paused',
    position,
    duration: track.duration ?? 0,
    volume,
    muted,
    shuffle,
    repeat,
    error: null,
  })
}

export function playTrack(track: MusicTrack) {
  const existing = player.queue.findIndex(
    (queued) => String(queued.id) === String(track.id) && queued.source === track.source,
  )
  if (existing >= 0) {
    load(existing)
    return
  }
  const queue = [...player.queue, track]
  publish({ queue, index: queue.length - 1 })
  load(queue.length - 1)
}

export function addToQueue(track: MusicTrack) {
  const already = player.queue.some(
    (queued) => String(queued.id) === String(track.id) && queued.source === track.source,
  )
  if (already) return
  publish({ queue: [...player.queue, track] })
}

export function removeFromQueue(index: number) {
  const queue = player.queue.filter((_, i) => i !== index)
  if (index === player.index) {
    publish({ queue, index: -1, state: 'idle', position: 0, duration: 0 })
    if (audio) {
      audio.pause()
      audio.removeAttribute('src')
    }
    return
  }
  publish({ queue, index: index < player.index ? player.index - 1 : player.index })
}

export function jumpTo(index: number) {
  if (index < 0 || index >= player.queue.length) return
  load(index)
}

export function togglePlay() {
  const track = trackOf(player)
  if (!track) return

  const media = element()

  if (player.state === 'playing' || player.state === 'loading') {
    media.pause()
    publish({ state: 'paused' })
    return
  }

  if (player.state === 'error') {
    load(player.index)
    return
  }

  if (!media.src) {
    load(player.index)
    return
  }

  claimPlayback('music')
  publish({ state: 'loading' })
  void media.play().catch(() => publish({ state: 'error', error: 'Stream unavailable' }))
}

export function nextTrack() {
  advance(false)
}

export function prevTrack() {
  const media = element()
  if (media.currentTime > 3) {
    media.currentTime = 0
    publish({ position: 0 })
    return
  }
  if (!player.queue.length) return
  const index = player.index <= 0 ? player.queue.length - 1 : player.index - 1
  load(index)
}

export function seek(seconds: number) {
  const media = element()
  const next = Math.min(Math.max(0, seconds), player.duration || media.duration || 0)
  media.currentTime = next
  publish({ position: next })
}

export function setMusicVolume(volume: number) {
  const next = Math.min(1, Math.max(0, volume))
  publish({ volume: next })
  if (audio) audio.volume = next
}

export function toggleMusicMute() {
  publish({ muted: !player.muted })
  if (audio) audio.muted = player.muted
}

export function toggleShuffle() {
  publish({ shuffle: !player.shuffle })
}

export function cycleRepeat() {
  const order: MusicRepeat[] = ['off', 'all', 'one']
  publish({ repeat: order[(order.indexOf(player.repeat) + 1) % order.length] })
}

export type PartyMusicTarget = {
  queue: MusicTrack[]
  index: number
  position: number
  playing: boolean
  shuffle: boolean
  repeat: MusicRepeat
}

/* Follows a listen party host without touching this listener's own volume. */
export function syncPartyMusic(target: PartyMusicTarget) {
  if (!target.queue.length) return
  const index = Math.min(Math.max(0, target.index), target.queue.length - 1)
  const track = target.queue[index]
  const current = trackOf(player)
  const sameTrack = Boolean(
    current && String(current.id) === String(track.id) && current.source === track.source,
  )
  const queueChanged =
    player.queue.length !== target.queue.length ||
    player.queue.some((item, i) => {
      const next = target.queue[i]
      return !next || String(item.id) !== String(next.id) || item.source !== next.source
    })
  const position = Math.max(0, target.position)
  const media = element()

  if (!sameTrack || queueChanged || !media.src) {
    resume = { key: trackKey(track), position }
    publish({
      queue: target.queue,
      index,
      shuffle: target.shuffle,
      repeat: target.repeat,
      position,
      duration: track.duration ?? 0,
    })
    load(index, target.playing)
    return
  }

  publish({ shuffle: target.shuffle, repeat: target.repeat })
  if (target.playing) {
    if (media.paused) {
      publish({ state: 'loading' })
      claimPlayback('music')
      void media.play().catch(() => publish({ state: 'error', error: 'Stream unavailable' }))
    }
  } else if (!media.paused) {
    media.pause()
    publish({ state: 'paused' })
  }

  const limit = Number.isFinite(media.duration) && media.duration > 0 ? media.duration : 0
  const desired = limit ? Math.min(position, Math.max(0, limit - 1)) : position
  if (media.readyState >= 1 && Math.abs(media.currentTime - desired) > 2) {
    media.currentTime = desired
    publish({ position: desired })
  }
}

/* A new music server reloads the current stream from the same spot. */
subscribeMusicServer(() => {
  const current = trackOf(player)
  const media = audio
  if (!current || !media || !media.src) return
  const wasPlaying = player.state === 'playing' || player.state === 'loading'
  const position = media.currentTime || player.position
  resume = { key: trackKey(current), position }
  load(player.index, wasPlaying)
})

/* Yields the output to whichever other source claimed it. */
export function pauseMusic() {
  if (audio && !audio.paused) audio.pause()
  if (player.state === 'playing' || player.state === 'loading') publish({ state: 'paused' })
}

onPlaybackClaim((owner) => {
  if (owner !== 'music') pauseMusic()
})
