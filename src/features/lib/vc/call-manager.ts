/**
 * 1-on-1 voice calls. The Node WebSocket server handles call setup and relays
 * 16 kHz PCM audio frames between the two callers. No WebRTC connection is used.
 */
import { currentSession, getAuthHeader } from '@/lib/cloud-store'
import { sendCallInvite } from '@/features/lib/pchat/invites'
import {
  CALL_INVITE_TTL_MS,
  isCallInviteExpired,
  normalizeCallInvite,
  type CallInvite,
} from '@/features/lib/social/call-invite'
import { createVoiceAudio, type VoiceAudioEngine } from './audio'
import { connectVcSocket, type VcConnection, type VcSignal } from './signaling'
import { rankedVcServers, vcServerLabel } from './servers'

export type VoiceCallPhase =
  | 'idle'
  | 'starting'
  | 'ringing'
  | 'joining'
  | 'connecting'
  | 'active'
  | 'ended'
  | 'error'

export type VoiceCallPeer = {
  uid: string
  name: string
  handle: string
  photoUrl: string
}

export type VoiceCallSnapshot = {
  phase: VoiceCallPhase
  role: 'caller' | 'callee' | null
  callId: string
  peer: VoiceCallPeer | null
  server: string
  serverLabel: string
  muted: boolean
  startedAt: number
  connectedAt: number
  error: string
}

const RING_TIMEOUT_MS = 60_000
const CALL_MAX_AGE_MS = 4 * 60 * 60 * 1000
const ACK_TIMEOUT_MS = 8_000

const EMPTY_SNAPSHOT: VoiceCallSnapshot = {
  phase: 'idle',
  role: null,
  callId: '',
  peer: null,
  server: '',
  serverLabel: '',
  muted: false,
  startedAt: 0,
  connectedAt: 0,
  error: '',
}

type AckWaiter = {
  type: 'call-opened' | 'call-joined'
  resolve: () => void
  reject: (error: Error) => void
  timer: number
}

type Runtime = {
  role: 'caller' | 'callee'
  callId: string
  peer: VoiceCallPeer
  phase: VoiceCallPhase
  startedAt: number
  closed: boolean
  conn: VcConnection | null
  localStream: MediaStream | null
  audio: VoiceAudioEngine | null
  peerJoined: boolean
  ack: AckWaiter | null
  ringTimer: number | null
  connectedAt: number
  muted: boolean
}

let snapshot: VoiceCallSnapshot = { ...EMPTY_SNAPSHOT }
const listeners = new Set<() => void>()
let runtime: Runtime | null = null

function publish(patch: Partial<VoiceCallSnapshot>) {
  snapshot = { ...snapshot, ...patch }
  listeners.forEach((listener) => {
    try {
      listener()
    } catch {
      // A listener should not break call state updates.
    }
  })
}

function publishFor(rt: Runtime, patch: Partial<VoiceCallSnapshot>) {
  if (runtime !== rt) return
  if (patch.phase) rt.phase = patch.phase
  if (typeof patch.connectedAt === 'number') rt.connectedAt = patch.connectedAt
  if (typeof patch.muted === 'boolean') rt.muted = patch.muted
  publish(patch)
}

export function subscribeVoiceCall(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getVoiceCall(): VoiceCallSnapshot {
  return snapshot
}

function errorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message
  return 'The call could not start.'
}

async function authToken() {
  const headers = await getAuthHeader()
  const token = headers.Authorization.replace(/^Bearer\s+/i, '').trim()
  if (!token) throw new Error('Sign in to use calls.')
  return token
}

async function openMicrophone(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot use a microphone for calls.')
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    })
  } catch (error) {
    const name = error instanceof DOMException ? error.name : ''
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw new Error('Allow microphone access to make a call.')
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      throw new Error('No microphone was found.')
    }
    throw new Error('Could not turn on the microphone.')
  }
}

function createRuntime(input: {
  role: 'caller' | 'callee'
  callId: string
  peer: VoiceCallPeer
  phase: VoiceCallPhase
}): Runtime {
  return {
    role: input.role,
    callId: input.callId,
    peer: input.peer,
    phase: input.phase,
    startedAt: Date.now(),
    closed: false,
    conn: null,
    localStream: null,
    audio: null,
    peerJoined: false,
    ack: null,
    ringTimer: null,
    connectedAt: 0,
    muted: false,
  }
}

function settleAck(rt: Runtime) {
  const ack = rt.ack
  if (!ack) return
  rt.ack = null
  window.clearTimeout(ack.timer)
  ack.resolve()
}

function settleAckError(rt: Runtime, error: Error) {
  const ack = rt.ack
  if (!ack) return
  rt.ack = null
  window.clearTimeout(ack.timer)
  ack.reject(error)
}

