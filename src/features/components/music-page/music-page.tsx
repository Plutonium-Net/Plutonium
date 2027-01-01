import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import ListenPartyButton from '@/features/components/listen-party/listen-party'
import MusicPartyView from '@/features/components/listen-party/music-party-view'
import WakeSlider from '@/features/components/wake-slider/WakeSlider'
import { useListenParty } from '@/features/hooks/use-listen-party'
import { useMusicPlayer } from '@/features/hooks/use-music-player'
import { useMusicServer } from '@/features/hooks/use-music-server'
import {
  listenPartyCanControl,
  partyAddTrack,
  partyCycleRepeat,
  partyNextTrack,
  partyPrevTrack,
  partySeek,
  partyTogglePlay,
  partyToggleShuffle,
} from '@/features/lib/listen-party'
import { useMusicPlaylists } from '@/features/hooks/use-music-playlists'
import { useRadioPlayer } from '@/features/hooks/use-radio-player'
import {
  DEFAULT_SERVER_ID,
  RAPI_SERVERS,
  loadCatalogue,
  serverById,
  type RadioChannel,
  type RadioGenre,
} from '@/features/lib/radio/api'
import { playChannel, setVolume as setRadioVolume, toggleMute as toggleRadioMute } from '@/features/lib/radio/player'
import { fetchLyrics, type Lyrics } from '@/features/lib/music/lyrics'
import { clearRecentTracks, useRecentTracks } from '@/features/lib/music/history'
import KaraokeLyrics from './karaoke-lyrics'
import {
  MUSIC_SERVERS,
  artUrl,
  autoSelectMusicServer,
  browseMusic,
  searchMusic,
  setMusicServerPreference,
  trackKey,
  type MusicTrack,
} from '@/features/lib/music/api'
import {
  activePlaylist,
  addToPlaylist,
  createPlaylist,
  deletePlaylist,
  setActivePlaylist,
} from '@/features/lib/music/playlists'
import {
  addToQueue,
  cycleRepeat,
  jumpTo,
  nextTrack,
  playQueue,
  playTrack,
  prevTrack,
  seek,
  setMusicVolume,
  toggleMusicMute,
  togglePlay,
  toggleShuffle,
  trackOf,
} from '@/features/lib/music/player'
import './music-page.css'

type View = 'browse' | 'search' | 'library' | 'radio' | 'party'

const RADIO_SERVER_KEY = 'pluto:radio:server'

function storedRadioServer(): string {
  try {
    const saved = localStorage.getItem(RADIO_SERVER_KEY)
    return saved && RAPI_SERVERS.some((server) => server.id === saved) ? saved : DEFAULT_SERVER_ID
  } catch {
    return DEFAULT_SERVER_ID
  }
}

function radioShelvesOf(channels: RadioChannel[], genres: RadioGenre[]) {
  const order = genres.map((entry) => entry.genre)
  const shelves = order
    .map((genre) => ({ genre, items: channels.filter((channel) => channel.genre === genre) }))
    .filter((shelf) => shelf.items.length > 0)
  const known = new Set(order)
  const stray = channels.filter((channel) => !known.has(channel.genre))
  if (stray.length) shelves.push({ genre: 'more', items: stray })
  return shelves
}

/* Each shelf under the front page rows is one search on the music server. */
const MOODS: { title: string; query: string }[] = [
  { title: 'lofi', query: 'lofi' },
  { title: 'electronic', query: 'electronic' },
  { title: 'chill', query: 'chill' },
  { title: 'pop', query: 'pop hits' },
  { title: 'rock', query: 'rock' },
  { title: 'jazz', query: 'jazz' },
]

function clock(seconds: number | undefined) {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const total = Math.floor(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

const BrowseIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 10.2 12 4l8 6.2V19a1 1 0 0 1-1 1h-4.4v-5.2H9.4V20H5a1 1 0 0 1-1-1z" />
  </svg>
)

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="10.8" cy="10.8" r="5.6" />
    <path d="m15.2 15.2 4 4" />
  </svg>
)

const LibraryIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4" y="4.5" width="11" height="15" rx="1.8" />
    <path d="M18.2 6.4v11.2" />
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

const PlusIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 6.4v11.2M6.4 12h11.2" />
  </svg>
)

const CloseIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="m6.6 6.6 10.8 10.8M17.4 6.6 6.6 17.4" />
  </svg>
)

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="m5.8 12.6 4.2 4.2 8.2-9" />
  </svg>
)

const TrashIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 8h12M9.6 8V6.2h4.8V8M7.8 8l.8 10.2h6.8L16.2 8" />
  </svg>
)

const NoteIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M9.2 18.2V5.6l9.6-1.9v12.5" />
    <circle cx="6.6" cy="18.4" r="2.6" />
    <circle cx="16.2" cy="16.2" r="2.6" />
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

const PrevIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M18.4 6.3a.9.9 0 0 1 1.4.75v9.9a.9.9 0 0 1-1.4.75L10.7 12.7a.9.9 0 0 1 0-1.4z" fill="currentColor" />
    <rect x="5.4" y="5.6" width="2.2" height="12.8" rx="1.1" fill="currentColor" />
  </svg>
)

const NextIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M5.6 6.3A.9.9 0 0 0 4.2 7v9.9a.9.9 0 0 0 1.4.75l7.7-5.05a.9.9 0 0 0 0-1.4z" fill="currentColor" />
    <rect x="16.4" y="5.6" width="2.2" height="12.8" rx="1.1" fill="currentColor" />
  </svg>
)

const ShuffleIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3.6 7.2h2.9l9.9 9.6h3" />
    <path d="M3.6 16.8h2.9l3.1-3" />
    <path d="M14.6 7.2h4.8" />
    <path d="m17.2 4.6 2.6 2.6-2.6 2.6" />
    <path d="m17.2 14.2 2.6 2.6-2.6 2.6" />
  </svg>
)

