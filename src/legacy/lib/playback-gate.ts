/*
 * One audio source at a time. Both players claim the output when they start,
 * and everyone else lets go, so starting music pauses the radio and starting
 * the radio pauses music without the two player modules importing each other.
 */
export type PlaybackOwner = 'radio' | 'music'

const listeners = new Set<(owner: PlaybackOwner) => void>()

export function claimPlayback(owner: PlaybackOwner) {
  listeners.forEach((listener) => listener(owner))
}

export function onPlaybackClaim(listener: (owner: PlaybackOwner) => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