function waitForAck(rt: Runtime, type: AckWaiter['type']): Promise<void> {
  return new Promise((resolve, reject) => {
    if (rt.closed) {
      reject(new Error('Call ended.'))
      return
    }
    const timer = window.setTimeout(() => {
      if (rt.ack?.type !== type) return
      rt.ack = null
      reject(new Error('The call server did not answer.'))
    }, ACK_TIMEOUT_MS)
    rt.ack = {
      type,
      resolve: () => {
        window.clearTimeout(timer)
        resolve()
      },
      reject: (error) => {
        window.clearTimeout(timer)
        reject(error)
      },
      timer,
    }
  })
}

function teardown(rt: Runtime) {
  if (rt.ringTimer !== null) {
    window.clearTimeout(rt.ringTimer)
    rt.ringTimer = null
  }
  if (rt.audio) {
    const audio = rt.audio
    rt.audio = null
    audio.stop()
  }
  if (rt.localStream) {
    rt.localStream.getTracks().forEach((track) => track.stop())
    rt.localStream = null
  }
  if (rt.conn) {
    const conn = rt.conn
    rt.conn = null
    conn.onMessage = null
    conn.onAudio = null
    conn.onClose = null
    conn.close()
  }
  rt.peerJoined = false
  settleAckError(rt, new Error('Call ended.'))
}

function finishCall(
  rt: Runtime,
  message: string,
  phase: 'idle' | 'ended' | 'error',
  notifyPeer: boolean,
) {
  if (rt.closed) return
  rt.closed = true
  if (notifyPeer && rt.conn) {
    rt.conn.send({ type: 'hangup', callId: rt.callId })
  }
  teardown(rt)
  if (runtime === rt) runtime = null
  if (phase === 'idle') {
    publish({ ...EMPTY_SNAPSHOT })
  } else {
    publish({
      phase,
      error: message,
      muted: false,
    })
  }
}

function failCall(rt: Runtime, error: unknown) {
  if (!rt || rt.closed || runtime !== rt) return
  finishCall(rt, errorMessage(error), 'error', true)
}

export function closeVoiceCall() {
  if (runtime) {
    endVoiceCall()
    return
  }
  publish({ ...EMPTY_SNAPSHOT })
}

export function endVoiceCall() {
  const rt = runtime
  if (!rt) {
    if (snapshot.phase !== 'idle') publish({ ...EMPTY_SNAPSHOT })
    return
  }
  finishCall(rt, '', 'idle', true)
}

export function toggleVoiceMute() {
  const rt = runtime
  if (!rt?.localStream) return
  const next = !rt.muted
  rt.localStream.getAudioTracks().forEach((track) => {
    track.enabled = !next
  })
  publishFor(rt, { muted: next })
}

/** Decline an incoming call from its notification before it is accepted. */
export async function declineVoiceCall(raw: CallInvite) {
  const invite = normalizeCallInvite(raw)
  if (!invite || isCallInviteExpired(invite)) return
  if (runtime && runtime.callId === invite.callId) {
    endVoiceCall()
    return
  }

  let token: string
  try {
    token = await authToken()
  } catch {
    return
  }

  let conn: VcConnection
  try {
    conn = await connectVcSocket({ token, candidates: [invite.server] })
  } catch {
    return
  }

  // The server only accepts a decline from a joined guest socket, so join and
  // decline back-to-back. The caller stops ringing at once.
  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(done, 1200)
    function done() {
      window.clearTimeout(timer)
      resolve()
    }
    conn.onMessage = (msg) => {
      if (msg.type === 'call-ended' || msg.type === 'error') done()
    }
    conn.onClose = done
    conn.send({ type: 'join', callId: invite.callId })
    conn.send({ type: 'decline', callId: invite.callId })
  })
  conn.close()
}

function handleSocketClose(rt: Runtime) {
  if (rt.closed || runtime !== rt) return
  finishCall(rt, 'The call server disconnected.', 'error', false)
}

function handleSignal(rt: Runtime, msg: VcSignal) {
  if (rt.closed || runtime !== rt) return

  if (msg.type === 'error') {
    const message =
      typeof msg.message === 'string' && msg.message
        ? msg.message
        : 'The call server returned an error.'
    if (rt.ack) {
      settleAckError(rt, new Error(message))
      return
    }
    failCall(rt, new Error(message))
    return
  }

  if (msg.type === 'call-opened' || msg.type === 'call-joined') {
    if (rt.ack?.type === msg.type) settleAck(rt)
    return
  }

  if (msg.type === 'peer-joined') {
    if (rt.ringTimer !== null) {
      window.clearTimeout(rt.ringTimer)
      rt.ringTimer = null
    }
    rt.peerJoined = true
    const connectedAt = rt.connectedAt || Date.now()
    rt.connectedAt = connectedAt
    publishFor(rt, { phase: 'active', connectedAt })
    return
  }

  if (msg.type === 'peer-left') {
    const reason = typeof msg.reason === 'string' ? msg.reason : ''
    const message =
      reason === 'declined'
        ? 'Call declined.'
        : reason === 'expired'
          ? 'The call expired.'
          : reason === 'disconnected'
            ? 'The other person disconnected.'
            : 'Call ended.'
    finishCall(rt, message, 'ended', false)
    return
  }

  if (msg.type === 'call-ended') {
    finishCall(rt, 'Call ended.', 'ended', false)
  }
}

