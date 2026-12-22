import { currentSession, getDoc, isSignedIn, onAuthChange, setDoc } from '@/lib/cloud-store'

// The Plumc client keeps its settings, servers and profile in one document,
// stored with the same account-scoped layout the HTML games use: the document
// lives under the signed-in player's tree, so it follows the account instead of
// the browser.
export const CLIENT_SYNC_DOC = 'game_saves/pluto-client'

const WRITE_DELAY = 1200
const RETRY_DELAY = 15000
const MAX_CHARS = 900_000
const SNAPSHOT_DELAY = 1200

export type ClientSyncStatus = 'signedout' | 'loading' | 'ready' | 'saving' | 'saved' | 'error'

export type ClientSyncState = {
  status: ClientSyncStatus
  signedIn: boolean
  restored: boolean
  savedAt: number | null
  detail?: string
}

// Message contract with the client page (see the cloud sync block in
// plumc/site/index.html). The client only moves documents; the account and the
// writes stay on this side, where the session lives.
type ClientMessage = { plu?: boolean; type?: string; doc?: unknown }

export type ClientSyncBridge = {
  getState(): ClientSyncState
  subscribe(listener: () => void): () => void
  /**
   * Resolves once the account document has been fetched - or found absent,
   * refused, or slow enough to give up on. The client is only mounted after
   * this, so it never boots on a default profile and gets patched afterwards.
   */
  initialLoad: Promise<void>
  dispose(): void
}

function statusLabel(state: ClientSyncState) {
  switch (state.status) {
    case 'signedout':
      return 'Sign in to Plutonium to sync'
    case 'loading':
      return 'Restoring from your account…'
    case 'ready':
      return 'Cloud sync ready'
    case 'saving':
      return 'Saving…'
    case 'saved':
      return state.savedAt ? `Saved ${new Date(state.savedAt).toLocaleTimeString()}` : 'Saved'
    default:
      return state.detail ? `Sync failed: ${state.detail}` : 'Sync failed'
  }
}

function errorText(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback
}

