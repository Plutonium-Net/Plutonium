import { useSyncExternalStore } from 'react'
import { getRadioPlayer, subscribeRadioPlayer } from '@/legacy/lib/radio/player'

export function useRadioPlayer() {
  return useSyncExternalStore(subscribeRadioPlayer, getRadioPlayer, getRadioPlayer)
}
