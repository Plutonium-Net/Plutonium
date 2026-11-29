import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import GlassSurface from '@/components/glass-surface/GlassSurface'
import WakeSlider from '@/components/wake-slider/WakeSlider'
import RadioVisualizer from '@/components/radio-visualizer/radio-visualizer'
import { useRadioPlayer } from '@/hooks/use-radio-player'
import { playChannel, setVolume, toggleMute } from '@/lib/radio/player'
import './radio-widget.css'

function SpeakerIcon({ muted, volume }: { muted: boolean; volume: number }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 9h3l4-3.5v13L7 15H4z" fill="currentColor" />
      {muted ? (
        <path
          d="M15 9.5l4.5 5M19.5 9.5L15 14.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          fill="none"
        />
      ) : (
        <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none">
          {volume > 0.02 && <path d="M14.4 9.9a3.2 3.2 0 010 4.2" />}
          {volume > 0.35 && <path d="M16.7 8.2a6.1 6.1 0 010 7.6" />}
        </g>
      )}
    </svg>
  )
}

type RadioWidgetProps = {
  onOpen?: () => void
}

export default function RadioWidget({ onOpen }: RadioWidgetProps) {
  const { channel, base, state, volume, muted, track } = useRadioPlayer()
  const [open, setOpen] = useState(false)
  const [faded, setFaded] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [position, setPosition] = useState<{ top: number; right: number } | null>(null)
  // Kept mounted for one beat after closing so its exit animation can play.
  const [menuClosing, setMenuClosing] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuWasOpen = useRef(false)

  useEffect(() => {
    if (open) {
      menuWasOpen.current = true
      setMenuClosing(false)
      return undefined
    }
    if (!menuWasOpen.current) return undefined
    menuWasOpen.current = false
    setMenuClosing(true)
    const timer = window.setTimeout(() => setMenuClosing(false), 160)
    return () => window.clearTimeout(timer)
  }, [open])

  // The menu lives in a body portal, so it is placed against the widget's box.
  useLayoutEffect(() => {
    if (!open) return undefined
    const place = () => {
      const rect = rootRef.current?.getBoundingClientRect()
      if (!rect) return
      setPosition({ top: Math.round(rect.bottom + 8), right: Math.round(window.innerWidth - rect.right) })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open])

  // Nothing to control while the stream is stopped, so it steps out of the way.
  useEffect(() => {
    if (state === 'playing') {
      setFaded(false)
      setHidden(false)
      return undefined
    }
    const timer = window.setTimeout(() => {
      setFaded(true)
      setOpen(false)
    }, 10_000)
    return () => window.clearTimeout(timer)
  }, [state])

  // Leave the tab strip alone only once the fade has actually finished.
  useEffect(() => {
    if (!faded) return undefined
    const timer = window.setTimeout(() => setHidden(true), 460)
    return () => window.clearTimeout(timer)
  }, [faded])

  useEffect(() => {
    if (!open) return undefined

    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  if (!channel || hidden) return null

  const playing = state === 'playing'
  const counting = state !== 'playing' && !faded

  // Live streams report the current song separately from the station name.
  const trackTitle = track?.title?.trim() || null
  const trackArtist = track?.artist?.trim() || null
  const showTrack = Boolean(trackTitle || trackArtist)
  const nameTitle = showTrack ? [channel.name, trackTitle, trackArtist].filter(Boolean).join(' · ') : channel.name

  // Anywhere that is not a control opens the radio page.
  const handleOpen = (event: MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button, .radio-widget__menu')) return
    onOpen?.()
  }

  return (
    <div
      className={`radio-widget${faded ? ' is-faded' : ''}`}
      ref={rootRef}
      aria-hidden={faded || undefined}
      onClick={handleOpen}
    >
      <div
        className="radio-widget__photo"
        style={channel.image ? { backgroundImage: `url("${channel.image}")` } : undefined}
      />
      <span className="radio-widget__shade" />
      <RadioVisualizer active={playing} className="radio-widget__lines" />
      {/* The fuse rim burns down over the same 10 seconds as the fade timer. */}
      <svg className={`radio-widget__rim${counting ? ' is-counting' : ''}`} viewBox="0 0 190 36" preserveAspectRatio="none" aria-hidden="true">
        <rect x="0.75" y="0.75" width="188.5" height="34.5" rx="11.25" pathLength="1" />
      </svg>
      <button
        type="button"
        className={`radio-widget__name${showTrack ? ' has-track' : ''}`}
        title={nameTitle}
        onClick={() => onOpen?.()}
      >
        {showTrack ? (
          <>
            <span className="radio-widget__track-title">{trackTitle ?? channel.name}</span>
            <span className="radio-widget__track-artist">{trackArtist ?? channel.name}</span>
          </>
        ) : (
          channel.name
        )}
      </button>

      <div className="radio-widget__actions">
        <button
          type="button"
          className="radio-widget__btn"
          onClick={() => playChannel(channel, base)}
          aria-label={playing ? 'Pause' : 'Play'}
        >
          <svg key={playing ? 'pause' : 'play'} viewBox="0 0 24 24" aria-hidden="true">
            {playing ? (
              <path d="M9.6 6v12M14.4 6v12" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            ) : (
              <path
                d="M8.4 5.6 18.4 12 8.4 18.4Z"
                fill="currentColor"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
            )}
          </svg>
        </button>
        <button
          type="button"
          className={`radio-widget__btn${open ? ' is-open' : ''}`}
          onClick={() => setOpen((value) => !value)}
          aria-label="Volume"
          aria-expanded={open}
        >
          <span key={muted ? 'muted' : 'live'} className="radio-widget__icon">
            <SpeakerIcon muted={muted} volume={volume} />
          </span>
        </button>
      </div>

      {(open || menuClosing) &&
        position &&
        createPortal(
          <div
            className={`radio-widget__menu${open ? '' : ' is-closing'}`}
            ref={menuRef}
            style={{ top: position.top, right: position.right }}
          >
            <GlassSurface
              className="radio-widget__menu-glass"
              width="100%"
              height="100%"
              borderRadius={12}
              backgroundOpacity={0.3}
              saturation={1.3}
              displace={0.3}
            />
            <div className="radio-widget__menu-inner">
              <WakeSlider
                className="radio-widget__wake"
                value={Math.round(volume * 100)}
                min={0}
                max={100}
                step={1}
                bars={20}
                height={24}
                restHeight={8}
                gap={3}
                reach={4}
                fillColor="#ffffff"
                trackColor="rgba(255, 255, 255, 0.24)"
                ariaLabel="Volume"
                onChange={(next) => setVolume(next / 100)}
              />
              <button
                type="button"
                className="radio-widget__btn"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute' : 'Mute'}
                aria-pressed={muted}
              >
                <span key={muted ? 'muted' : 'live'} className="radio-widget__icon">
                  <SpeakerIcon muted={muted} volume={volume} />
                </span>
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
