import { useSyncExternalStore } from 'react'
import { getCloak, subscribeCloak } from '@/legacy/lib/cloak'

export function useCloak() {
  return useSyncExternalStore(subscribeCloak, getCloak, getCloak)
}
