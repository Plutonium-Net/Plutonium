import { useSyncExternalStore } from 'react'
import { getRadioPlayer, subscribeRadioPlayer } from '@/features/lib/radio/player'

export function useRadioPlayer() {
  return useSyncExternalStore(subscribeRadioPlayer, getRadioPlayer, getRadioPlayer)
}
