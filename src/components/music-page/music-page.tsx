import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import CometDial from '@/components/comet-dial/CometDial'
import GlassSurface from '@/components/glass-surface/GlassSurface'
import RadioVisualizer from '@/components/radio-visualizer/radio-visualizer'
import { useMusicPlayer } from '@/hooks/use-music-player'
import { useMusicPlaylists } from '@/hooks/use-music-playlists'
import { getAnalyser as getMusicAnalyser } from '@/lib/music/analyser'
import { fetchLyrics, type Lyrics } from '@/lib/music/lyrics'
import KaraokeLyrics from './karaoke-lyrics'
import { artUrl, browseMusic, searchMusic, trackKey, type MusicTrack } from '@/lib/music/api'
import {
  activePlaylist,
  addToPlaylist,
  createPlaylist,
  deletePlaylist,
  setActivePlaylist,
} from '@/lib/music/playlists'
import {
  addToQueue,
  cycleRepeat,
  jumpTo,
  nextTrack,
  playQueue,
  playTrack,
  prevTrack,
  removeFromQueue,
  seek,
  setMusicVolume,
  toggleMusicMute,
  togglePlay,
  toggleShuffle,
  trackOf,
} from '@/lib/music/player'
import './music-page.css'

function clock(seconds: number | undefined) {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const total = Math.floor(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

const PlayIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M8.2 5.4 18.4 12 8.2 18.6Z" fill="currentColor" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
  </svg>
)

const PauseIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M9.2 5.6v12.8M14.8 5.6v12.8" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" fill="none" />
  </svg>
)

const PrevIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M18 5.8 8.6 12l9.4 6.2Z" fill="currentColor" />
    <path d="M6 5.6v12.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
)

const NextIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 5.8 15.4 12 6 18.2Z" fill="currentColor" />
    <path d="M18 5.6v12.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
)

const ShuffleIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 7h3.2l9.6 10H20M4 17h3.2l3.1-3.2M14.6 9.2 16.8 7H20" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    <path d="m17.8 4.8 2.4 2.2-2.4 2.2M17.8 14.8l2.4 2.2-2.4 2.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </svg>
)

const RepeatIcon = ({ one }: { one?: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6.4 8.2h9.2a2.4 2.4 0 0 1 2.4 2.4v1.2M17.6 15.8H8.4A2.4 2.4 0 0 1 6 13.4v-1.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none" />
    <path d="m8.4 6 2.2 2.2-2.2 2.2M15.6 13.6l-2.2 2.2 2.2 2.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    {one && <path d="M12.4 10.6v3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />}
  </svg>
)

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="10.8" cy="10.8" r="5.6" stroke="currentColor" strokeWidth="1.6" fill="none" />
    <path d="m15.2 15.2 4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
)

const CloseIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="m7.6 7.6 8.8 8.8M16.4 7.6l-8.8 8.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
)

const PlusIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 6.4v11.2M6.4 12h11.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
)

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="m5.8 12.6 4.2 4.2 8.2-9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

const PlaylistAddIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 7h10M4 12h10M4 17h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M17 12.4v6M14 15.4h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
)

const TrashIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 8h12M9.6 8V6.2h4.8V8M7.8 8l.8 10.2h6.8L16.2 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

const NoteIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M9.2 18.2V5.6l9.6-1.9v12.5" />
    <circle cx="6.6" cy="18.4" r="2.6" />
    <circle cx="16.2" cy="16.2" r="2.6" />
  </svg>
)

const SpeakerIcon = ({ muted, volume }: { muted: boolean; volume: number }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 9h3l4-3.5v13L7 15H4z" fill="currentColor" />
    {muted ? (
      <path d="M15 9.5l4.5 5M19.5 9.5L15 14.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" />
    ) : (
      <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none">
        {volume > 0.02 && <path d="M14.4 9.9a3.2 3.2 0 010 4.2" />}
        {volume > 0.35 && <path d="M16.7 8.2a6.1 6.1 0 010 7.6" />}
      </g>
    )}
  </svg>
)

