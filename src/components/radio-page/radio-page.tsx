import { useEffect, useRef, useState } from 'react'
import CometDial from '@/components/comet-dial/CometDial'
import RadioVisualizer from '@/components/radio-visualizer/radio-visualizer'
import GlassSurface from '@/components/glass-surface/GlassSurface'
import LineSidebar from '@/components/line-sidebar/LineSidebar'
import ScrollStack, { ScrollStackItem } from '@/components/scroll-stack/ScrollStack'
import {
  DEFAULT_SERVER_ID,
  RAPI_SERVERS,
  loadCatalogue,
  serverById,
  type RadioChannel,
  type RadioGenre,
} from '@/lib/radio/api'
import { playChannel, setVolume, toggleMute } from '@/lib/radio/player'
import { useRadioPlayer } from '@/hooks/use-radio-player'
import './radio-page.css'

const SERVER_KEY = 'pluto:radio:server'

function storedServer(): string {
  try {
    const saved = localStorage.getItem(SERVER_KEY)
    return saved && RAPI_SERVERS.some((server) => server.id === saved) ? saved : DEFAULT_SERVER_ID
  } catch {
    return DEFAULT_SERVER_ID
  }
}

function genreLabel(genre: string) {
  return genre.charAt(0).toUpperCase() + genre.slice(1)
}

function catalogueShelves(channels: RadioChannel[], genres: RadioGenre[]) {
  const order = genres.map((entry) => entry.genre)
  const shelves = order
    .map((genre) => ({ genre, items: channels.filter((channel) => channel.genre === genre) }))
    .filter((shelf) => shelf.items.length > 0)
  const known = new Set(order)
  const stray = channels.filter((channel) => !known.has(channel.genre))
  if (stray.length) shelves.push({ genre: 'more', items: stray })
  return shelves
}