const RepeatIcon = ({ one }: { one?: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6.4 8.2h9.4a2.6 2.6 0 0 1 2.6 2.6v1.4" />
    <path d="m16.1 5.9 2.3 2.3-2.3 2.3" />
    <path d="M17.6 15.8H8.2a2.6 2.6 0 0 1-2.6-2.6v-1.4" />
    <path d="m7.9 18.1-2.3-2.3 2.3-2.3" />
    {one && <path d="M11.2 11.4 12.3 10.6v3.2" strokeLinecap="round" />}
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

const LyricsIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 5.4h11.2M4 10.4h16M4 15.4h12.4M4 20.2h7.6" strokeLinecap="round" />
  </svg>
)

const PartyIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2" strokeLinecap="round" />
    <rect x="3.4" y="13.2" width="4.2" height="6.6" rx="1.6" />
    <rect x="16.4" y="13.2" width="4.2" height="6.6" rx="1.6" />
  </svg>
)

function Art({ track, size }: { track: MusicTrack | null | undefined; size?: string }) {
  const url = artUrl(track?.artwork)
  return (
    <span className={`music-page__art${size === 'big' ? ' music-page__art--big' : ''}`} aria-hidden="true">
      {url ? <img src={url} alt="" loading="lazy" draggable={false} /> : <NoteIcon />}
    </span>
  )
}

