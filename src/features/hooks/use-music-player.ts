import { useSyncExternalStore } from 'react'
import { getMusicPlayer, subscribeMusicPlayer } from '@/features/lib/music/player'

export function useMusicPlayer() {
  return useSyncExternalStore(subscribeMusicPlayer, getMusicPlayer, getMusicPlayer)
}
