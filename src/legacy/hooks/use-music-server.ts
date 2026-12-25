import { useSyncExternalStore } from 'react'
import {
  getMusicServerId,
  getMusicServerPreference,
  subscribeMusicServer,
} from '@/legacy/lib/music/api'

export function useMusicServer() {
  const id = useSyncExternalStore(subscribeMusicServer, getMusicServerId, getMusicServerId)
  const preference = useSyncExternalStore(
    subscribeMusicServer,
    getMusicServerPreference,
    getMusicServerPreference,
  )
  return { id, preference }
}