async function startAudio(rt: Runtime, stream: MediaStream) {
  const audio = await createVoiceAudio(stream, (frame) => {
    if (rt.closed || runtime !== rt || !rt.peerJoined) return
    rt.conn?.sendAudio(frame)
  })
  if (rt.closed || runtime !== rt) {
    audio.stop()
    return
  }
  rt.audio = audio
}

export async function startVoiceCall(input: { peer: VoiceCallPeer }) {
  if (runtime) return

  const callId = crypto.randomUUID()
  const peer: VoiceCallPeer = {
    uid: input.peer.uid,
    name: input.peer.name || input.peer.handle || 'Friend',
    handle: input.peer.handle,
    photoUrl: input.peer.photoUrl,
  }
  const rt = createRuntime({ role: 'caller', callId, peer, phase: 'starting' })
  runtime = rt

  publish({
    phase: 'starting',
    role: 'caller',
    callId,
    peer,
    server: '',
    serverLabel: '',
    muted: false,
    startedAt: rt.startedAt,
    connectedAt: 0,
    error: '',
  })

  try {
    const token = await authToken()
    const local = await openMicrophone()
    if (rt.closed || runtime !== rt) {
      local.getTracks().forEach((track) => track.stop())
      return
    }
    rt.localStream = local

    const ranked = await rankedVcServers()
    const online = ranked.filter((item) => item.online)
    if (!online.length) {
      throw new Error('No call server is available right now.')
    }
    if (rt.closed || runtime !== rt) return

    const conn = await connectVcSocket({
      token,
      candidates: online.map((item) => item.server),
    })
    if (rt.closed || runtime !== rt) {
      conn.close()
      return
    }
    rt.conn = conn
    conn.onMessage = (msg) => handleSignal(rt, msg)
    conn.onAudio = (frame) => rt.audio?.play(frame)
    conn.onClose = () => handleSocketClose(rt)
    publishFor(rt, {
      server: conn.server,
      serverLabel: conn.serverLabel || vcServerLabel(conn.server),
    })

    await startAudio(rt, local)
    if (rt.closed || runtime !== rt) return

    conn.send({
      type: 'open',
      callId,
      peerUid: peer.uid,
      expiresAt: Date.now() + CALL_MAX_AGE_MS,
    })
    await waitForAck(rt, 'call-opened')
    if (rt.closed || runtime !== rt) return

    const session = currentSession()
    if (!session?.uid) throw new Error('Sign in to use calls.')
    await sendCallInvite({
      uid: session.uid,
      peerUid: peer.uid,
      callId,
      server: conn.server,
      expiresAt: Date.now() + CALL_INVITE_TTL_MS,
    })
    if (rt.closed || runtime !== rt) return

    publishFor(rt, { phase: 'ringing' })
    rt.ringTimer = window.setTimeout(() => {
      rt.ringTimer = null
      if (rt.closed || runtime !== rt) return
      finishCall(rt, 'No answer.', 'ended', true)
    }, RING_TIMEOUT_MS)
  } catch (error) {
    if (rt.closed || runtime !== rt) return
    failCall(rt, error)
  }
}

export async function acceptVoiceCall(raw: CallInvite) {
  const invite = normalizeCallInvite(raw)
  if (!invite || isCallInviteExpired(invite)) return
  if (runtime) return

  const peer: VoiceCallPeer = {
    uid: invite.hostUid,
    name: invite.hostName || invite.hostHandle || 'Friend',
    handle: invite.hostHandle,
    photoUrl: invite.hostPhotoUrl,
  }
  const rt = createRuntime({ role: 'callee', callId: invite.callId, peer, phase: 'joining' })
  runtime = rt

  publish({
    phase: 'joining',
    role: 'callee',
    callId: invite.callId,
    peer,
    server: invite.server,
    serverLabel: vcServerLabel(invite.server),
    muted: false,
    startedAt: rt.startedAt,
    connectedAt: 0,
    error: '',
  })

  try {
    const token = await authToken()
    const local = await openMicrophone()
    if (rt.closed || runtime !== rt) {
      local.getTracks().forEach((track) => track.stop())
      return
    }
    rt.localStream = local

    const conn = await connectVcSocket({ token, candidates: [invite.server] })
    if (rt.closed || runtime !== rt) {
      conn.close()
      return
    }
    rt.conn = conn
    conn.onMessage = (msg) => handleSignal(rt, msg)
    conn.onAudio = (frame) => rt.audio?.play(frame)
    conn.onClose = () => handleSocketClose(rt)
    publishFor(rt, {
      server: conn.server,
      serverLabel: conn.serverLabel || vcServerLabel(conn.server),
    })

    await startAudio(rt, local)
    if (rt.closed || runtime !== rt) return

    conn.send({ type: 'join', callId: invite.callId })
    await waitForAck(rt, 'call-joined')
    if (rt.closed || runtime !== rt) return
    if (rt.phase === 'joining') publishFor(rt, { phase: 'connecting' })
  } catch (error) {
    if (rt.closed || runtime !== rt) return
    failCall(rt, error)
  }
}
