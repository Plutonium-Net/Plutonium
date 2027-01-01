import { useEffect, useId } from 'react'
import { clearLocalActivity, setLocalActivity } from '@/features/lib/presence/tracker'
import { normalizeActivityInput, type PresenceActivityInput } from '@/features/lib/presence/types'

/**
 * Reports what the current page is doing while it is mounted. Pass null when
 * the user is not actually in the activity (menus, gates, error screens).
 */
export function usePresenceActivity(activity: PresenceActivityInput | null) {
  const owner = useId()
  const normalized = normalizeActivityInput(activity)
  const key = normalized ? JSON.stringify(normalized) : ''

  useEffect(() => {
    setLocalActivity(owner, key ? (JSON.parse(key) as PresenceActivityInput) : null)
  }, [owner, key])

  useEffect(() => () => clearLocalActivity(owner), [owner])
}
