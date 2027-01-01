import { useSyncExternalStore } from 'react'
import { getCloak, subscribeCloak } from '@/features/lib/cloak'

export function useCloak() {
  return useSyncExternalStore(subscribeCloak, getCloak, getCloak)
}
