import { useSyncExternalStore } from 'react'
import { getWatchParty, subscribeWatchParty } from '@/legacy/lib/watch-party'

export function useWatchParty() {
  return useSyncExternalStore(subscribeWatchParty, getWatchParty, getWatchParty)
}
