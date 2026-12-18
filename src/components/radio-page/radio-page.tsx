import { useEffect, useMemo, useState } from 'react'
import ListenPartyButton from '@/components/listen-party/listen-party'
import WakeSlider from '@/components/wake-slider/WakeSlider'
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

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="10.8" cy="10.8" r="5.6" />
    <path d="m15.2 15.2 4 4" />
  </svg>
)

const CloseIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="m6.6 6.6 10.8 10.8M17.4 6.6 6.6 17.4" />
  </svg>
)

const PlayIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7.8 5.1a1 1 0 0 1 1.5-.87l10.2 6.03a1 1 0 0 1 0 1.74L9.3 18.97a1 1 0 0 1-1.5-.87z" fill="currentColor" />
  </svg>
)

const PauseIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="8" y="5" width="3.1" height="14" rx="1.4" fill="currentColor" />
    <rect x="12.9" y="5" width="3.1" height="14" rx="1.4" fill="currentColor" />
  </svg>
)

const SpeakerIcon = ({ muted, volume }: { muted: boolean; volume: number }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path
      d="M11.4 4.9 6.6 8.6H3.9a.9.9 0 0 0-.9.9v5a.9.9 0 0 0 .9.9h2.7l4.8 3.7a.7.7 0 0 0 1.1-.55V5.45a.7.7 0 0 0-1.1-.55z"
      fill="currentColor"
    />
    {muted ? (
      <path d="m15.3 9.4 4.4 5.2M19.7 9.4l-4.4 5.2" strokeLinecap="round" />
    ) : (
      <>
        {volume > 0.02 && <path d="M14.9 9.7a3.5 3.5 0 0 1 0 4.6" strokeLinecap="round" />}
        {volume > 0.35 && <path d="M17.4 7.7a7 7 0 0 1 0 8.6" strokeLinecap="round" />}
      </>
    )}
  </svg>
)

const ArrowIcon = ({ back }: { back?: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {back ? <path d="M14.4 6 8.4 12l6 6" /> : <path d="M9.6 6l6 6-6 6" />}
  </svg>
)

const RadioIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="3.4" y="8.6" width="17.2" height="11" rx="2.4" />
    <path d="m7.6 8.6 8.4-4.2" strokeLinecap="round" />
    <circle cx="8.6" cy="14.1" r="2.4" />
    <path d="M14.6 12.6h3.4M14.6 16h3.4" strokeLinecap="round" />
  </svg>
)

