import { useSyncExternalStore } from 'react'
import { getPins, subscribePins } from '@/features/lib/pins'

export function usePins() {
  return useSyncExternalStore(subscribePins, getPins, getPins)
}