export default function RadioPage() {
  const [channels, setChannels] = useState<RadioChannel[]>([])
  const [genres, setGenres] = useState<RadioGenre[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [serverId, setServerId] = useState(storedServer)
  const { channel: selected, state: playerState, track, volume, muted } = useRadioPlayer()
  const scrollRef = useRef<HTMLDivElement>(null)
  const base = serverById(serverId).base
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null)

  useEffect(() => {
    setScrollRoot(scrollRef.current)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let alive = true
    setStatus('loading')

    loadCatalogue(serverById(serverId).base, controller.signal)
      .then((catalogue) => {
        if (!alive) return
        setChannels(catalogue.channels)
        setGenres(catalogue.genres)
        setStatus(catalogue.channels.length ? 'ready' : 'error')
      })
      .catch(() => {
        if (alive && !controller.signal.aborted) setStatus('error')
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [attempt, serverId])

  const selectServer = (id: string) => {
    setServerId(id)
    try {
      localStorage.setItem(SERVER_KEY, id)
    } catch {
      /* the choice just does not survive a reload */
    }
  }

  const shelves = catalogueShelves(channels, genres)
  const trackLine = !selected
    ? 'Pick a station to start'
    : playerState === 'error'
      ? 'Stream unavailable'
      : track
        ? [track.artist, track.title].filter(Boolean).join(' · ') || 'Live stream'
        : 'Tuning in…'

  return (
    <div className="radio-page">
      <LineSidebar
        className="radio-page__servers"
        items={RAPI_SERVERS.map((server) => server.label)}
        defaultActive={Math.max(0, RAPI_SERVERS.findIndex((server) => server.id === serverId))}
        accentColor="#ffffff"
        textColor="rgba(255, 255, 255, 0.6)"
        markerColor="rgba(255, 255, 255, 0.2)"
        showIndex={false}
        showMarker
        scaleTick
        proximityRadius={90}
        maxShift={14}
        markerLength={28}
        markerGap={10}
        tickScale={0.5}
        itemGap={14}
        fontSize={0.8}
        smoothing={90}
        onItemClick={(index) => selectServer(RAPI_SERVERS[index].id)}
      />

      <div
        className={`radio-player${playerState === 'playing' ? ' radio-player--playing' : ''}`}
        role="group"
        aria-label="Player"
      >
        <div className="radio-player__panel">
        <GlassSurface
          className="radio-player__glass"
          width="100%"
          height="100%"
          borderRadius={26}
          backgroundOpacity={0.18}
          saturation={1.3}
          displace={0.4}
        />

        <div className="radio-player__inner">
        <div className="radio-player__art">
          {selected?.image ? <img src={selected.image} alt="" draggable={false} /> : <div className="radio-player__blank" />}
          <span className="radio-player__live">
            <GlassSurface
              className="radio-player__live-glass"
              width="100%"
              height="100%"
              borderRadius={999}
              backgroundOpacity={0.14}
              saturation={1.3}
              displace={0.3}
            />
            <span className="radio-player__live-text">
              {playerState === 'playing' ? 'Live' : selected ? selected.genre : 'Idle'}
            </span>
          </span>
          <div className="radio-player__overlay">
            <p className="radio-player__station">{selected ? selected.name : 'Pick a station'}</p>
            <p className="radio-player__track">{trackLine}</p>
          </div>
        </div>

        <div className="radio-player__wave" aria-hidden="true">
          <RadioVisualizer
            active={playerState === 'playing'}
            className="radio-player__lines"
            gap={5}
            color="rgba(255, 255, 255, 0.6)"
          />
        </div>

        <div className="radio-player__controls">
          <button
            type="button"
            className="radio-player__play"
            onClick={() => selected && playChannel(selected, base)}
            disabled={!selected}
            aria-label={playerState === 'playing' ? 'Pause' : 'Play'}
          >
            <svg key={playerState === 'playing' ? 'pause' : 'play'} viewBox="0 0 24 24" aria-hidden="true">
              {playerState === 'playing' ? (
                <path
                  d="M9.4 5.8v12.4M14.6 5.8v12.4"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  fill="none"
                />
              ) : (
                <path
                  d="M7.8 5.2 18 12 7.8 18.8Z"
                  fill="currentColor"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
              )}
            </svg>
          </button>
        </div>

        </div>
        </div>

        <div className="radio-player__volume">
          <div className="radio-player__dial">
            <CometDial
              className="radio-player__dial-control"
              value={Math.round(volume * 100)}
              min={0}
              max={100}
              step={1}
              unit="%"
              label="Volume"
              accent="#ffffff"
              ink="rgba(255, 255, 255, 0.9)"
              size={200}
              sweep={300}
              thickness={6}
              speed={30}
              onChange={(next) => setVolume(next / 100)}
            />
            <button
              type="button"
              className="radio-player__mute"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute' : 'Mute'}
              aria-pressed={muted}
            >
              <GlassSurface
                className="radio-player__mute-glass"
                width="100%"
                height="100%"
                borderRadius={999}
                backgroundOpacity={0.16}
                saturation={1.3}
                displace={0.3}
              />
              <span
                key={muted ? 'muted' : 'live'}
                className="radio-player__mute-icon"
                aria-hidden="true"
              >
                <svg viewBox="0 0 24 24">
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
                      {volume > 0.7 && <path d="M19 6.5a9.1 9.1 0 010 11" />}
                    </g>
                  )}
                </svg>
              </span>
            </button>
          </div>
          <span className="radio-player__volume-value">{Math.round(volume * 100)}%</span>
        </div>
      </div>

      <div className="radio-page__scroll" ref={scrollRef}>
        <div className="radio-page__inner">
          <header className="radio-page__head">
            <h1 className="radio-page__title">Radio</h1>
            <p className="radio-page__sub">
              Stations with nothing but music: rock, country, lofi and chill.
            </p>
          </header>

          {status === 'loading' && <p className="radio-page__note">Tuning the dial…</p>}

          {status === 'error' && (
            <div className="radio-page__error">
              <h2>No stations came back</h2>
              <p>RAPI did not answer with a catalogue. Try again in a moment.</p>
              <button type="button" className="radio-page__retry" onClick={() => setAttempt((value) => value + 1)}>
                Retry
              </button>
            </div>
          )}

          {status === 'ready' && (
            <div className="radio-page__shelves">
              {shelves.map((shelf) => (
                <section className="radio-shelf" key={shelf.genre}>
                  <div className="radio-shelf__head">
                    <h2 className="radio-shelf__title">{genreLabel(shelf.genre)}</h2>
                  </div>
                  <div className="radio-shelf__stack">
                    <ScrollStack
                      scrollRoot={scrollRoot}
                      itemDistance={26}
                      itemStackDistance={16}
                      stackPosition="12%"
                      itemScale={0.02}
                      baseScale={0.94}
                      dimAmount={0.12}
                      holdDistance={120}
                      smoothScroll={false}
                      snap={false}
                    >
                      {shelf.items.map((channel) => {
                        const image = channel.image
                        return (
                          <ScrollStackItem
                            key={channel.id}
                            itemClassName={`radio-card${selected?.id === channel.id ? ' radio-card--active' : ''}`}
                            style={image ? { backgroundImage: `url("${image}")` } : undefined}
                          >
                            <button
                              type="button"
                              className="radio-card__hit"
                              onClick={() => playChannel(channel, base)}
                              aria-label={`Play ${channel.name}`}
                            >
                              <span className="radio-card__name">{channel.name}</span>
                            </button>
                          </ScrollStackItem>
                        )
                      })}
                    </ScrollStack>
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
