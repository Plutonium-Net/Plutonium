import { useSyncExternalStore } from 'react'
import { getWatchParty, subscribeWatchParty } from '@/features/lib/watch-party'

export function useWatchParty() {
  return useSyncExternalStore(subscribeWatchParty, getWatchParty, getWatchParty)
}