/* One small pane of the app's glass behind a single menu item. */
function ItemGlass({ radius, strong = false }: { radius: number; strong?: boolean }) {
  return (
    <span className="music-page__item-glass" aria-hidden="true">
      <GlassSurface
        className="music-page__item-surface"
        width="100%"
        height="100%"
        borderRadius={radius}
        backgroundOpacity={strong ? 0.16 : 0.08}
        saturation={1.25}
        displace={0.35}
      />
    </span>
  )
}

/* The cover is the songs themselves: up to four artworks from the playlist. */
function PlaylistCover({ tracks }: { tracks: MusicTrack[] }) {
  const art = tracks
    .map((track) => artUrl(track.artwork))
    .filter((url): url is string => Boolean(url))
    .slice(0, 4)

  if (!art.length) {
    return (
      <span className="music-page__cover music-page__cover--empty" aria-hidden="true">
        <NoteIcon />
      </span>
    )
  }

  return (
    <span className={`music-page__cover music-page__cover--${art.length}`} aria-hidden="true">
      {art.map((url, index) => (
        <img key={`${url}-${index}`} src={url} alt="" loading="lazy" draggable={false} />
      ))}
    </span>
  )
}

export default function MusicPage() {
  const player = useMusicPlayer()
  const library = useMusicPlaylists()
  const track = trackOf(player)
  const playing = player.state === 'playing'
  const art = artUrl(track?.artwork)
  const selected = activePlaylist(library)

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<MusicTrack[]>([])
  const [searchState, setSearchState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')

  const [creating, setCreating] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [added, setAdded] = useState<string | null>(null)
  const addedTimer = useRef<number | null>(null)
  const [lyrics, setLyrics] = useState<Lyrics | null>(null)
  const [lyricsState, setLyricsState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [popular, setPopular] = useState<MusicTrack[]>([])
  const [popularState, setPopularState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const popularRequested = useRef(false)

  useEffect(() => {
    const term = query.trim()
    if (term.length < 2) {
      setResults([])
      setSearchState('idle')
      return undefined
    }

    const controller = new AbortController()
    let alive = true
    setSearchState('loading')

    const timer = window.setTimeout(() => {
      searchMusic(term, controller.signal)
        .then((found) => {
          if (!alive) return
          setResults(found.items)
          setSearchState('ready')
        })
        .catch(() => {
          if (alive && !controller.signal.aborted) setSearchState('error')
        })
    }, 320)

    return () => {
      alive = false
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [query])

  useEffect(
    () => () => {
      if (addedTimer.current !== null) window.clearTimeout(addedTimer.current)
    },
    [],
  )

  const lyricsKey = track ? trackKey(track) : null

  /* Lyrics follow whatever the record is holding. */
  useEffect(() => {
    if (!track) {
      setLyrics(null)
      setLyricsState('idle')
      return undefined
    }

    const controller = new AbortController()
    setLyrics(null)
    setLyricsState('loading')

    fetchLyrics(track, controller.signal)
      .then((found) => {
        if (controller.signal.aborted) return
        setLyrics(found)
        setLyricsState(found ? 'ready' : 'error')
      })
      .catch(() => {
        if (!controller.signal.aborted) setLyricsState('error')
      })

    return () => controller.abort()
  }, [lyricsKey])

  /* An empty queue shows what is popular instead of an empty list. Fetched once. */
  useEffect(() => {
    if (player.queue.length > 0 || popularRequested.current) return undefined
    popularRequested.current = true

    setPopularState('loading')

    browseMusic()
      .then((tracks) => {
        setPopular(tracks)
        setPopularState('ready')
      })
      .catch((error: unknown) => {
        console.warn('[music] Popular songs unavailable:', error)
        setPopularState('error')
      })

    return undefined
  }, [player.queue.length])

  const flashAdded = (key: string) => {
    setAdded(key)
    if (addedTimer.current !== null) window.clearTimeout(addedTimer.current)
    addedTimer.current = window.setTimeout(() => setAdded(null), 1200)
  }

  const saveToPlaylist = (item: MusicTrack) => {
    if (!selected) return
    addToPlaylist(selected.id, item)
    flashAdded(trackKey(item))
  }

  const pickPlaylist = (id: string) => {
    const playlist = library.playlists.find((entry) => entry.id === id)
    setActivePlaylist(id)
    if (playlist && playlist.tracks.length) playQueue(playlist.tracks)
  }

  const submitPlaylist = (event: FormEvent) => {
    event.preventDefault()
    if (!createPlaylist(draftName)) return
    setDraftName('')
    setCreating(false)
  }

  const progress =
    player.duration > 0 ? `${Math.min(100, (player.position / player.duration) * 100)}%` : '0%'

  return (
    <div className="music-page">
      <header className="music-page__head">
        <h1>Music</h1>
        <p className="music-page__sub">Your own shelf, playing one record at a time.</p>
      </header>

      <div className="music-page__grid">
        <aside className="music-page__panel music-page__panel--left">
          <div className="music-page__panel-inner">
            <div className="music-page__panel-head">
              <h2>Playlists</h2>
              <span className="music-page__status">{library.playlists.length || ''}</span>
            </div>

            {library.status === 'signed-out' ? (
              <div className="music-page__gate">
                <ItemGlass radius={12} />
                <p>Sign in to make playlists. They stay with your account on every device.</p>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent('plu:open-account'))}
                >
                  Sign in
                </button>
              </div>
            ) : (
              <>
                {creating ? (
                  <form className="music-page__create" onSubmit={submitPlaylist}>
                    <ItemGlass radius={11} />
                    <input
                      autoFocus
                      value={draftName}
                      onChange={(event) => setDraftName(event.target.value)}
                      placeholder="Playlist name"
                      aria-label="New playlist name"
                      maxLength={60}
                    />
                    <button type="submit" aria-label="Create playlist">
                      <CheckIcon />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCreating(false)
                        setDraftName('')
                      }}
                      aria-label="Cancel"
                    >
                      <CloseIcon />
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    className="music-page__new"
                    onClick={() => setCreating(true)}
                    disabled={library.status === 'loading'}
                  >
                    <ItemGlass radius={11} />
                    <PlusIcon />
                    <span>New playlist</span>
                  </button>
                )}

                <div className="music-page__playlists">
                  {library.status === 'loading' && <p className="music-page__note">Loading playlists…</p>}
                  {library.status === 'error' && (
                    <p className="music-page__note">Playlists could not be loaded.</p>
                  )}
                  {library.status === 'ready' && library.playlists.length === 0 && (
                    <p className="music-page__note">
                      No playlists yet. Make one, then add songs from search or the queue.
                    </p>
                  )}

                  {library.playlists.map((playlist) => (
                    <div
                      key={playlist.id}
                      className={`music-page__playlist${selected?.id === playlist.id ? ' is-active' : ''}`}
                    >
                      <ItemGlass radius={12} strong={selected?.id === playlist.id} />
                      <button
                        type="button"
                        className="music-page__playlist-hit"
                        onClick={() => pickPlaylist(playlist.id)}
                      >
                        <PlaylistCover tracks={playlist.tracks} />
                        <span className="music-page__pl-body">
                          <span className="music-page__pl-name">{playlist.name}</span>
                          <span className="music-page__pl-meta">
                            {playlist.tracks.length === 1
                              ? '1 track'
                              : `${playlist.tracks.length} tracks`}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="music-page__pl-delete"
                        onClick={() => deletePlaylist(playlist.id)}
                        aria-label={`Delete ${playlist.name}`}
                      >
                        <TrashIcon />
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}

            <div className="music-page__lyrics">
              <div className="music-page__panel-head">
                <h2>Lyrics</h2>
                {lyricsState === 'loading' && <span className="music-page__status">…</span>}
              </div>
              {!track && <p className="music-page__note">Play a song to read its lyrics.</p>}
              {track && lyricsState === 'loading' && (
                <p className="music-page__note">Fetching lyrics…</p>
              )}
              {track && lyricsState === 'error' && (
                <p className="music-page__note">No lyrics found for this track.</p>
              )}
              {track && lyricsState === 'ready' && lyrics && lyrics.synced.length > 0 && (
                <KaraokeLyrics
                  lines={lyrics.synced}
                  position={player.position}
                  playing={playing}
                  onSeek={seek}
                />
              )}
              {track && lyricsState === 'ready' && lyrics && lyrics.synced.length === 0 && lyrics.plain && (
                <p className="music-page__lyrics-body">{lyrics.plain}</p>
              )}
            </div>
          </div>
        </aside>

        <section className="music-page__stage">
          <div className={`music-page__vinyl${playing ? ' is-spinning' : ''}`}>
            <div
              className="music-page__platter"
              aria-busy={player.state === 'loading' || undefined}
            >
              {player.state === 'loading' && (
                <span className="music-page__loading" aria-hidden="true" />
              )}
              <span className="music-page__grooves" aria-hidden="true" />
              <div className="music-page__disc">
                {art ? (
                  <img className="music-page__art" src={art} alt="" draggable={false} />
                ) : (
                  <span className="music-page__art music-page__art--logo" aria-hidden="true">
                    <img src="/icon-white.png" alt="" draggable={false} />
                  </span>
                )}
                <span className="music-page__hole" aria-hidden="true" />
              </div>
              <img
                className={`music-page__arm${playing ? ' is-down' : ''}`}
                src="/record-arm.webp"
                alt=""
                draggable={false}
              />
            </div>
          </div>

          <div className="music-page__deck">
            <div className="music-page__now">
              <h2 title={track?.title}>{track?.title ?? 'Nothing playing'}</h2>
              <p>
                {track
                  ? [track.artist, track.album].filter(Boolean).join(' · ') || 'Unknown artist'
                  : 'Search for a song, or pick one of your playlists.'}
              </p>
              {player.state === 'error' && (
                <span className="music-page__error">{player.error ?? 'Stream unavailable'}</span>
              )}
            </div>

            <div className="music-page__row">
              <div className="music-page__controls">
                <button
                  type="button"
                  className={`music-page__control${player.shuffle ? ' is-on' : ''}`}
                  onClick={toggleShuffle}
                  aria-label="Shuffle"
                  aria-pressed={player.shuffle}
                >
                  <ShuffleIcon />
                </button>
                <button type="button" className="music-page__control" onClick={prevTrack} aria-label="Previous track">
                  <PrevIcon />
                </button>
                <button type="button" className="music-page__control" onClick={nextTrack} aria-label="Next track">
                  <NextIcon />
                </button>
                <button
                  type="button"
                  className={`music-page__control${player.repeat !== 'off' ? ' is-on' : ''}`}
                  onClick={cycleRepeat}
                  aria-label={`Repeat ${player.repeat}`}
                  aria-pressed={player.repeat !== 'off'}
                >
                  <RepeatIcon one={player.repeat === 'one'} />
                </button>
              </div>

              <div className="music-page__scrub">
                <span>{clock(player.position)}</span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, Math.floor(player.duration))}
                  step={1}
                  value={Math.min(Math.floor(player.position), Math.max(0, Math.floor(player.duration)))}
                  onChange={(event) => seek(Number(event.target.value))}
                  style={{ '--fill': progress } as CSSProperties}
                  aria-label="Seek"
                  disabled={!track}
                />
                <span>{clock(player.duration)}</span>
              </div>

              <div className="music-page__volume">
                <div className="music-page__dial">
                  <CometDial
                    className="music-page__dial-control"
                    value={Math.round(player.volume * 100)}
                    min={0}
                    max={100}
                    step={1}
                    unit="%"
                    label="Volume"
                    accent="#ffffff"
                    ink="rgba(255, 255, 255, 0.9)"
                    size={96}
                    sweep={300}
                    thickness={6}
                    speed={30}
                    onChange={(next) => setMusicVolume(next / 100)}
                  />
                  <button
                    type="button"
                    className="music-page__mute"
                    onClick={toggleMusicMute}
                    aria-label={player.muted ? 'Unmute' : 'Mute'}
                    aria-pressed={player.muted}
                  >
                    <GlassSurface
                      className="music-page__mute-glass"
                      width="100%"
                      height="100%"
                      borderRadius={999}
                      backgroundOpacity={0.16}
                      saturation={1.3}
                      displace={0.3}
                    />
                    <span className="music-page__mute-icon">
                      <SpeakerIcon muted={player.muted} volume={player.volume} />
                    </span>
                  </button>
                </div>
                <span className="music-page__volume-value">{Math.round(player.volume * 100)}%</span>
              </div>
            </div>

            <div className="music-page__bottom">
              <button
                type="button"
                className={`music-page__play${playing ? ' is-playing' : ''}`}
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
                disabled={!track}
              >
                <span key={playing ? 'pause' : 'play'}>
                  {playing ? <PauseIcon /> : <PlayIcon />}
                </span>
              </button>
            </div>
          </div>
        </section>

        <aside className="music-page__panel music-page__panel--right">
          <div className="music-page__panel-inner">
            <label className="music-page__search">
              <ItemGlass radius={11} />
              <span className="music-page__search-icon" aria-hidden="true">
                <SearchIcon />
              </span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search songs, artists"
                aria-label="Search music"
                spellCheck={false}
              />
              {query.length > 0 && (
                <button type="button" onClick={() => setQuery('')} aria-label="Clear search">
                  <CloseIcon />
                </button>
              )}
            </label>

            {query.trim().length >= 2 && (
              <div className="music-page__results">
                {searchState === 'loading' && <p className="music-page__note">Searching…</p>}
                {searchState === 'error' && <p className="music-page__note">Search is unavailable.</p>}
                {searchState === 'ready' && results.length === 0 && (
                  <p className="music-page__note">No matches.</p>
                )}
                {results.map((result) => {
                  const key = trackKey(result)
                  return (
                    <div
                      key={key}
                      className={`music-page__row${track && trackKey(track) === key ? ' is-current' : ''}`}
                    >
                      <ItemGlass radius={11} strong={Boolean(track && trackKey(track) === key)} />
                      <button type="button" className="music-page__row-hit" onClick={() => playTrack(result)}>
                        <span className="music-page__thumb">
                          {artUrl(result.artwork) ? (
                            <img src={artUrl(result.artwork) ?? ''} alt="" loading="lazy" draggable={false} />
                          ) : (
                            <NoteIcon />
                          )}
                        </span>
                        <span className="music-page__row-text">
                          <span className="music-page__row-title">{result.title}</span>
                          <span className="music-page__row-artist">{result.artist || 'Unknown artist'}</span>
                        </span>
                      </button>
                      {selected && (
                        <button
                          type="button"
                          className={`music-page__row-action${added === key ? ' is-done' : ''}`}
                          onClick={() => saveToPlaylist(result)}
                          aria-label={`Add ${result.title} to ${selected.name}`}
                          title={`Add to ${selected.name}`}
                        >
                          {added === key ? <CheckIcon /> : <PlaylistAddIcon />}
                        </button>
                      )}
                      <button
                        type="button"
                        className="music-page__row-action"
                        onClick={() => addToQueue(result)}
                        aria-label={`Add ${result.title} to queue`}
                        title="Add to queue"
                      >
                        <PlusIcon />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}

            <div className="music-page__panel-head music-page__panel-head--queue">
              <h2>{player.queue.length === 0 ? 'Popular now' : 'Queue'}</h2>
              <span className="music-page__status">
                {player.queue.length === 0 ? popular.length : player.queue.length}
              </span>
            </div>

            <div className="music-page__queue">
              {player.queue.length === 0 && popularState === 'loading' && (
                <p className="music-page__note">Loading popular songs…</p>
              )}
              {player.queue.length === 0 &&
                (popularState === 'error' || (popularState === 'ready' && popular.length === 0)) && (
                  <p className="music-page__note">
                    Nothing queued yet. Play a playlist or search for a song.
                  </p>
                )}
              {player.queue.length === 0 &&
                popular.map((hit, index) => {
                  const key = trackKey(hit)
                  return (
                    <div key={`popular-${key}`} className="music-page__row">
                      <ItemGlass radius={11} />
                      <button
                        type="button"
                        className="music-page__row-hit"
                        onClick={() => playQueue(popular, index)}
                      >
                        <span className="music-page__thumb">
                          {artUrl(hit.artwork) ? (
                            <img
                              src={artUrl(hit.artwork) ?? ''}
                              alt=""
                              loading="lazy"
                              draggable={false}
                            />
                          ) : (
                            <NoteIcon />
                          )}
                        </span>
                        <span className="music-page__row-text">
                          <span className="music-page__row-title">{hit.title}</span>
                          <span className="music-page__row-artist">
                            {hit.artist || 'Unknown artist'}
                          </span>
                        </span>
                      </button>
                      {selected && (
                        <button
                          type="button"
                          className={`music-page__row-action${added === key ? ' is-done' : ''}`}
                          onClick={() => saveToPlaylist(hit)}
                          aria-label={`Add ${hit.title} to ${selected.name}`}
                          title={`Add to ${selected.name}`}
                        >
                          {added === key ? <CheckIcon /> : <PlaylistAddIcon />}
                        </button>
                      )}
                      <span className="music-page__row-time">{clock(hit.duration)}</span>
                      <button
                        type="button"
                        className="music-page__row-action music-page__row-action--play"
                        onClick={() => playQueue(popular, index)}
                        aria-label={`Play ${hit.title} now`}
                        title="Play now"
                      >
                        <PlayIcon />
                      </button>
                    </div>
                  )
                })}
              {player.queue.length > 0 && player.queue.map((queued, index) => {
                const key = trackKey(queued)
                return (
                  <div
                    key={`${key}-${index}`}
                    className={`music-page__row${index === player.index ? ' is-current' : ''}`}
                  >
                    <ItemGlass radius={11} strong={index === player.index} />
                    <button type="button" className="music-page__row-hit" onClick={() => jumpTo(index)}>
                      <span className="music-page__thumb">
                        {artUrl(queued.artwork) ? (
                          <img src={artUrl(queued.artwork) ?? ''} alt="" loading="lazy" draggable={false} />
                        ) : (
                          <NoteIcon />
                        )}
                      </span>
                      <span className="music-page__row-text">
                        <span className="music-page__row-title">{queued.title}</span>
                        <span className="music-page__row-artist">{queued.artist || 'Unknown artist'}</span>
                      </span>
                    </button>
                    {selected && (
                      <button
                        type="button"
                        className={`music-page__row-action${added === key ? ' is-done' : ''}`}
                        onClick={() => saveToPlaylist(queued)}
                        aria-label={`Add ${queued.title} to ${selected.name}`}
                        title={`Add to ${selected.name}`}
                      >
                        {added === key ? <CheckIcon /> : <PlaylistAddIcon />}
                      </button>
                    )}
                    <span className="music-page__row-time">{clock(queued.duration)}</span>
                    <button
                      type="button"
                      className="music-page__row-action music-page__row-action--remove"
                      onClick={() => removeFromQueue(index)}
                      aria-label={`Remove ${queued.title} from queue`}
                    >
                      <CloseIcon />
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        </aside>
      </div>

      <div className="music-page__wave" aria-hidden="true">
        <RadioVisualizer
          active={playing}
          className="music-page__wave-canvas"
          gap={4}
          color="rgba(255, 255, 255, 0.68)"
          analyserSource={getMusicAnalyser}
          gain={1.7}
        />
      </div>
    </div>
  )
}
