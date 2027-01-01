import { useEffect, useState } from 'react'
import { subscribePresence, type PresenceRecord } from '@/features/lib/presence/api'

const POLL_MS = 10_000

/** Polls RTDB presence for the given uids and returns only online entries. */
export function usePresenceMap(uids: string[]): Record<string, PresenceRecord> {
  const key = [...new Set(uids.filter((uid) => typeof uid === 'string' && uid))].sort().join('\n')
  const [presence, setPresence] = useState<Record<string, PresenceRecord>>({})

  useEffect(() => {
    const list = key ? key.split('\n') : []
    setPresence({})
    if (!list.length) return
    return subscribePresence(list, setPresence, POLL_MS)
  }, [key])

  return presence
}