/* One shelf of big cards, scrolled a page at a time. */
function Shelf({
  title,
  tracks,
  currentKey,
  onPlay,
  loading,
}: {
  title: string
  tracks: MusicTrack[]
  currentKey: string | null
  onPlay: (list: MusicTrack[], index: number) => void
  loading: boolean
}) {
  const railRef = useRef<HTMLDivElement>(null)

  const scrollBy = (direction: number) => {
    const rail = railRef.current
    if (!rail) return
    rail.scrollBy({ left: direction * rail.clientWidth * 0.8, behavior: 'smooth' })
  }

  if (loading && tracks.length === 0) {
    return (
      <section className="music-page__section">
        <div className="music-page__section-head">
          <h2>{title}</h2>
        </div>
        <p className="music-page__note music-page__note--loading">
          <img className="music-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
          Loading…
        </p>
      </section>
    )
  }

  if (tracks.length === 0) {
    return (
      <section className="music-page__section">
        <div className="music-page__section-head">
          <h2>{title}</h2>
        </div>
        <p className="music-page__note">Nothing here yet.</p>
      </section>
    )
  }

  return (
    <section className="music-page__section">
      <div className="music-page__section-head">
        <h2>{title}</h2>
        <div className="music-page__arrows">
          <button type="button" onClick={() => scrollBy(-1)} aria-label={`Scroll ${title} back`}>
            <ArrowIcon back />
          </button>
          <button type="button" onClick={() => scrollBy(1)} aria-label={`Scroll ${title} forward`}>
            <ArrowIcon />
          </button>
        </div>
      </div>
      <div className="music-page__rail" ref={railRef}>
        {tracks.map((item, index) => {
          const key = trackKey(item)
          return (
            <button
              key={`${key}-${index}`}
              type="button"
              className={`music-page__card${currentKey === key ? ' is-current' : ''}`}
              onClick={() => onPlay(tracks, index)}
              title={`${item.title} · ${item.artist || 'Unknown artist'}`}
            >
              <Art track={item} size="big" />
              <span className="music-page__card-title">{item.title}</span>
              <span className="music-page__card-artist">{item.artist || 'Unknown artist'}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

/* Two columns of compact rows with a duration at the end. */
function TrackGrid({
  title,
  tracks,
  currentKey,
  currentIndex,
  onPlay,
  onQueue,
  onSave,
  playlistName,
  added,
}: {
  title: string
  tracks: MusicTrack[]
  currentKey: string | null
  currentIndex: number
  onPlay: (list: MusicTrack[], index: number) => void
  onQueue: (track: MusicTrack) => void
  onSave?: (track: MusicTrack) => void
  playlistName?: string
  added: string | null
}) {
  const rows = useMemo(() => tracks.map((item, index) => ({ item, index })), [tracks])

  return (
    <section className="music-page__section">
      <div className="music-page__section-head">
        <h2>{title}</h2>
      </div>
      {rows.length === 0 ? (
        <p className="music-page__note">Nothing here yet.</p>
      ) : (
        <div className="music-page__tracks">
          {rows.map(({ item, index }) => {
            const key = trackKey(item)
            const current = currentKey === key && currentIndex === index
            return (
              <div key={`${key}-${index}`} className={`music-page__track${current ? ' is-current' : ''}`}>
                <button type="button" className="music-page__track-hit" onClick={() => onPlay(tracks, index)}>
                  <Art track={item} />
                  <span className="music-page__track-text">
                    <span className="music-page__track-title">{item.title}</span>
                    <span className="music-page__track-artist">{item.artist || 'Unknown artist'}</span>
                  </span>
                </button>
                <span className="music-page__track-time">{clock(item.duration)}</span>
                {onSave && playlistName && (
                  <button
                    type="button"
                    className={`music-page__track-action${added === key ? ' is-done' : ''}`}
                    onClick={() => onSave(item)}
                    aria-label={`Add ${item.title} to ${playlistName}`}
                    title={`Add to ${playlistName}`}
                  >
                    {added === key ? <CheckIcon /> : <PlusIcon />}
                  </button>
                )}
                <button
                  type="button"
                  className="music-page__track-action"
                  onClick={() => onQueue(item)}
                  aria-label={`Add ${item.title} to queue`}
                  title="Add to queue"
                >
                  <PlusIcon />
                </button>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default function MusicPage({
  initialQuery = '',
  initialView,
}: {
  initialQuery?: string
  initialView?: 'radio'
}) {
  const player = useMusicPlayer()
  const library = useMusicPlaylists()
  const radioPlayer = useRadioPlayer()
  const party = useListenParty()
  const inMusicParty = party.role !== null && party.meta?.kind === 'music'
  const partyControls = !inMusicParty || listenPartyCanControl(party)
  const track = trackOf(player)
  const playing = player.state === 'playing'
  const musicLoading = player.state === 'loading'
  const radioLoading = radioPlayer.state === 'loading'
  const currentKey = track ? trackKey(track) : null
  const musicServer = useMusicServer()

  const [view, setView] = useState<View>(initialView === 'radio' ? 'radio' : initialQuery.trim() ? 'search' : 'browse')
  const [query, setQuery] = useState(initialQuery)
  const [radioQuery, setRadioQuery] = useState(initialView === 'radio' ? initialQuery : '')
  const [radioChannels, setRadioChannels] = useState<RadioChannel[]>([])
  const [radioGenres, setRadioGenres] = useState<RadioGenre[]>([])
  const [radioStatus, setRadioStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [radioAttempt, setRadioAttempt] = useState(0)
  const [radioServerId, setRadioServerId] = useState(storedRadioServer)
  const [radioGenre, setRadioGenre] = useState<string | null>(null)
  const [results, setResults] = useState<MusicTrack[]>([])
  const [searchState, setSearchState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')

  const [catalog, setCatalog] = useState<MusicTrack[]>([])
  const [catalogState, setCatalogState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [moods, setMoods] = useState<Record<string, MusicTrack[]>>({})
  const [moodsState, setMoodsState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')

  const [creating, setCreating] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [added, setAdded] = useState<string | null>(null)
  const addedTimer = useRef<number | null>(null)

  const [lyricsOpen, setLyricsOpen] = useState(false)
  const [serverOpen, setServerOpen] = useState(false)
  const [full, setFull] = useState(false)
  const [scrub, setScrub] = useState<number | null>(null)
  const [partyNotice, setPartyNotice] = useState('')
  const partyNoticeTimer = useRef<number | null>(null)
  const [lyrics, setLyrics] = useState<Lyrics | null>(null)
  const [lyricsState, setLyricsState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')

  const searchRef = useRef<HTMLInputElement>(null)
  const serverRef = useRef<HTMLDivElement>(null)
  const selected = activePlaylist(library)
  const recentTracks = useRecentTracks()

  useEffect(() => {
    setQuery(initialQuery)
    setRadioQuery(initialView === 'radio' ? initialQuery : '')
    setView(initialView === 'radio' ? 'radio' : initialQuery.trim() ? 'search' : 'browse')
  }, [initialQuery, initialView])

  /* Pick the fastest music server on load unless the user pinned one. */
  useEffect(() => {
    void autoSelectMusicServer()
  }, [])

  /* Radio catalogue loads on the same page, on its own server choice. */
  useEffect(() => {
    const controller = new AbortController()
    let alive = true
    setRadioStatus('loading')

    loadCatalogue(serverById(radioServerId).base, controller.signal)
      .then((catalogue) => {
        if (!alive) return
        setRadioChannels(catalogue.channels)
        setRadioGenres(catalogue.genres)
        setRadioStatus(catalogue.channels.length ? 'ready' : 'error')
      })
      .catch(() => {
        if (alive && !controller.signal.aborted) setRadioStatus('error')
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [radioAttempt, radioServerId])

  const popular = useMemo(() => catalog.slice(0, 12), [catalog])
  const fresh = useMemo(() => catalog.slice(12, 24), [catalog])

  /* The front page of the music server: popular songs and the rest. */
  useEffect(() => {
    const controller = new AbortController()
    setCatalogState('loading')
    browseMusic(controller.signal)
      .then((tracks) => {
        setCatalog(tracks)
        setCatalogState('ready')
      })
      .catch(() => {
        if (!controller.signal.aborted) setCatalogState('error')
      })
    return () => controller.abort()
  }, [musicServer.id])

  /* All the mood shelves load together, once. A shelf that fails stays empty. */
  useEffect(() => {
    const controller = new AbortController()
    setMoodsState('loading')

    Promise.all(
      MOODS.map((mood) =>
        searchMusic(mood.query, controller.signal)
          .then((found) => [mood.query, found.items] as const)
          .catch(() => [mood.query, [] as MusicTrack[]] as const),
      ),
    ).then((entries) => {
      if (controller.signal.aborted) return
      setMoods(Object.fromEntries(entries))
      setMoodsState('ready')
    })

    return () => controller.abort()
  }, [musicServer.id])

  /* Searching the pill at the top opens the search view. */
  useEffect(() => {
    if (view === 'radio') return undefined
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
  }, [query, view, musicServer.id])

  useEffect(
    () => () => {
      if (addedTimer.current !== null) window.clearTimeout(addedTimer.current)
      if (partyNoticeTimer.current !== null) window.clearTimeout(partyNoticeTimer.current)
    },
    [],
  )

  /* Joining a music party opens the party layout; leaving it returns to browse. */
  const partyId = party.meta?.id ?? ''
  const partyRole = party.role
  useEffect(() => {
    if (inMusicParty) setView('party')
    else setView((current) => (current === 'party' ? 'browse' : current))
  }, [inMusicParty, partyId, partyRole])

  /* A guest drags the scrubber locally, then sends one seek on release. */
  useEffect(() => {
    if (scrub === null) return undefined
    const commit = () => {
      if (inMusicParty) partySeek(scrub)
      else seek(scrub)
      setScrub(null)
    }
    window.addEventListener('pointerup', commit)
    window.addEventListener('touchend', commit)
    window.addEventListener('keyup', commit)
    return () => {
      window.removeEventListener('pointerup', commit)
      window.removeEventListener('touchend', commit)
      window.removeEventListener('keyup', commit)
    }
  }, [scrub, inMusicParty])

  const lyricsKey = track ? trackKey(track) : null

  useEffect(() => {
    if (!track || (!lyricsOpen && !full)) {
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
  }, [lyricsKey, lyricsOpen, full])

  /* Clicking outside or pressing Escape closes the server menu. */
  useEffect(() => {
    if (!serverOpen) return undefined
    const onPointerDown = (event: PointerEvent) => {
      if (!serverRef.current?.contains(event.target as Node)) setServerOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setServerOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [serverOpen])

  /* Escape closes the full player. */
  useEffect(() => {
    if (!full) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFull(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [full])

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
    setView('library')
    if (playlist && playlist.tracks.length) playList(playlist.tracks)
  }

  const submitPlaylist = (event: FormEvent) => {
    event.preventDefault()
    if (!createPlaylist(draftName)) return
    setDraftName('')
    setCreating(false)
  }

  const focusSearch = () => {
    setView('search')
    window.setTimeout(() => searchRef.current?.focus(), 0)
  }

  const progress =
    player.duration > 0 ? `${Math.min(100, (player.position / player.duration) * 100)}%` : '0%'

  const playlist = selected ?? null

  const radioMode = view === 'radio'
  const radioBase = serverById(radioServerId).base
  const radioPlaying = radioPlayer.state === 'playing'
  const radioSelected = radioPlayer.channel
  const radioTrackLine = !radioSelected
    ? 'Pick a station to start'
    : radioPlayer.state === 'error'
      ? 'Stream unavailable'
      : radioPlayer.track
        ? [radioPlayer.track.artist, radioPlayer.track.title].filter(Boolean).join(' · ') || 'Live stream'
        : 'Tuning in…'

  const radioShelves = useMemo(() => {
    const term = radioQuery.trim().toLowerCase()
    const filtered = term
      ? radioChannels.filter(
          (channel) =>
            channel.name.toLowerCase().includes(term) || channel.genre.toLowerCase().includes(term),
        )
      : radioChannels
    const all = radioShelvesOf(filtered, radioGenres)
    return radioGenre ? all.filter((shelf) => shelf.genre === radioGenre) : all
  }, [radioChannels, radioGenres, radioQuery, radioGenre])

  const selectRadioServer = (id: string) => {
    setRadioServerId(id)
    try {
      localStorage.setItem(RADIO_SERVER_KEY, id)
    } catch {
      /* the choice just does not survive a reload */
    }
  }

  const radioSearchValue = radioMode ? radioQuery : query

  const showPartyNotice = (message: string) => {
    setPartyNotice(message)
    if (partyNoticeTimer.current !== null) window.clearTimeout(partyNoticeTimer.current)
    partyNoticeTimer.current = window.setTimeout(() => setPartyNotice(''), 2200)
  }

  /* Player actions go through the party when the user is in one. */
  const onToggle = () => {
    if (!partyControls) {
      showPartyNotice('Only the host can control playback right now.')
      return
    }
    if (inMusicParty) {
      if (!partyTogglePlay()) showPartyNotice('Only the host can control playback right now.')
    } else {
      togglePlay()
    }
  }
  const onPrev = () => {
    if (!partyControls) return
    if (inMusicParty) partyPrevTrack()
    else prevTrack()
  }
  const onNext = () => {
    if (!partyControls) return
    if (inMusicParty) partyNextTrack()
    else nextTrack()
  }
  const onShuffle = () => {
    if (!partyControls) return
    if (inMusicParty) partyToggleShuffle()
    else toggleShuffle()
  }
  const onRepeat = () => {
    if (!partyControls) return
    if (inMusicParty) partyCycleRepeat()
    else cycleRepeat()
  }
  const onSeekTo = (value: number) => {
    if (!partyControls) return
    if (inMusicParty) partySeek(value)
    else seek(value)
  }
  const onScrubChange = (value: number) => {
    if (inMusicParty && party.role === 'guest') {
      setScrub(value)
      return
    }
    onSeekTo(value)
  }
  const queueTrack = (item: MusicTrack) => {
    if (inMusicParty) {
      if (!partyAddTrack(item)) showPartyNotice('Only the host can add songs right now.')
      else if (party.role === 'guest') showPartyNotice('Added to the shared queue.')
      return
    }
    addToQueue(item)
  }
  const playList = (list: MusicTrack[], index = 0) => {
    if (inMusicParty && party.role !== 'host') {
      const item = list[index]
      if (item && !partyAddTrack(item)) showPartyNotice('Only the host can add songs right now.')
      else if (item) showPartyNotice('Added to the shared queue.')
      return
    }
    playQueue(list, index)
  }
  const scrubMax = Math.max(0, Math.floor(player.duration))
  const scrubValue = Math.min(scrub ?? Math.floor(player.position), Math.max(0, scrubMax))
  const activeMusicServerLabel =
    MUSIC_SERVERS.find((server) => server.id === musicServer.id)?.label ?? musicServer.id

  return (
    <div className="music-page">
      {partyNotice && (
        <div className="music-page__toast" role="status" aria-live="polite">
          {partyNotice}
        </div>
      )}
      {view !== 'party' && (
      <div className="music-page__top">
        <label className="music-page__search">
          <span className="music-page__search-icon" aria-hidden="true">
            <SearchIcon />
          </span>
          <input
            ref={searchRef}
            value={radioSearchValue}
            onChange={(event) => {
              if (radioMode) {
                setRadioQuery(event.target.value)
              } else {
                setQuery(event.target.value)
                setView('search')
              }
            }}
            onFocus={() => {
              if (!radioMode) setView('search')
            }}
            placeholder={radioMode ? 'search stations, genres…' : 'search songs, artists…'}
            aria-label={radioMode ? 'Search stations' : 'Search music'}
            spellCheck={false}
          />
          {radioSearchValue.length > 0 && (
            <button
              type="button"
              onClick={() => (radioMode ? setRadioQuery('') : setQuery(''))}
              aria-label="Clear search"
            >
              <CloseIcon />
            </button>
          )}
        </label>
        <div className="music-page__server" ref={serverRef}>
          <button
            type="button"
            className={`music-page__server-button${serverOpen ? ' is-open' : ''}`}
            aria-haspopup="listbox"
            aria-expanded={serverOpen}
            aria-label="Music server"
            onClick={() => setServerOpen((open) => !open)}
          >
            <span className="music-page__server-label">server</span>
            <span className="music-page__server-value">
              {musicServer.preference === 'auto'
                ? `Auto · ${activeMusicServerLabel}`
                : activeMusicServerLabel}
            </span>
            <svg className="music-page__server-chevron" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          {serverOpen && (
            <div className="music-page__server-menu" role="listbox" aria-label="Music server">
              <button
                type="button"
                role="option"
                aria-selected={musicServer.preference === 'auto'}
                className={`music-page__server-option${musicServer.preference === 'auto' ? ' is-active' : ''}`}
                onClick={() => {
                  setMusicServerPreference('auto')
                  setServerOpen(false)
                }}
              >
                <span className="music-page__server-option-text">
                  <span className="music-page__server-option-label">Auto</span>
                  <span className="music-page__server-option-note">fastest: {activeMusicServerLabel}</span>
                </span>
                {musicServer.preference === 'auto' && <CheckIcon />}
              </button>
              {MUSIC_SERVERS.map((server) => {
                const on = musicServer.preference === server.id
                return (
                  <button
                    key={server.id}
                    type="button"
                    role="option"
                    aria-selected={on}
                    className={`music-page__server-option${on ? ' is-active' : ''}`}
                    onClick={() => {
                      setMusicServerPreference(server.id)
                      setServerOpen(false)
                    }}
                  >
                    <span className="music-page__server-option-text">
                      <span className="music-page__server-option-label">{server.label}</span>
                      {server.id === musicServer.id && (
                        <span className="music-page__server-option-note">live</span>
                      )}
                    </span>
                    {on && <CheckIcon />}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>
      )}

      <div className="music-page__body">
        <aside className="music-page__rail-side">
          <nav className="music-page__nav">
            {inMusicParty && (
              <button
                type="button"
                className={view === 'party' ? 'is-active' : ''}
                onClick={() => setView('party')}
              >
                <PartyIcon />
                party
              </button>
            )}
            <button
              type="button"
              className={view === 'browse' ? 'is-active' : ''}
              onClick={() => setView('browse')}
            >
              <BrowseIcon />
              browse
            </button>
            <button type="button" className={view === 'search' ? 'is-active' : ''} onClick={focusSearch}>
              <SearchIcon />
              search
            </button>
            <button
              type="button"
              className={view === 'library' ? 'is-active' : ''}
              onClick={() => setView('library')}
            >
              <LibraryIcon />
              your library
            </button>
            <button
              type="button"
              className={radioMode ? 'is-active' : ''}
              onClick={() => setView('radio')}
            >
              <RadioIcon />
              radio
            </button>
          </nav>

          {radioMode && (
            <>
              <p className="music-page__label">servers</p>
              <div className="music-page__radio-servers">
                {RAPI_SERVERS.map((server) => (
                  <button
                    key={server.id}
                    type="button"
                    className={server.id === radioServerId ? 'is-active' : ''}
                    onClick={() => selectRadioServer(server.id)}
                  >
                    <RadioIcon />
                    {server.label}
                  </button>
                ))}
              </div>

              <p className="music-page__label">genres</p>
              <div className="music-page__radio-genres">
                <button
                  type="button"
                  className={radioGenre === null ? 'is-active' : ''}
                  onClick={() => setRadioGenre(null)}
                >
                  all
                </button>
                {radioGenres.map((entry) => (
                  <button
                    key={entry.genre}
                    type="button"
                    className={radioGenre === entry.genre ? 'is-active' : ''}
                    onClick={() => setRadioGenre(entry.genre)}
                  >
                    {entry.genre}
                  </button>
                ))}
              </div>
            </>
          )}

          <p className="music-page__label">playlists</p>

          {creating ? (
            <form className="music-page__create" onSubmit={submitPlaylist}>
              <input
                autoFocus
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                placeholder="playlist name"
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
              <PlusIcon />
              <span>new playlist</span>
            </button>
          )}

          <div className="music-page__playlists">
            {library.status === 'signed-out' && (
              <div className="music-page__gate">
                <p>Sign in to make playlists. They follow your account.</p>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent('plu:open-account'))}
                >
                  sign in
                </button>
              </div>
            )}
            {library.status === 'loading' && (
              <p className="music-page__note music-page__note--loading">
                <img className="music-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                Loading…
              </p>
            )}
            {library.status === 'error' && <p className="music-page__note">Playlists did not load.</p>}
            {library.status === 'ready' && library.playlists.length === 0 && (
              <p className="music-page__note">No playlists yet.</p>
            )}

            {library.playlists.map((entry) => (
              <div
                key={entry.id}
                className={`music-page__playlist${selected?.id === entry.id ? ' is-active' : ''}`}
              >
                <button type="button" className="music-page__playlist-hit" onClick={() => pickPlaylist(entry.id)}>
                  <span className="music-page__playlist-name">{entry.name}</span>
                  <span className="music-page__playlist-count">
                    {entry.tracks.length === 1 ? '1 track' : `${entry.tracks.length} tracks`}
                  </span>
                </button>
                <button
                  type="button"
                  className="music-page__playlist-delete"
                  onClick={() => deletePlaylist(entry.id)}
                  aria-label={`Delete ${entry.name}`}
                >
                  <TrashIcon />
                </button>
              </div>
            ))}
          </div>
        </aside>

        <main className="music-page__main">
          {view === 'party' && inMusicParty && <MusicPartyView />}
          {view === 'browse' && (
            <>
              {catalogState === 'error' && (
                <p className="music-page__note">The music server is not answering right now.</p>
              )}
              {recentTracks.length > 0 && (
                <Shelf
                  title="recently played"
                  tracks={recentTracks.slice(0, 12)}
                  currentKey={currentKey}
                  onPlay={(list, index) => playList(list, index)}
                  loading={false}
                />
              )}
              <Shelf
                title="popular songs"
                tracks={popular}
                currentKey={currentKey}
                onPlay={(list, index) => playList(list, index)}
                loading={catalogState === 'loading'}
              />
              <TrackGrid
                title="new tracks"
                tracks={fresh}
                currentKey={currentKey}
                currentIndex={player.index}
                onPlay={(list, index) => playList(list, index)}
                onQueue={queueTrack}
                onSave={saveToPlaylist}
                playlistName={playlist?.name}
                added={added}
              />
              {MOODS.map((mood) => (
                <Shelf
                  key={mood.query}
                  title={mood.title}
                  tracks={moods[mood.query] ?? []}
                  currentKey={currentKey}
                  onPlay={(list, index) => playList(list, index)}
                  loading={moodsState === 'loading'}
                />
              ))}
            </>
          )}

          {view === 'search' && (
            <section className="music-page__section">
              <div className="music-page__section-head">
                <h2>{query.trim().length >= 2 ? `results for “${query.trim()}”` : 'search'}</h2>
              </div>
              {query.trim().length < 2 && (
                <p className="music-page__note">Type two letters or more in the bar above.</p>
              )}
              {searchState === 'loading' && (
                <p className="music-page__note music-page__note--loading">
                  <img className="music-page__spinner music-page__spinner--sm" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                  Searching…
                </p>
              )}
              {searchState === 'error' && <p className="music-page__note">Search is unavailable.</p>}
              {searchState === 'ready' && results.length === 0 && (
                <p className="music-page__note">No matches.</p>
              )}
              {results.length > 0 && (
                <div className="music-page__tracks">
                  {results.map((item, index) => {
                    const key = trackKey(item)
                    return (
                      <div key={`${key}-${index}`} className={`music-page__track${currentKey === key ? ' is-current' : ''}`}>
                        <button type="button" className="music-page__track-hit" onClick={() => playList(results, index)}>
                          <Art track={item} />
                          <span className="music-page__track-text">
                            <span className="music-page__track-title">{item.title}</span>
                            <span className="music-page__track-artist">{item.artist || 'Unknown artist'}</span>
                          </span>
                        </button>
                        <span className="music-page__track-time">{clock(item.duration)}</span>
                        {selected && (
                          <button
                            type="button"
                            className={`music-page__track-action${added === key ? ' is-done' : ''}`}
                            onClick={() => saveToPlaylist(item)}
                            aria-label={`Add ${item.title} to ${selected.name}`}
                            title={`Add to ${selected.name}`}
                          >
                            {added === key ? <CheckIcon /> : <PlusIcon />}
                          </button>
                        )}
                        <button
                          type="button"
                          className="music-page__track-action"
                          onClick={() => queueTrack(item)}
                          aria-label={`Add ${item.title} to queue`}
                          title="Add to queue"
                        >
                          <PlusIcon />
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          )}

          {view === 'library' && (
            <>
              {library.status === 'signed-out' && (
                <p className="music-page__note">Sign in to keep playlists on every device.</p>
              )}
              {library.playlists.length === 0 && library.status !== 'signed-out' && (
                <p className="music-page__note">No playlists yet. Make one in the side bar.</p>
              )}
              {recentTracks.length > 0 && (
                <section className="music-page__section">
                  <div className="music-page__section-head">
                    <h2>recently played</h2>
                    <button
                      type="button"
                      className="music-page__section-action music-page__section-action--ghost"
                      onClick={() => clearRecentTracks()}
                    >
                      clear
                    </button>
                  </div>
                  <div className="music-page__tracks">
                    {recentTracks.map((item, index) => {
                      const key = trackKey(item)
                      return (
                        <div
                          key={`${key}-${index}`}
                          className={`music-page__track${currentKey === key ? ' is-current' : ''}`}
                        >
                          <button
                            type="button"
                            className="music-page__track-hit"
                            onClick={() => playList(recentTracks, index)}
                          >
                            <Art track={item} />
                            <span className="music-page__track-text">
                              <span className="music-page__track-title">{item.title}</span>
                              <span className="music-page__track-artist">
                                {item.artist || 'Unknown artist'}
                              </span>
                            </span>
                          </button>
                          <span className="music-page__track-time">{clock(item.duration)}</span>
                          {selected && (
                            <button
                              type="button"
                              className={`music-page__track-action${added === key ? ' is-done' : ''}`}
                              onClick={() => saveToPlaylist(item)}
                              aria-label={`Add ${item.title} to ${selected.name}`}
                              title={`Add to ${selected.name}`}
                            >
                              {added === key ? <CheckIcon /> : <PlusIcon />}
                            </button>
                          )}
                          <button
                            type="button"
                            className="music-page__track-action"
                            onClick={() => queueTrack(item)}
                            aria-label={`Add ${item.title} to queue`}
                            title="Add to queue"
                          >
                            <PlusIcon />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}
              {library.playlists.map((entry) => (
                <section className="music-page__section" key={entry.id}>
                  <div className="music-page__section-head">
                    <h2>{entry.name}</h2>
                    <button
                      type="button"
                      className="music-page__section-action"
                      onClick={() => {
                        setActivePlaylist(entry.id)
                        if (entry.tracks.length) playList(entry.tracks)
                      }}
                      disabled={entry.tracks.length === 0}
                    >
                      play
                    </button>
                  </div>
                  {entry.tracks.length === 0 ? (
                    <p className="music-page__note">Empty. Add songs with the plus button.</p>
                  ) : (
                    <div className="music-page__tracks">
                      {entry.tracks.map((item, index) => {
                        const key = trackKey(item)
                        return (
                          <div
                            key={`${key}-${index}`}
                            className={`music-page__track${selected?.id === entry.id && player.index === index && currentKey === key ? ' is-current' : ''}`}
                          >
                            <button type="button" className="music-page__track-hit" onClick={() => playList(entry.tracks, index)}>
                              <Art track={item} />
                              <span className="music-page__track-text">
                                <span className="music-page__track-title">{item.title}</span>
                                <span className="music-page__track-artist">{item.artist || 'Unknown artist'}</span>
                              </span>
                            </button>
                            <span className="music-page__track-time">{clock(item.duration)}</span>
                            <button
                              type="button"
                              className="music-page__track-action"
                              onClick={() => queueTrack(item)}
                              aria-label={`Add ${item.title} to queue`}
                              title="Add to queue"
                            >
                              <PlusIcon />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>
              ))}
            </>
          )}

          {radioMode && (
            <>
              {radioStatus === 'loading' && (
                <p className="music-page__note music-page__note--loading">
                  <img className="music-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                  Tuning the dial…
                </p>
              )}

              {radioStatus === 'error' && (
                <div className="music-page__radio-error">
                  <p className="music-page__note">RAPI did not answer with a catalogue.</p>
                  <button type="button" className="music-page__section-action" onClick={() => setRadioAttempt((value) => value + 1)}>
                    retry
                  </button>
                </div>
              )}

              {radioStatus === 'ready' && radioShelves.length === 0 && (
                <p className="music-page__note">No stations match that.</p>
              )}

              {radioStatus === 'ready' &&
                radioShelves.map((shelf) => (
                  <section className="music-page__section" key={shelf.genre}>
                    <div className="music-page__section-head">
                      <h2>{shelf.genre}</h2>
                      <span className="music-page__radio-count">{shelf.items.length}</span>
                    </div>
                    <div className="music-page__radio-cards">
                      {shelf.items.map((channel) => (
                        <button
                          key={channel.id}
                          type="button"
                          className={`music-page__radio-card${radioSelected?.id === channel.id ? ' is-current' : ''}`}
                          onClick={() => playChannel(channel, radioBase)}
                          title={`Play ${channel.name}`}
                        >
                          <span className="music-page__radio-art">
                            {channel.image ? (
                              <img src={channel.image} alt="" loading="lazy" draggable={false} />
                            ) : (
                              <RadioIcon />
                            )}
                          </span>
                          <span className="music-page__radio-name">{channel.name}</span>
                          <span className="music-page__radio-genre">{channel.genre}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
            </>
          )}
        </main>
      </div>

      {lyricsOpen && (
        <div className="music-page__lyrics">
          <div className="music-page__lyrics-head">
            <h2>lyrics</h2>
            <button type="button" onClick={() => setLyricsOpen(false)} aria-label="Close lyrics">
              <CloseIcon />
            </button>
          </div>
          {!track && <p className="music-page__note">Play a song to read its lyrics.</p>}
          {track && lyricsState === 'loading' && (
            <p className="music-page__note music-page__note--loading">
              <img className="music-page__spinner music-page__spinner--sm" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
              Fetching lyrics…
            </p>
          )}
          {track && lyricsState === 'error' && <p className="music-page__note">No lyrics found for this track.</p>}
          {track && lyricsState === 'ready' && lyrics && lyrics.synced.length > 0 && (
            <KaraokeLyrics lines={lyrics.synced} position={player.position} playing={playing} onSeek={onSeekTo} />
          )}
          {track && lyricsState === 'ready' && lyrics && lyrics.synced.length === 0 && lyrics.plain && (
            <p className="music-page__lyrics-body">{lyrics.plain}</p>
          )}
        </div>
      )}

      {full && (
        <div className="music-page__full" role="dialog" aria-label="Now playing">
          <button
            type="button"
            className="music-page__full-close"
            onClick={() => setFull(false)}
            aria-label="Close full player"
          >
            <CloseIcon />
          </button>

          <div className="music-page__full-art">
            {artUrl(track?.artwork) ? (
              <img src={artUrl(track?.artwork) ?? ''} alt="" draggable={false} />
            ) : (
              <span className="music-page__full-mark" aria-hidden="true">
                <NoteIcon />
              </span>
            )}
          </div>

          <div className="music-page__full-controls">
            <div className="music-page__full-text">
              <h2>{track?.title ?? 'Nothing playing'}</h2>
              <p>
                {track
                  ? [track.artist, track.album].filter(Boolean).join(' · ') || 'Unknown artist'
                  : 'Pick a song to start.'}
              </p>
            </div>
            <div className="music-page__scrub">
              <span>{clock(player.position)}</span>
              <input
                type="range"
                min={0}
                max={Math.max(1, Math.floor(player.duration))}
                step={1}
                value={scrubValue}
                onChange={(event) => onScrubChange(Number(event.target.value))}
                style={{ '--fill': progress } as CSSProperties}
                aria-label="Seek"
                disabled={!track || !partyControls}
                title={!partyControls ? 'Only the host can control playback' : undefined}
              />
              <span>{clock(player.duration)}</span>
            </div>
            <div className="music-page__bar-controls">
              <button
                type="button"
                className={`music-page__control${player.shuffle ? ' is-on' : ''}`}
                onClick={onShuffle}
                aria-label="Shuffle"
                aria-pressed={player.shuffle}
                disabled={!partyControls}
                title={!partyControls ? 'Only the host can control playback' : undefined}
              >
                <ShuffleIcon />
              </button>
              <button type="button" className="music-page__control" onClick={onPrev} aria-label="Previous track" disabled={!partyControls}>
                <PrevIcon />
              </button>
              <button
                type="button"
                className={`music-page__play${musicLoading ? ' is-loading' : ''}`}
                onClick={onToggle}
                aria-label={musicLoading ? 'Loading track' : playing ? 'Pause' : 'Play'}
                disabled={!track || !partyControls}
                title={!partyControls ? 'Only the host can control playback' : undefined}
              >
                {musicLoading ? <img className="music-page__spinner music-page__spinner--sm" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} /> : playing ? <PauseIcon /> : <PlayIcon />}
              </button>
              <button type="button" className="music-page__control" onClick={onNext} aria-label="Next track" disabled={!partyControls}>
                <NextIcon />
              </button>
              <button
                type="button"
                className={`music-page__control${player.repeat !== 'off' ? ' is-on' : ''}`}
                onClick={onRepeat}
                aria-label={`Repeat ${player.repeat}`}
                aria-pressed={player.repeat !== 'off'}
                disabled={!partyControls}
                title={!partyControls ? 'Only the host can control playback' : undefined}
              >
                <RepeatIcon one={player.repeat === 'one'} />
              </button>
            </div>
          </div>

          <div className="music-page__full-lyrics">
            {!track && <p className="music-page__note">Play a song to read its lyrics.</p>}
            {track && lyricsState === 'loading' && (
            <p className="music-page__note music-page__note--loading">
              <img className="music-page__spinner music-page__spinner--sm" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
              Fetching lyrics…
            </p>
          )}
            {track && lyricsState === 'error' && <p className="music-page__note">No lyrics found for this track.</p>}
            {track && lyricsState === 'ready' && lyrics && lyrics.synced.length > 0 && (
              <KaraokeLyrics lines={lyrics.synced} position={player.position} playing={playing} onSeek={onSeekTo} />
            )}
            {track && lyricsState === 'ready' && lyrics && lyrics.synced.length === 0 && lyrics.plain && (
              <p className="music-page__lyrics-body">{lyrics.plain}</p>
            )}
          </div>
        </div>
      )}

      {radioMode ? (
        <footer className="music-page__bar">
          <div className="music-page__now music-page__radio-now">
            <span className="music-page__art">
              {radioSelected?.image ? (
                <img src={radioSelected.image} alt="" draggable={false} />
              ) : (
                <RadioIcon />
              )}
            </span>
            <span className="music-page__now-text">
              <span className="music-page__now-title">
                {radioSelected ? radioSelected.name : 'Nothing playing'}
              </span>
              <span className="music-page__now-artist">{radioTrackLine}</span>
            </span>
          </div>

          <div className="music-page__bar-center">
            <div className="music-page__bar-controls">
              <button
                type="button"
                className={`music-page__play${radioLoading ? ' is-loading' : ''}`}
                onClick={() => radioSelected && playChannel(radioSelected, radioBase)}
                disabled={!radioSelected}
                aria-label={radioLoading ? 'Loading radio' : radioPlaying ? 'Pause radio' : 'Play radio'}
              >
                {radioLoading ? <img className="music-page__spinner music-page__spinner--sm" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} /> : radioPlaying ? <PauseIcon /> : <PlayIcon />}
              </button>
            </div>
            <span className={`music-page__radio-live${radioPlaying ? ' is-live' : ''}`}>
              {radioLoading ? 'loading' : radioPlaying ? 'live' : radioSelected ? 'paused' : 'idle'}
            </span>
          </div>

          <div className="music-page__bar-side">
            <ListenPartyButton media="radio" />
            <button
              type="button"
              className="music-page__control"
              onClick={toggleRadioMute}
              aria-label={radioPlayer.muted ? 'Unmute' : 'Mute'}
              aria-pressed={radioPlayer.muted}
            >
              <SpeakerIcon muted={radioPlayer.muted} volume={radioPlayer.volume} />
            </button>
            <WakeSlider
              className="music-page__volume"
              value={Math.round(radioPlayer.volume * 100)}
              min={0}
              max={100}
              step={1}
              bars={18}
              height={22}
              restHeight={4}
              gap={3}
              ariaLabel="Volume"
              onChange={(next) => setRadioVolume(next / 100)}
            />
          </div>
        </footer>
      ) : (
      <footer className="music-page__bar">
        <button type="button" className="music-page__now" onClick={() => setFull(true)} aria-label="Open full player">
          <Art track={track} />
          <span className="music-page__now-text">
            <span className="music-page__now-title">{track?.title ?? 'Nothing playing'}</span>
            <span className="music-page__now-artist">
              {track
                ? [track.artist, track.album].filter(Boolean).join(' · ') || 'Unknown artist'
                : 'Pick a song to start.'}
            </span>
          </span>
        </button>

        <div className="music-page__bar-center">
          <div className="music-page__bar-controls">
            <button
              type="button"
              className={`music-page__control${player.shuffle ? ' is-on' : ''}`}
              onClick={onShuffle}
              aria-label="Shuffle"
              aria-pressed={player.shuffle}
              disabled={!partyControls}
              title={!partyControls ? 'Only the host can control playback' : undefined}
            >
              <ShuffleIcon />
            </button>
            <button type="button" className="music-page__control" onClick={onPrev} aria-label="Previous track" disabled={!partyControls}>
              <PrevIcon />
            </button>
            <button
              type="button"
              className={`music-page__play${musicLoading ? ' is-loading' : ''}`}
              onClick={onToggle}
              aria-label={musicLoading ? 'Loading track' : playing ? 'Pause' : 'Play'}
              disabled={!track || !partyControls}
              title={!partyControls ? 'Only the host can control playback' : undefined}
            >
              {musicLoading ? <img className="music-page__spinner music-page__spinner--sm" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} /> : playing ? <PauseIcon /> : <PlayIcon />}
            </button>
            <button type="button" className="music-page__control" onClick={onNext} aria-label="Next track" disabled={!partyControls}>
              <NextIcon />
            </button>
            <button
              type="button"
              className={`music-page__control${player.repeat !== 'off' ? ' is-on' : ''}`}
              onClick={onRepeat}
              aria-label={`Repeat ${player.repeat}`}
              aria-pressed={player.repeat !== 'off'}
              disabled={!partyControls}
              title={!partyControls ? 'Only the host can control playback' : undefined}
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
              value={scrubValue}
              onChange={(event) => onScrubChange(Number(event.target.value))}
              style={{ '--fill': progress } as CSSProperties}
              aria-label="Seek"
              disabled={!track || !partyControls}
              title={!partyControls ? 'Only the host can control playback' : undefined}
            />
            <span>{clock(player.duration)}</span>
          </div>
        </div>

        <div className="music-page__bar-side">
          <ListenPartyButton media="music" />
          <button
            type="button"
            className={`music-page__control${lyricsOpen ? ' is-on' : ''}`}
            onClick={() => setLyricsOpen((open) => !open)}
            aria-label="Lyrics"
            aria-pressed={lyricsOpen}
          >
            <LyricsIcon />
          </button>
          <button
            type="button"
            className="music-page__control"
            onClick={toggleMusicMute}
            aria-label={player.muted ? 'Unmute' : 'Mute'}
            aria-pressed={player.muted}
          >
            <SpeakerIcon muted={player.muted} volume={player.volume} />
          </button>
          <WakeSlider
            className="music-page__volume"
            value={Math.round(player.volume * 100)}
            min={0}
            max={100}
            step={1}
            bars={18}
            height={22}
            restHeight={4}
            gap={3}
            ariaLabel="Volume"
            onChange={(next) => setMusicVolume(next / 100)}
          />
        </div>
      </footer>
      )}
    </div>
  )
}
