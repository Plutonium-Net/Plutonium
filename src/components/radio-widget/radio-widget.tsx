import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import WakeSlider from '@/components/wake-slider/WakeSlider'
import RadioVisualizer from '@/components/radio-visualizer/radio-visualizer'
import { useRadioPlayer } from '@/hooks/use-radio-player'
import { useMusicPlayer } from '@/hooks/use-music-player'
import { playChannel, setVolume, toggleMute } from '@/lib/radio/player'
import { artUrl } from '@/lib/music/api'
import { getAnalyser as getMusicAnalyser } from '@/lib/music/analyser'
import {
  setMusicVolume,
  toggleMusicMute,
  togglePlay as toggleMusicPlay,
  trackOf,
} from '@/lib/music/player'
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
  onOpen?: (href: string) => void
}

export default function RadioWidget({ onOpen }: RadioWidgetProps) {
  const radio = useRadioPlayer()
  const music = useMusicPlayer()
  const musicTrack = trackOf(music)

  // One widget for both sources: whichever is actually playing wins, and when
  // neither is, the one still holding a track keeps the slot.
  const radioLive = radio.state === 'playing' || radio.state === 'loading'
  const musicLive = music.state === 'playing' || music.state === 'loading'
  const usingMusic = musicLive || (!radioLive && Boolean(musicTrack) && music.state !== 'idle')
  const state = usingMusic ? music.state : radio.state
  const volume = usingMusic ? music.volume : radio.volume
  const muted = usingMusic ? music.muted : radio.muted

  const [open, setOpen] = useState(false)
  const [faded, setFaded] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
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

  // The menu lives in a body portal, so it is placed against the widget's box:
  // centred on the bar, and kept inside the window.
  const MENU_WIDTH = 212
  useLayoutEffect(() => {
    if (!open) return undefined
    const place = () => {
      const rect = rootRef.current?.getBoundingClientRect()
      if (!rect) return
      const half = MENU_WIDTH / 2
      const centre = rect.left + rect.width / 2
      const left = Math.min(Math.max(centre, half + 8), window.innerWidth - half - 8)
      setPosition({ top: Math.round(rect.bottom + 8), left: Math.round(left - half) })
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

  // Nothing chosen yet, or the stopped stream has finished fading out: the bar
  // invites the pages instead of going blank.
  const idle = !radio.channel && !usingMusic
  if (idle || hidden) {
    return (
      <div className="radio-widget is-idle">
        <button type="button" className="radio-widget__link" onClick={() => onOpen?.('pluto://music')}>
          <svg className="radio-widget__link-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9.2 18.2V5.6l9.6-1.9v12.5" />
            <circle cx="6.6" cy="18.4" r="2.6" />
            <circle cx="16.2" cy="16.2" r="2.6" />
          </svg>
          Play Music
        </button>
        <button type="button" className="radio-widget__link" onClick={() => onOpen?.('pluto://music?view=radio')}>
          <svg className="radio-widget__link-icon" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="2.5" y="7.5" width="19" height="12.5" rx="2.5" />
            <path d="m7 7.5 8.7-4.3" />
            <circle cx="8" cy="13.8" r="2.6" />
            <path d="M13.6 11.6h4.4M13.6 14h4.4M13.6 16.4h4.4" />
          </svg>
          Play Radio
        </button>
      </div>
    )
  }

  const playing = state === 'playing'
  const counting = state !== 'playing' && !faded
  const href = usingMusic ? 'pluto://music' : 'pluto://music?view=radio'
  // Cover art of the track, or the station picture, behind the name.
  const artwork = usingMusic ? artUrl(musicTrack?.artwork) : radio.channel?.image || null

  // Live streams report the current song separately from the station name.
  const trackTitle = (usingMusic ? musicTrack?.title : radio.track?.title)?.trim() || null
  const trackArtist = (usingMusic ? musicTrack?.artist : radio.track?.artist)?.trim() || null
  const showTrack = Boolean(trackTitle || trackArtist)
  const stationName = usingMusic ? 'Music' : (radio.channel?.name ?? '')
  const nameTitle = showTrack ? [stationName, trackTitle, trackArtist].filter(Boolean).join(' · ') : stationName

  const togglePlayback = () => {
    if (usingMusic) {
      toggleMusicPlay()
      return
    }
    if (radio.channel) playChannel(radio.channel, radio.base)
  }

  const changeVolume = (next: number) => {
    if (usingMusic) setMusicVolume(next / 100)
    else setVolume(next / 100)
  }

  const muteToggle = () => {
    if (usingMusic) toggleMusicMute()
    else toggleMute()
  }

  // Anywhere that is not a control opens the page for the active source.
  const handleOpen = (event: MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button, .radio-widget__menu')) return
    onOpen?.(href)
  }

  return (
    <div
      className={`radio-widget${faded ? ' is-faded' : ''}${usingMusic ? ' is-music' : ''}`}
      ref={rootRef}
      aria-hidden={faded || undefined}
      onClick={handleOpen}
    >
      {artwork && (
        <>
          <div className="radio-widget__photo" style={{ backgroundImage: `url("${artwork}")` }} />
          <span className="radio-widget__shade" />
        </>
      )}
      <RadioVisualizer
        active={playing}
        className="radio-widget__lines"
        analyserSource={usingMusic ? getMusicAnalyser : undefined}
      />
      {/* The fuse rim burns down over the same 10 seconds as the fade timer. */}
      <svg className={`radio-widget__rim${counting ? ' is-counting' : ''}`} viewBox="0 0 190 36" preserveAspectRatio="none" aria-hidden="true">
        <rect x="0.75" y="0.75" width="188.5" height="34.5" rx="11.25" pathLength="1" />
      </svg>
      <button
        type="button"
        className={`radio-widget__name${showTrack ? ' has-track' : ''}`}
        title={nameTitle}
        onClick={() => onOpen?.(href)}
      >
        {showTrack ? (
          <>
            <span className="radio-widget__track-title">{trackTitle ?? stationName}</span>
            <span className="radio-widget__track-artist">{trackArtist ?? stationName}</span>
          </>
        ) : (
          stationName
        )}
      </button>

      <div className="radio-widget__actions">
        <button
          type="button"
          className="radio-widget__btn"
          onClick={togglePlayback}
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
            style={{ top: position.top, left: position.left }}
          >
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
                fillColor="var(--plu-highlight)"
                trackColor="var(--plu-muted)"
                ariaLabel="Volume"
                onChange={changeVolume}
              />
              <button
                type="button"
                className="radio-widget__btn"
                onClick={muteToggle}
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
