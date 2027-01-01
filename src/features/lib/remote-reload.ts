/*
 * Remote reload: an admin sends a reload signal to one account through the
 * Worker (/admin/reload). Every open client signed in with that user ID polls
 * its own signal in RTDB and reloads its page when the signal id changes.
 *
 * Users can turn this off in Settings > Friends permissions.
 */
import { onAuthChange } from '@/lib/cloud-store'
import { isBlockRemoteReload } from '@/lib/friends-permissions'
import { getRtdbToken } from '@/features/lib/presence/api'

const WORKER_URL = 'https://api.plutoniumnet.work'
const POLL_MS = 5000

function signalUrl(uid: string, token: string) {
  return `${WORKER_URL}/rtdb/reload_signal/${encodeURIComponent(uid)}?auth=${encodeURIComponent(token)}`
}

/**
 * Watches the reload signal for the signed in account. Mounted once in the
 * app shell. The first answer after a page load is only recorded, so an old
 * signal never causes a reload loop.
 */
export function startReloadListener(): () => void {
  let stopped = false
  let uid = ''
  let polling = false
  let timer: number | null = null
  let lastId = ''

  async function poll() {
    if (stopped || polling || !uid) return
    polling = true
    const liveUid = uid
    try {
      let token: string
      try {
        token = await getRtdbToken()
      } catch {
        return
      }
      if (stopped || liveUid !== uid) return

      const response = await fetch(signalUrl(liveUid, token), { cache: 'no-store' })
      if (!response.ok) return
      const body = (await response.json().catch(() => null)) as { id?: unknown } | null
      if (stopped || liveUid !== uid) return
      const id = typeof body?.id === 'string' ? body.id : ''
      if (!id) return
      if (!lastId) {
        lastId = id
        return
      }
      if (id === lastId) return
      lastId = id
      if (isBlockRemoteReload()) return
      window.location.reload()
    } catch {
      // The next poll tries again.
    } finally {
      polling = false
    }
  }

  function stopPolling() {
    if (timer !== null) {
      window.clearInterval(timer)
      timer = null
    }
  }

  const stopAuth = onAuthChange((user) => {
    const nextUid = user?.uid ?? ''
    if (nextUid === uid) return
    stopPolling()
    uid = nextUid
    lastId = ''
    if (!uid) return
    void poll()
    timer = window.setInterval(() => void poll(), POLL_MS)
  })

  return () => {
    stopped = true
    stopAuth()
    stopPolling()
  }
}
