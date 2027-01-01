import { vcServerLabel, vcWsUrl } from './servers'

export type VcSignal = { type: string; [key: string]: unknown }

export type VcConnection = {
  server: string
  serverLabel: string
  uid: string
  send: (message: Record<string, unknown>) => boolean
  sendAudio: (frame: ArrayBuffer) => boolean
  close: () => void
  onMessage: ((message: VcSignal) => void) | null
  onAudio: ((frame: ArrayBuffer) => void) | null
  onClose: (() => void) | null
}

const MAX_AUDIO_BACKLOG = 256 * 1024

function connectOne(server: string, token: string, timeoutMs: number): Promise<VcConnection> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(vcWsUrl(server))
    ws.binaryType = 'arraybuffer'
    let settled = false
    let manualClose = false
    let connection: VcConnection | null = null

    const timer = window.setTimeout(() => {
      fail(new Error('The call server did not answer.'))
    }, timeoutMs)

    function fail(error: Error) {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      try {
        ws.close()
      } catch {
        // Already closed.
      }
      reject(error)
    }

    ws.onopen = () => {
      try {
        ws.send(JSON.stringify({ type: 'auth', token }))
      } catch {
        fail(new Error('Could not reach the call server.'))
      }
    }

    ws.onerror = () => {
      if (!settled) fail(new Error('Could not reach the call server.'))
    }

    ws.onclose = () => {
      if (!settled) {
        fail(new Error('The call server closed the connection.'))
        return
      }
      if (!manualClose) connection?.onClose?.()
    }

    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') {
        if (!settled) return
        if (event.data instanceof ArrayBuffer) {
          if (!manualClose) connection?.onAudio?.(event.data)
          return
        }
        if (typeof Blob !== 'undefined' && event.data instanceof Blob) {
          void event.data
            .arrayBuffer()
            .then((buffer) => {
              if (settled && !manualClose) connection?.onAudio?.(buffer)
            })
            .catch(() => {})
        }
        return
      }

      let message: unknown
      try {
        message = JSON.parse(event.data)
      } catch {
        return
      }
      if (!message || typeof message !== 'object' || Array.isArray(message)) return
      const msg = message as Record<string, unknown>
      if (typeof msg.type !== 'string') return

      if (!settled) {
        if (msg.type === 'ready') {
          settled = true
          window.clearTimeout(timer)
          const socket = ws
          connection = {
            server,
            serverLabel: vcServerLabel(server),
            uid: typeof msg.uid === 'string' ? msg.uid : '',
            send(payload) {
              if (socket.readyState !== WebSocket.OPEN) return false
              try {
                socket.send(JSON.stringify(payload))
                return true
              } catch {
                return false
              }
            },
            sendAudio(frame) {
              if (socket.readyState !== WebSocket.OPEN) return false
              if (socket.bufferedAmount > MAX_AUDIO_BACKLOG) return false
              try {
                socket.send(frame)
                return true
              } catch {
                return false
              }
            },
            close() {
              manualClose = true
              connection!.onMessage = null
              connection!.onAudio = null
              connection!.onClose = null
              try {
                socket.close()
              } catch {
                // Already closed.
              }
            },
            onMessage: null,
            onAudio: null,
            onClose: null,
          }
          resolve(connection)
          return
        }
        if (msg.type === 'error') {
          fail(
            new Error(
              typeof msg.message === 'string' && msg.message
                ? msg.message
                : 'Could not connect to the call server.',
            ),
          )
        }
        return
      }

      connection?.onMessage?.(msg as VcSignal)
    }
  })
}

export async function connectVcSocket({
  token,
  candidates,
  timeoutMs = 5000,
}: {
  token: string
  candidates: string[]
  timeoutMs?: number
}): Promise<VcConnection> {
  let lastError: Error = new Error('No call server is available right now.')
  for (const server of candidates) {
    try {
      return await connectOne(server, token, timeoutMs)
    } catch (error) {
      if (error instanceof Error && error.message) lastError = error
    }
  }
  throw lastError
}
