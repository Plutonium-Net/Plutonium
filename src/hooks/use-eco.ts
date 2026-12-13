import { useSyncExternalStore } from 'react'
import { getEco, subscribeEco } from '@/lib/eco'

export function useEco() {
  return useSyncExternalStore(subscribeEco, getEco, getEco)
}
