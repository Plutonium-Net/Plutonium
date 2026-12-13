import { useSyncExternalStore } from 'react'
import { getDock, subscribeDock } from '@/lib/dock'

export function useDock() {
  return useSyncExternalStore(subscribeDock, getDock, getDock)
}
