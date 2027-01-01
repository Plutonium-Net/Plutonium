import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'
import { useVoiceCall } from '@/features/hooks/use-voice-call'
import { normalizeCallInvite } from '@/features/lib/social/call-invite'
import {
  acceptVoiceCall,
  closeVoiceCall,
  endVoiceCall,
  toggleVoiceMute,
  type VoiceCallSnapshot,
} from '@/features/lib/vc/call-manager'
import './voice-call.css'

function formatDuration(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
}

function playCallSound(src: string, volume: number) {
  try {
    const sound = new Audio(src)
    sound.volume = volume
    void sound.play().catch(() => {})
  } catch {
    // Audio is optional.
  }
}

function statusLine(call: VoiceCallSnapshot, now: number) {
  switch (call.phase) {
    case 'starting':
      return 'Starting call…'
    case 'ringing':
      return 'Ringing…'
    case 'joining':
      return 'Joining call…'
    case 'connecting':
      return 'Connecting…'
    case 'active':
      return formatDuration((now - call.connectedAt) / 1000)
    case 'ended':
      return call.error || 'Call ended.'
    case 'error':
      return call.error || 'The call stopped.'
    default:
      return ''
  }
}

export default function VoiceCall() {
  const call = useVoiceCall()
  const [now, setNow] = useState(() => Date.now())
  const previousPhase = useRef(call.phase)

  useEffect(() => {
    function onJoin(event: Event) {
      const invite = normalizeCallInvite((event as CustomEvent).detail)
      if (invite) void acceptVoiceCall(invite)
    }
    window.addEventListener('plu:call-join', onJoin)
    return () => window.removeEventListener('plu:call-join', onJoin)
  }, [])

  useEffect(() => {
    if (call.phase !== 'active') return undefined
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [call.phase])

  useEffect(() => {
    const callerRinging = call.role === 'caller' && call.phase === 'ringing'
    const calleeConnecting =
      call.role === 'callee' && (call.phase === 'joining' || call.phase === 'connecting')
    if (!callerRinging && !calleeConnecting) return undefined
    const ringtone = new Audio(callerRinging ? '/audio/voice-call/ringback.wav' : '/audio/voice-call/ringtone.wav')
    ringtone.loop = true
    ringtone.volume = callerRinging ? 0.8 : 0.7
    ringtone.preload = 'auto'
    void ringtone.play().catch(() => {})
    return () => {
      ringtone.pause()
      ringtone.currentTime = 0
    }
  }, [call.phase, call.role])

  useEffect(() => {
    const previous = previousPhase.current
    if (previous === call.phase) return
    previousPhase.current = call.phase
    const ended = call.phase === 'ended' || call.phase === 'error'
    const hungUp =
      call.phase === 'idle' && previous !== 'ended' && previous !== 'error' && previous !== 'idle'
    if (call.phase === 'active' && previous !== 'active') {
      playCallSound('/audio/voice-call/joined.wav', 0.72)
    } else if (ended || hungUp) {
      playCallSound('/audio/voice-call/ended.wav', 0.72)
    }
  }, [call.phase])

  const visible = call.phase !== 'idle' && Boolean(call.peer)
  const terminal = call.phase === 'ended' || call.phase === 'error'
  const status = statusLine(call, now)

  return (
    <>
      {visible &&
        call.peer &&
        createPortal(
          <div
            className="voice-call"
            role="dialog"
            aria-label={`Voice call with ${call.peer.name}`}
          >
            <div className="voice-call__head">
              <ProfileAvatar
                photoUrl={call.peer.photoUrl}
                name={call.peer.name}
                handle={call.peer.handle}
                size={42}
              />
              <div className="voice-call__copy">
                <span className="voice-call__name">{call.peer.name}</span>
                <span className="voice-call__handle">@{call.peer.handle || 'member'}</span>
              </div>
              <span className="voice-call__chip">
                {terminal
                  ? call.phase === 'error'
                    ? 'call failed'
                    : 'call ended'
                  : call.role === 'caller'
                    ? 'calling'
                    : 'in call'}
              </span>
            </div>

            <div className="voice-call__status-row">
              <span className="voice-call__status">{status}</span>
              {call.serverLabel && !terminal && (
                <span className="voice-call__server">{call.serverLabel}</span>
              )}
            </div>

            <div className="voice-call__actions">
              {terminal ? (
                <button type="button" className="voice-call__primary" onClick={closeVoiceCall}>
                  close
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="voice-call__ghost"
                    disabled={call.phase === 'starting' || call.phase === 'joining'}
                    onClick={toggleVoiceMute}
                  >
                    {call.muted ? 'unmute' : 'mute'}
                  </button>
                  <button type="button" className="voice-call__end" onClick={endVoiceCall}>
                    {call.phase === 'ringing' ? 'cancel' : 'end call'}
                  </button>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
