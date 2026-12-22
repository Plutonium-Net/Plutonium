import { useSyncExternalStore } from 'react'
import { getMusicPlayer, subscribeMusicPlayer } from '@/legacy/lib/music/player'

export function useMusicPlayer() {
  return useSyncExternalStore(subscribeMusicPlayer, getMusicPlayer, getMusicPlayer)
}
