import { useSyncExternalStore } from 'react'
import { getListenParty, subscribeListenParty } from '@/features/lib/listen-party'

export function useListenParty() {
  return useSyncExternalStore(subscribeListenParty, getListenParty, getListenParty)
}
