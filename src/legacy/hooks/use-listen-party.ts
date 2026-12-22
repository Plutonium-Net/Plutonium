import { useSyncExternalStore } from 'react'
import { getListenParty, subscribeListenParty } from '@/legacy/lib/listen-party'

export function useListenParty() {
  return useSyncExternalStore(subscribeListenParty, getListenParty, getListenParty)
}