export default function RadioPage({ initialQuery = '' }: { initialQuery?: string }) {
  const [channels, setChannels] = useState<RadioChannel[]>([])
  const [genres, setGenres] = useState<RadioGenre[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [serverId, setServerId] = useState(storedServer)
  const [query, setQuery] = useState(initialQuery)
  const [genre, setGenre] = useState<string | null>(null)
  const { channel: selected, state: playerState, track, volume, muted } = useRadioPlayer()
  const base = serverById(serverId).base

  useEffect(() => {
    setQuery(initialQuery)
  }, [initialQuery])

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

  const shelves = useMemo(() => {
    const term = query.trim().toLowerCase()
    const filtered = term
      ? channels.filter(
          (channel) =>
            channel.name.toLowerCase().includes(term) || channel.genre.toLowerCase().includes(term),
        )
      : channels
    const all = catalogueShelves(filtered, genres)
    return genre ? all.filter((shelf) => shelf.genre === genre) : all
  }, [channels, genres, query, genre])

  const playing = playerState === 'playing'
  const trackLine = !selected
    ? 'Pick a station to start'
    : playerState === 'error'
      ? 'Stream unavailable'
      : track
        ? [track.artist, track.title].filter(Boolean).join(' · ') || 'Live stream'
        : 'Tuning in…'

  return (
    <div className="radio-page">
      <div className="radio-page__top">
        <label className="radio-page__search">
          <span className="radio-page__search-icon" aria-hidden="true">
            <SearchIcon />
          </span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="search stations, genres…"
            aria-label="Search stations"
            spellCheck={false}
          />
          {query.length > 0 && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search">
              <CloseIcon />
            </button>
          )}
        </label>
      </div>

      <div className="radio-page__body">
        <aside className="radio-page__rail">
          <p className="radio-page__label">servers</p>
          <nav className="radio-page__nav">
            {RAPI_SERVERS.map((server) => (
              <button
                key={server.id}
                type="button"
                className={server.id === serverId ? 'is-active' : ''}
                onClick={() => selectServer(server.id)}
              >
                <RadioIcon />
                {server.label}
              </button>
            ))}
          </nav>

          <p className="radio-page__label">genres</p>
          <div className="radio-page__genres">
            <button
              type="button"
              className={genre === null ? 'is-active' : ''}
              onClick={() => setGenre(null)}
            >
              all
            </button>
            {genres.map((entry) => (
              <button
                key={entry.genre}
                type="button"
                className={genre === entry.genre ? 'is-active' : ''}
                onClick={() => setGenre(entry.genre)}
              >
                {entry.genre}
              </button>
            ))}
          </div>
        </aside>

        <main className="radio-page__main">
          {status === 'loading' && (
            <p className="radio-page__note radio-page__note--loading">
              <img className="radio-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
              Tuning the dial…
            </p>
          )}

          {status === 'error' && (
            <div className="radio-page__error">
              <p>RAPI did not answer with a catalogue.</p>
              <button type="button" onClick={() => setAttempt((value) => value + 1)}>
                retry
              </button>
            </div>
          )}

          {status === 'ready' && shelves.length === 0 && (
            <p className="radio-page__note">No stations match that.</p>
          )}

          {status === 'ready' &&
            shelves.map((shelf) => (
              <section className="radio-page__section" key={shelf.genre}>
                <div className="radio-page__section-head">
                  <h2>{shelf.genre}</h2>
                  <span className="radio-page__count">{shelf.items.length}</span>
                </div>
                <div className="radio-page__cards">
                  {shelf.items.map((channel) => (
                    <button
                      key={channel.id}
                      type="button"
                      className={`radio-page__card${selected?.id === channel.id ? ' is-current' : ''}`}
                      onClick={() => playChannel(channel, base)}
                      title={`Play ${channel.name}`}
                    >
                      <span className="radio-page__art">
                        {channel.image ? (
                          <img src={channel.image} alt="" loading="lazy" draggable={false} />
                        ) : (
                          <RadioIcon />
                        )}
                      </span>
                      <span className="radio-page__card-name">{channel.name}</span>
                      <span className="radio-page__card-genre">{channel.genre}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
        </main>
      </div>

      <footer className="radio-page__bar">
        <div className="radio-page__now">
          <span className="radio-page__now-art">
            {selected?.image ? (
              <img src={selected.image} alt="" draggable={false} />
            ) : (
              <RadioIcon />
            )}
          </span>
          <span className="radio-page__now-text">
            <span className="radio-page__now-title">{selected ? selected.name : 'Nothing playing'}</span>
            <span className="radio-page__now-track">{trackLine}</span>
          </span>
        </div>

        <div className="radio-page__bar-center">
          <button
            type="button"
            className="radio-page__play"
            onClick={() => selected && playChannel(selected, base)}
            disabled={!selected}
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <span className={`radio-page__live${playing ? ' is-live' : ''}`}>
            {playing ? 'live' : selected ? 'paused' : 'idle'}
          </span>
        </div>

        <div className="radio-page__bar-side">
          <ListenPartyButton media="radio" />
          <button
            type="button"
            className="radio-page__control"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            aria-pressed={muted}
          >
            <SpeakerIcon muted={muted} volume={volume} />
          </button>
          <WakeSlider
            className="radio-page__volume"
            value={Math.round(volume * 100)}
            min={0}
            max={100}
            step={1}
            bars={18}
            height={22}
            restHeight={4}
            gap={3}
            ariaLabel="Volume"
            onChange={(next) => setVolume(next / 100)}
          />
        </div>
      </footer>
    </div>
  )
}