export function createClientSyncBridge(getFrame: () => HTMLIFrameElement | null): ClientSyncBridge {
  let state: ClientSyncState = {
    status: isSignedIn() ? 'ready' : 'signedout',
    signedIn: isSignedIn(),
    restored: false,
    savedAt: null,
  }
  let pendingDoc: string | null = null
  let applied = false
  let clientReady = false
  let queued: string | null = null
  let signature = ''
  let writeTimer: number | null = null
  let snapshotTimer: number | null = null
  let retryAfter = 0
  let disposed = false
  const listeners = new Set<() => void>()

  // One-shot gate for mounting the client. Every path out of the first restore
  // (found, empty, signed out, failed, or timed out) opens it.
  let releaseInitialLoad: () => void = () => {}
  const initialLoad = new Promise<void>((resolve) => {
    releaseInitialLoad = resolve
  })
  let initialLoadDone = false
  let initialLoadTimer: number | null = null

  function completeInitialLoad() {
    if (initialLoadDone) return
    initialLoadDone = true
    if (initialLoadTimer) {
      window.clearTimeout(initialLoadTimer)
      initialLoadTimer = null
    }
    releaseInitialLoad()
  }

  function frameWindow() {
    return getFrame()?.contentWindow ?? null
  }

  function post(message: Record<string, unknown>) {
    const win = frameWindow()
    if (!win) return
    try {
      win.postMessage({ plu: true, ...message }, '*')
    } catch {
    }
  }

  function publish() {
    const session = currentSession()
    post({
      type: 'plu_sync_state',
      status: statusLabel(state),
      mode: state.status === 'error' ? 'error' : state.status === 'signedout' ? 'signedout' : 'ok',
      account: session?.displayName || session?.email || 'Plutonium account',
      signedIn: state.signedIn,
      restored: state.restored,
      savedAt: state.savedAt,
    })
  }

  function setState(next: Partial<ClientSyncState>) {
    state = { ...state, ...next }
    listeners.forEach((listener) => listener())
    publish()
  }

  function pushPending() {
    if (!pendingDoc || applied || !clientReady) return
    post({ type: 'plu_sync_restore', doc: pendingDoc })
    applied = true
  }

  function scheduleSnapshot() {
    // Nothing is written without an account, and a pending collect request
    // would only time out into a misleading error.
    if (!isSignedIn()) return
    if (snapshotTimer) window.clearTimeout(snapshotTimer)
    snapshotTimer = window.setTimeout(() => {
      snapshotTimer = null
      if (!disposed) post({ type: 'plu_sync_request' })
    }, SNAPSHOT_DELAY)
  }

  function flush() {
    if (writeTimer) {
      window.clearTimeout(writeTimer)
      writeTimer = null
    }
    const doc = queued
    queued = null
    if (!doc || doc === signature || disposed) return

    if (doc.length > MAX_CHARS) {
      signature = doc
      setState({ status: 'error', detail: 'This client save is too large to upload' })
      return
    }

    setState({ status: 'saving' })
    void setDoc(CLIENT_SYNC_DOC, { doc, updatedAt: Date.now() })
      .then(() => {
        if (disposed) return
        signature = doc
        retryAfter = 0
        setState({ status: 'saved', savedAt: Date.now(), detail: undefined })
      })
      .catch((err: unknown) => {
        if (disposed) return
        retryAfter = Date.now() + RETRY_DELAY
        setState({ status: 'error', detail: errorText(err, 'Save failed') })
      })
  }

  function queueWrite(doc: string) {
    if (!isSignedIn()) {
      setState({ status: 'signedout', signedIn: false, restored: false })
      return
    }
    if (doc === signature) return
    if (Date.now() < retryAfter) return
    queued = doc
    if (writeTimer) window.clearTimeout(writeTimer)
    writeTimer = window.setTimeout(flush, WRITE_DELAY)
  }

  function restore() {
    if (!isSignedIn()) {
      pendingDoc = null
      applied = false
      setState({ status: 'signedout', signedIn: false, restored: false })
      completeInitialLoad()
      return
    }

    setState({ status: 'loading', signedIn: true })
    void getDoc(CLIENT_SYNC_DOC)
      .then((record) => {
        if (disposed) return
        const doc = typeof record?.doc === 'string' ? record.doc : ''
        if (doc) {
          pendingDoc = doc
          signature = doc
          applied = false
          pushPending()
        }
        setState({ status: 'ready', restored: true })
        // A document is only pushed once the client says it applied it; with
        // nothing to restore there is nothing to overwrite, so the local state
        // can go up straight away.
        if (!doc) scheduleSnapshot()
      })
      .catch((err: unknown) => {
        if (disposed) return
        setState({ status: 'error', restored: false, detail: errorText(err, 'Could not load the save') })
      })
      .finally(() => {
        if (!disposed) completeInitialLoad()
      })
  }

  function onMessage(event: MessageEvent) {
    const win = frameWindow()
    if (!win || event.source !== win) return
    const data = event.data as ClientMessage | null
    if (!data || data.plu !== true) return

    if (data.type === 'plu_sync_ready') {
      clientReady = true
      pushPending()
      publish()
      if (!state.restored && isSignedIn()) restore()
      // Nothing queued to apply and the client waited for the fetch: the
      // snapshot request made before the frame existed went nowhere, so ask
      // again now that it can hear it.
      else if (!pendingDoc) scheduleSnapshot()
      return
    }

    if (data.type === 'plu_sync_applied') {
      // The client consumed the restored document. Only now is its state a
      // safe thing to upload.
      scheduleSnapshot()
      return
    }

    if (data.type === 'plu_sync_data' && typeof data.doc === 'string') {
      queueWrite(data.doc)
      return
    }

    if (data.type === 'plu_sync_pull') {
      // The Download button: forget the pushed document so the fresh copy is
      // handed to the client even if it matches what was already sent.
      if (!isSignedIn()) {
        setState({ status: 'signedout', signedIn: false, restored: false })
        return
      }
      applied = false
      pendingDoc = null
      clientReady = true
      restore()
      return
    }

    if (data.type === 'plu_sync_signin') {
      window.dispatchEvent(new Event('plu:open-account'))
    }
  }

  window.addEventListener('message', onMessage)
  const stopAuth = onAuthChange(() => {
    if (disposed) return
    restore()
  })

  restore()
  // A stalled network must not leave the client on a blank screen forever.
  initialLoadTimer = window.setTimeout(completeInitialLoad, 8000)

  return {
    initialLoad,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispose() {
      flush()
      disposed = true
      window.removeEventListener('message', onMessage)
      stopAuth()
      if (writeTimer) window.clearTimeout(writeTimer)
      if (snapshotTimer) window.clearTimeout(snapshotTimer)
      completeInitialLoad()
      listeners.clear()
    },
  }
}
