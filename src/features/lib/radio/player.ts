import { claimPlayback, onPlaybackClaim } from '@/features/lib/playback-gate'
import { attachAnalyser } from './analyser'
import type { RadioChannel } from './api'

export type RadioPlayerState = 'idle' | 'loading' | 'playing' | 'paused' | 'error'

export type RadioTrack = { artist: string | null; title: string | null }

export type RadioPlayerSnapshot = {
  channel: RadioChannel | null
  base: string
  state: RadioPlayerState
  track: RadioTrack | null
  volume: number
  muted: boolean
}

let player: RadioPlayerSnapshot = {
  channel: null,
  base: '',
  state: 'idle',
  track: null,
  volume: 0.8,
  muted: false,
}

const listeners = new Set<() => void>()
let audio: HTMLAudioElement | null = null
let trackTimer: ReturnType<typeof setInterval> | null = null
let trackToken = 0

function publish(next: Partial<RadioPlayerSnapshot>) {
  player = { ...player, ...next }
  listeners.forEach((listener) => listener())
}

export function subscribeRadioPlayer(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getRadioPlayer() {
  return player
}

/* Hands the output to whoever claimed it, so radio and music never overlap. */
export function pauseRadio() {
  if (audio && !audio.paused) audio.pause()
  if (player.state === 'playing' || player.state === 'loading') publish({ state: 'paused' })
}

onPlaybackClaim((owner) => {
  if (owner !== 'radio') pauseRadio()
})

/*
 * One detached audio element lives outside React, so the stream keeps playing
 * when the radio page unmounts because its tab was closed or switched away from.
 */
function element() {
  if (audio) return audio

  const media = new Audio()
  media.preload = 'none'
  media.crossOrigin = 'anonymous'
  media.volume = player.volume
  media.muted = player.muted
  media.addEventListener('playing', () => {
    attachAnalyser(media)
    publish({ state: 'playing' })
  })
  media.addEventListener('waiting', () => publish({ state: 'loading' }))
  media.addEventListener('pause', () => {
    if (player.state !== 'loading') publish({ state: 'paused' })
  })
  media.addEventListener('error', () => {
    if (media.src) publish({ state: 'error' })
  })

  audio = media
  return media
}

function watchTrack(channel: RadioChannel, base: string) {
  const token = ++trackToken
  if (trackTimer) {
    clearInterval(trackTimer)
    trackTimer = null
  }

  const load = async () => {
    try {
      const response = await fetch(new URL(channel.nowPlayingUrl, base))
      if (!response.ok) return
      const body = (await response.json()) as { nowPlaying?: RadioTrack | null }
      if (token === trackToken) publish({ track: body.nowPlaying ?? null })
    } catch {
      /* the stream still plays without metadata */
    }
  }

  void load()
  trackTimer = setInterval(load, 20000)
}

export function playChannel(channel: RadioChannel, base: string) {
  const media = element()

  if (player.channel?.id === channel.id) {
    if (media.paused) {
      publish({ state: 'loading' })
      claimPlayback('radio')
      void media.play().catch(() => publish({ state: 'error' }))
    } else {
      media.pause()
    }
    return
  }

  publish({ channel, base, state: 'loading', track: null })
  claimPlayback('radio')
  media.src = new URL(channel.streamUrl, base).toString()
  void media.play().catch(() => publish({ state: 'error' }))
  watchTrack(channel, base)
}

export type RadioRestore = {
  channel: RadioChannel | null
  base: string
  playing: boolean
  volume: number
  muted: boolean
}

/* Applies a state pulled from the account, without pushing it straight back. */
export function restoreRadio(next: RadioRestore) {
  const volume = Math.min(1, Math.max(0, next.volume))
  const media = element()

  media.volume = volume
  media.muted = next.muted

  if (!next.channel || !next.base) {
    publish({ volume, muted: next.muted })
    return
  }

  publish({ channel: next.channel, base: next.base, track: null, volume, muted: next.muted, state: 'paused' })
  media.src = new URL(next.channel.streamUrl, next.base).toString()
  watchTrack(next.channel, next.base)

  if (!next.playing) return

  // Browsers can refuse this without a gesture; land on paused rather than error.
  publish({ state: 'loading' })
  claimPlayback('radio')
  void media.play().catch(() => publish({ state: 'paused' }))
}

export type PartyRadioTarget = {
  channel: RadioChannel
  base: string
  playing: boolean
}

/* Follows a listen party host's station without changing this listener's volume. */
export function syncPartyRadio(target: PartyRadioTarget) {
  const current = player.channel
  const same = Boolean(current && current.id === target.channel.id && player.base === target.base)
  const media = element()

  if (!same) {
    restoreRadio({
      channel: target.channel,
      base: target.base,
      playing: target.playing,
      volume: player.volume,
      muted: player.muted,
    })
    return
  }

  if (target.playing) {
    if (media.paused) {
      publish({ state: 'loading' })
      claimPlayback('radio')
      void media.play().catch(() => publish({ state: 'error' }))
    }
  } else if (!media.paused) {
    media.pause()
    publish({ state: 'paused' })
  }
}

export function setVolume(volume: number) {
  const next = Math.min(1, Math.max(0, volume))
  publish({ volume: next })
  if (audio) audio.volume = next
}

export function toggleMute() {
  publish({ muted: !player.muted })
  if (audio) audio.muted = player.muted
}
