import { useEffect, useRef, useState } from 'react'
import { VoiceRing, useMicrophone } from 'voice-ring'
import CharacterMark from '@/features/components/ai-page/character-mark'
import { speak, transcribe } from '@/features/lib/ai'
import type { Character } from '@/features/lib/characters'
import './voice-mode.css'

type Phase = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error'

const SILENCE_MS = 1100
const MAX_TURN_MS = 30000
const VOICE_LEVEL = 0.035
const BARGE_LEVEL = 0.07
const BARGE_MS = 250
const BARGE_GUARD_MS = 500

export default function VoiceMode({
  character,
  token,
  onClose,
  onTurn,
}: {
  character: Character
  token: string | null
  onClose: () => void
  onTurn: (text: string, onToken: (token: string) => void, signal?: AbortSignal) => Promise<string>
}) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [heard, setHeard] = useState('')
  const [reply, setReply] = useState('')
  const [note, setNote] = useState('')

  const mic = useMicrophone()
  const aliveRef = useRef(true)
  const activeRef = useRef(false)
  const phaseRef = useRef<Phase>('idle')
  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const timerRef = useRef<number | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const speechRef = useRef<AbortController | null>(null)
  const turnRef = useRef<AbortController | null>(null)
  const bargeTimerRef = useRef<number | null>(null)
  const bargeCtxRef = useRef<AudioContext | null>(null)
  const onCloseRef = useRef(onClose)
  const tokenRef = useRef(token)
  const characterRef = useRef(character)
  const onTurnRef = useRef(onTurn)

  tokenRef.current = token
  characterRef.current = character
  onTurnRef.current = onTurn
  onCloseRef.current = onClose

  const ringSize = Math.max(260, Math.min(640, window.innerWidth - 64, window.innerHeight - 200))

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
      activeRef.current = false
      stopVad()
      speechRef.current?.abort()
      speechRef.current = null
      turnRef.current?.abort()
      turnRef.current = null
      stopBarge()
      stopRecorder()
      mic.stop()
    }
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!mic.error) return
    fail(mic.error.message)
  }, [mic.error])

  function setPhaseSafe(next: Phase) {
    phaseRef.current = next
    setPhase(next)
  }

  function stopVad() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
    const ctx = audioCtxRef.current
    audioCtxRef.current = null
    if (ctx) void ctx.close().catch(() => {})
  }

  function stopRecorder() {
    const recorder = recorderRef.current
    recorderRef.current = null
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null
      recorder.stop()
    }
  }

  function stopBarge() {
    if (bargeTimerRef.current !== null) {
      window.clearInterval(bargeTimerRef.current)
      bargeTimerRef.current = null
    }
    const ctx = bargeCtxRef.current
    bargeCtxRef.current = null
    if (ctx) void ctx.close().catch(() => {})
  }

  function startBarge() {
    stopBarge()
    const stream = streamRef.current
    if (!stream) return
    const AudioCtor =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtor) return
    const ctx = new AudioCtor()
    bargeCtxRef.current = ctx
    void ctx.resume().catch(() => {})
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 1024
    ctx.createMediaStreamSource(stream).connect(analyser)
    const data = new Uint8Array(analyser.fftSize)
    const startedAt = performance.now()
    let loudSince = 0
    bargeTimerRef.current = window.setInterval(() => {
      if (phaseRef.current !== 'speaking') return
      const now = performance.now()
      if (now - startedAt < BARGE_GUARD_MS) return
      analyser.getByteTimeDomainData(data)
      let sum = 0
      for (let i = 0; i < data.length; i += 1) {
        const value = (data[i] - 128) / 128
        sum += value * value
      }
      const rms = Math.sqrt(sum / data.length)
      if (rms > BARGE_LEVEL) {
        if (!loudSince) loudSince = now
        if (now - loudSince >= BARGE_MS) {
          loudSince = 0
          stopBarge()
          speechRef.current?.abort()
        }
      } else {
        loudSince = 0
      }
    }, 50)
  }

  function stopSession(next: Phase) {
    activeRef.current = false
    stopVad()
    stopRecorder()
    speechRef.current?.abort()
    speechRef.current = null
    turnRef.current?.abort()
    turnRef.current = null
    stopBarge()
    streamRef.current = null
    mic.stop()
    setPhaseSafe(next)
  }

  function fail(message: string) {
    stopSession('error')
    setNote(message)
  }

  function startVad(stream: MediaStream) {
    stopVad()
    const AudioCtor =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtor) return
    const ctx = new AudioCtor()
    audioCtxRef.current = ctx
    void ctx.resume().catch(() => {})
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 1024
    ctx.createMediaStreamSource(stream).connect(analyser)
    const data = new Uint8Array(analyser.fftSize)
    const startedAt = performance.now()
    let lastVoiceAt = 0
    let spoke = false
    timerRef.current = window.setInterval(() => {
      if (phaseRef.current !== 'listening') return
      const now = performance.now()
      if (now - startedAt > MAX_TURN_MS) {
        finishListen()
        return
      }
      analyser.getByteTimeDomainData(data)
      let sum = 0
      for (let i = 0; i < data.length; i += 1) {
        const value = (data[i] - 128) / 128
        sum += value * value
      }
      const rms = Math.sqrt(sum / data.length)
      if (rms > VOICE_LEVEL) {
        spoke = true
        lastVoiceAt = now
      } else if (spoke && now - lastVoiceAt > SILENCE_MS) {
        finishListen()
      }
    }, 50)
  }

  function beginListen() {
    stopBarge()
    const stream = streamRef.current
    if (!stream || !activeRef.current) return
    if (typeof MediaRecorder === 'undefined') {
      fail('This browser cannot record audio.')
      return
    }
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : ''
    let recorder: MediaRecorder
    try {
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
    } catch {
      fail('This browser cannot record audio.')
      return
    }
    chunksRef.current = []
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunksRef.current.push(event.data)
    }
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: mime || 'audio/webm' })
      void handleTurn(blob)
    }
    recorderRef.current = recorder
    recorder.start()
    setHeard('')
    setPhaseSafe('listening')
    startVad(stream)
  }

  function finishListen() {
    if (phaseRef.current !== 'listening') return
    stopVad()
    const recorder = recorderRef.current
    if (!recorder || recorder.state === 'inactive') {
      setPhaseSafe('thinking')
      beginListen()
      return
    }
    recorderRef.current = null
    setPhaseSafe('thinking')
    recorder.stop()
  }

  async function handleTurn(blob: Blob) {
    const activeToken = tokenRef.current
    if (!activeToken || !activeRef.current) return
    try {
      const text = (await transcribe(blob, activeToken)).trim()
      if (!aliveRef.current || !activeRef.current) return
      if (!text) {
        beginListen()
        return
      }
      setHeard(text)
      setReply('')
      setPhaseSafe('thinking')
      const turn = new AbortController()
      turnRef.current = turn
      let growing = ''
      const answer = await onTurnRef.current(
        text,
        (chunk) => {
          growing += chunk
          if (aliveRef.current) setReply(growing)
        },
        turn.signal,
      )
      if (turnRef.current === turn) turnRef.current = null
      if (!aliveRef.current || !activeRef.current) return
      setReply(answer)
      if (answer) {
        setPhaseSafe('speaking')
        startBarge()
        const controller = new AbortController()
        speechRef.current = controller
        await speak(answer, characterRef.current.voice, activeToken, controller.signal).catch(() => {})
        stopBarge()
        speechRef.current = null
      }
      if (!aliveRef.current || !activeRef.current) return
      beginListen()
    } catch (error) {
      if (!aliveRef.current || !activeRef.current) return
      fail(error instanceof Error ? error.message : 'Something went wrong.')
    }
  }

  async function startSession() {
    if (!tokenRef.current) {
      setNote('Sign in to talk with a character.')
      setPhaseSafe('error')
      return
    }
    if (!mic.supported) {
      setNote('This browser cannot capture audio.')
      setPhaseSafe('error')
      return
    }
    setNote('')
    setHeard('')
    setReply('')
    activeRef.current = true
    try {
      const stream = mic.stream || (await mic.start())
      if (!stream) {
        activeRef.current = false
        return
      }
      if (!aliveRef.current || !activeRef.current) return
      streamRef.current = stream
      beginListen()
    } catch (error) {
      fail(error instanceof Error ? error.message : 'Could not use the microphone.')
    }
  }

  function handleRingTap() {
    if (phaseRef.current === 'idle' || phaseRef.current === 'error') {
      void startSession()
    } else {
      stopSession('idle')
    }
  }

  function idleLevel() {
    if (phaseRef.current === 'speaking') return 0.42 + Math.sin(performance.now() / 170) * 0.2
    return 0.06
  }

  const listening = phase === 'listening'
  const thinking = phase === 'thinking'
  const speaking = phase === 'speaking'
  const active = phase === 'listening' || phase === 'thinking' || phase === 'speaking'
  const ringState = listening ? 'listening' : thinking ? 'processing' : speaking ? 'speaking' : 'idle'
  const status =
    phase === 'error'
      ? 'Tap the ring to try again'
      : listening
        ? 'Listening…'
        : thinking
          ? 'Thinking…'
          : speaking
            ? 'Speaking… talk to interrupt'
            : 'Tap the ring to start'

  return (
    <div
      className="voice-mode"
      style={{
        ['--voice-hue' as string]: character.hue,
        ['--char-hue' as string]: character.hue,
        ['--ai-hue' as string]: character.hue,
        ...(character.neutral ? { ['--voice-sat' as string]: '0%', ['--char-sat' as string]: '0%' } : null),
      }}
    >
      <header className="voice-mode__head">
        <span className="voice-mode__who">
          <CharacterMark character={character} className="voice-mode__avatar" />
          <span className="voice-mode__copy">
            <span className="voice-mode__name">{character.name}</span>
            <span className="voice-mode__vibe">{status}</span>
          </span>
        </span>
        <button type="button" className="voice-mode__close" onClick={onClose} aria-label="Leave voice mode">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>

      <div className={`voice-mode__stage is-${phase}`}>
        <button
          type="button"
          className="voice-mode__ring"
          onClick={handleRingTap}
          aria-label={active ? 'Stop voice mode' : 'Start voice mode'}
        >
          <VoiceRing
            type="mono"
            size={ringSize}
            state={ringState}
            stream={listening ? mic.stream : null}
            level={idleLevel}
            neutral={1}
            saturation={0}
            color="#fafafa"
            hoverBend
            theme="dark"
            sensitivity={0.9}
          />
        </button>

        <div className="voice-mode__captions" aria-live="polite">
          {heard && (
            <p className="voice-mode__line voice-mode__line--you">
              <span className="voice-mode__label">You</span>
              <span className="voice-mode__text">{heard}</span>
            </p>
          )}
          {reply && (
            <p className="voice-mode__line voice-mode__line--ai">
              <span className="voice-mode__label">{character.name}</span>
              <span className="voice-mode__text">{reply}</span>
            </p>
          )}
          {!heard && !reply && phase !== 'error' && (
            <p className="voice-mode__hint">
              {listening ? 'Listening…' : thinking ? 'Thinking…' : speaking ? 'Speaking…' : 'Tap the ring and talk.'}
            </p>
          )}
          {phase === 'error' && note && <p className="voice-mode__hint">{note}</p>}
        </div>
      </div>
    </div>
  )
}
