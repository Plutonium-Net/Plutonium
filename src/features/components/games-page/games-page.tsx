import { useEffect, useMemo, useRef, useState } from 'react'
import AdGate from '@/features/components/ad-gate/ad-gate'
import ClipButton from '@/features/components/clip-button/clip-button'
import GamePlayer from '@/features/components/game-player/game-player'
import CloudGamingPage from '@/features/components/cloud-gaming-page/cloud-gaming-page'
import PlayablesPage from '@/features/components/playables-page/playables-page'
import PartyGamesPage from '@/features/components/party-games-page/party-games-page'
import GameTile from '@/features/components/games-page/game-tile'
import { imageUrl, loadGames, searchGames, type Game } from '@/features/lib/games'
import { bootLumin, luminImage, luminPlayUrl, luminSearch, type LuminGame } from '@/features/lib/lumin'
import { EXTERNAL_SOURCES, isExternalSource, loadExternalGames, type ExternalSourceId } from '@/features/lib/external-games'
import { SPECIALTY_GAMES, type SpecialtyGame } from '@/features/lib/specialty-games'
import { pinGame } from '@/features/lib/pins'
import { usePins } from '@/features/hooks/use-pins'
import { usePresenceActivity } from '@/features/hooks/use-presence-activity'
import { useHideCursor } from '@/lib/custom-cursor'
import type { PresenceActivityInput } from '@/features/lib/presence/types'
import './games-page.css'

export type GameSection = 'specialty' | 'browser' | 'cloud' | 'playables' | 'multiplayer'

function gameCount(count: number) {
  return `${count} ${count === 1 ? 'game' : 'games'}`
}

const SECTIONS: { id: GameSection; label: string }[] = [
  { id: 'browser', label: 'HTML Browser' },
  { id: 'specialty', label: 'Specialty' },
  { id: 'cloud', label: 'Cloud' },
  { id: 'playables', label: 'Playables' },
  { id: 'multiplayer', label: 'Multiplayer' },
]

type Props = {
  query?: string
  launchId?: string
  initialSection?: GameSection
}

type Source = 'pgcdn' | 'lumin' | ExternalSourceId

const LAZY_BATCH = 50

export default function GamesPage({ query = '', launchId = '', initialSection = 'browser' }: Props) {
  const [section, setSection] = useState<GameSection>(initialSection)
  const [games, setGames] = useState<Game[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'empty'>('loading')
  const [search, setSearch] = useState(query)
  const [playing, setPlaying] = useState<Game | null>(null)
  const [gate, setGate] = useState<{ label: string; start: () => void } | null>(null)
  const [toast, setToast] = useState('')
  const [source, setSource] = useState<Source>('pgcdn')
  const [infoOpen, setInfoOpen] = useState(false)
  const pinned = usePins()
  const pinnedIds = useMemo(() => new Set(pinned.map((pin) => pin.id)), [pinned])
  const [cloudCount, setCloudCount] = useState(-1)
  const [playableCount, setPlayableCount] = useState(0)
  const [partyCount, setPartyCount] = useState(-1)

  const [luminState, setLuminState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [luminError, setLuminError] = useState('')
  const [luminGames, setLuminGames] = useState<LuminGame[]>([])
  const [luminTotal, setLuminTotal] = useState(0)
  const [luminPages, setLuminPages] = useState(1)
  const [luminPage, setLuminPage] = useState(1)
  const [luminBusy, setLuminBusy] = useState(false)
  const [luminQuery, setLuminQuery] = useState('')
  const [luminPlay, setLuminPlay] = useState<{ game: LuminGame; url: string | null; error: string } | null>(null)
  useHideCursor(Boolean(playing || luminPlay), 'games')
  const [externalState, setExternalState] = useState<'idle' | 'loading' | 'ready' | 'empty'>('idle')
  const [externalGames, setExternalGames] = useState<Game[]>([])
  const [visibleCount, setVisibleCount] = useState(LAZY_BATCH)
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setSearch(query)
  }, [query])

  useEffect(() => {
    setSection(initialSection)
  }, [initialSection])

  useEffect(() => {
    let alive = true
    void loadGames().then((list) => {
      if (!alive) return
      setGames(list)
      setState(list.length ? 'ready' : 'empty')
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!isExternalSource(source)) return
    let alive = true
    setExternalState('loading')
    setExternalGames([])
    void loadExternalGames(source).then((list) => {
      if (!alive) return
      setExternalGames(list)
      setExternalState(list.length ? 'ready' : 'empty')
    })
    return () => {
      alive = false
    }
  }, [source])

  useEffect(() => {
    if (!launchId || !games.length) return
    const game = games.find((item) => item.id === launchId)
    if (game) {
      setSection('browser')
      setGate({ label: game.name, start: () => setPlaying(game) })
    }
  }, [launchId, games])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(''), 3200)
    return () => window.clearTimeout(id)
  }, [toast])

  function pin(game: Game) {
    if (pinnedIds.has(game.id)) return
    setToast(pinGame(game) ? `Pinned “${game.name}”` : 'Pins are full. Unpin one from the home row first.')
  }

  useEffect(() => {
    if (source !== 'lumin' || luminState !== 'idle') return
    setLuminState('loading')
    setLuminError('')
    bootLumin(document.querySelector('#lumin-container'))
      .then(() => luminSearch('', 1))
      .then((page) => {
        setLuminGames(page.games)
        setLuminTotal(page.total)
        setLuminPages(page.pages)
        setLuminPage(page.page)
        setLuminState('ready')
      })
      .catch((err: unknown) => {
        setLuminError(err instanceof Error ? err.message : 'The Lumin SDK failed to start')
        setLuminState('error')
      })
  }, [source, luminState])

  useEffect(() => {
    if (source !== 'lumin' || luminState !== 'ready') return
    const needle = search.trim()
    if (needle === luminQuery) return
    const timer = window.setTimeout(() => {
      setLuminBusy(true)
      luminSearch(needle, 1)
        .then((page) => {
          setLuminGames(page.games)
          setLuminTotal(page.total)
          setLuminPages(page.pages)
          setLuminPage(page.page)
          setLuminQuery(needle)
        })
        .catch(() => setToast('LuminSDK could not search right now'))
        .finally(() => setLuminBusy(false))
    }, 260)
    return () => window.clearTimeout(timer)
  }, [search, source, luminState, luminQuery])

  function moreLumin() {
    if (luminBusy || luminPage >= luminPages) return
    setLuminBusy(true)
    luminSearch(luminQuery, luminPage + 1)
      .then((page) => {
        setLuminGames((current) => [...current, ...page.games])
        setLuminPage(page.page)
        setLuminPages(page.pages)
      })
      .catch(() => setToast('LuminSDK could not load more games'))
      .finally(() => setLuminBusy(false))
  }

  function playLumin(game: LuminGame) {
    setLuminPlay({ game, url: null, error: '' })
    luminPlayUrl(game.id)
      .then((url) => setLuminPlay((current) => (current && current.game.id === game.id ? { ...current, url } : current)))
      .catch((err: unknown) =>
        setLuminPlay((current) =>
          current && current.game.id === game.id
            ? { ...current, error: err instanceof Error ? err.message : 'LuminSDK could not open this game' }
            : current,
        ),
      )
  }

  function openSpecialty(game: SpecialtyGame) {
    window.dispatchEvent(new CustomEvent('plu:navigate', { detail: `pluto://specialty#${game.id}` }))
  }

  const specialtyResults = useMemo(() => {
    const needle = search.trim().toLowerCase()
    if (!needle) return SPECIALTY_GAMES
    return SPECIALTY_GAMES.filter((game) => `${game.name} ${game.id}`.toLowerCase().includes(needle))
  }, [search])

  const results = useMemo(() => {
    const list = isExternalSource(source) ? externalGames : games
    return searchGames(list, source === 'lumin' ? '' : search)
  }, [games, externalGames, search, source])

  const visibleResults = results.slice(0, visibleCount)
  const hasMoreResults = visibleCount < results.length

  useEffect(() => {
    setVisibleCount(LAZY_BATCH)
  }, [search, source])

  useEffect(() => {
    if (section !== 'browser' || !hasMoreResults) return
    const sentinel = sentinelRef.current
    if (!sentinel) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        setVisibleCount((count) => Math.min(results.length, count + LAZY_BATCH))
      },
      { root: scrollRef.current, rootMargin: '300px 0px' },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [section, source, search, hasMoreResults, results.length, visibleCount])

  const presenceActivity: PresenceActivityInput | null = luminPlay
    ? luminPlay.error
      ? null
      : { kind: 'html-game', id: luminPlay.game.id, title: luminPlay.game.name, source: 'lumin' }
    : playing
      ? { kind: 'html-game', id: playing.id, title: playing.name, source: 'pgcdn' }
      : null
  usePresenceActivity(presenceActivity)

  if (gate) {
    return (
      <div className="games-page">
        <AdGate
          kind="game"
          label={gate.label}
          onDone={() => {
            const start = gate.start
            setGate(null)
            start()
          }}
        />
      </div>
    )
  }

  if (luminPlay) {
    return (
      <div className="games-page">
        <LuminPlayer
          game={luminPlay.game}
          url={luminPlay.url}
          error={luminPlay.error}
          onBack={() => setLuminPlay(null)}
        />
      </div>
    )
  }

  if (playing) {
    return (
      <GamePlayer
        game={playing}
        pinned={pinnedIds.has(playing.id)}
        onPin={() => pin(playing)}
        onBack={() => setPlaying(null)}
      />
    )
  }

  const meta =
    section === 'specialty'
      ? search.trim()
        ? `${specialtyResults.length} of ${gameCount(SPECIALTY_GAMES.length)}`
        : gameCount(SPECIALTY_GAMES.length)
      : section === 'browser'
        ? source === 'lumin'
          ? luminState === 'error'
            ? 'unavailable'
            : luminState === 'ready'
              ? `${luminGames.length} of ${luminTotal} games`
              : 'loading…'
          : isExternalSource(source)
            ? externalState === 'ready'
              ? search.trim()
                ? `${results.length} of ${gameCount(externalGames.length)}`
                : gameCount(externalGames.length)
              : externalState === 'empty'
                ? 'unavailable'
                : 'loading…'
            : state === 'ready'
              ? search.trim()
                ? `${results.length} of ${gameCount(games.length)}`
                : gameCount(games.length)
              : 'loading…'
        : section === 'cloud'
          ? cloudCount < 0
            ? 'loading…'
            : gameCount(cloudCount)
          : section === 'multiplayer'
            ? partyCount < 0
              ? 'loading…'
              : gameCount(partyCount)
            : gameCount(playableCount)

  return (
    <div className="games-page">
      <div ref={scrollRef} className="games-page__scroll">
        <div className="games-page__inner">
          <header className="games-page__head">
            <label className="games-page__search">
              <svg className="games-page__search-icon" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" />
                <path d="m16 16 4 4" />
              </svg>
              <input
                className="games-page__search-input"
                type="search"
                aria-label="Search games"
                placeholder="search games…"
                autoComplete="off"
                spellCheck={false}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>

            <div className="games-page__titlebar">
              <div className="games-page__heading">
                <h1 className="games-page__title">games</h1>
                <p className="games-page__meta">{meta}</p>
              </div>

              <div className="games-page__sections" role="tablist" aria-label="Game sections">
                {SECTIONS.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    role="tab"
                    aria-selected={section === entry.id}
                    className={`games-page__section${section === entry.id ? ' is-active' : ''}`}
                    onClick={() => setSection(entry.id)}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
            </div>
          </header>

          {section === 'specialty' && (
            <>
              {specialtyResults.length ? (
                <div className="game-tile-grid">
                  {specialtyResults.map((game, index) => {
                    const ready = Boolean(game.client || game.url)
                    return (
                      <GameTile
                        key={game.id}
                        name={game.name}
                        image={game.cover}
                        meta={ready ? undefined : 'Link coming soon'}
                        index={index}
                        onClick={ready ? () => openSpecialty(game) : undefined}
                      />
                    )
                  })}
                </div>
              ) : (
                <p className="games-page__note">No specialty games match “{search.trim()}”.</p>
              )}
            </>
          )}

          {section === 'browser' && (
            <>
              <div className="games-page__section-bar">
                <div className="games-page__tabs" role="tablist" aria-label="Browser game source">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={source === 'pgcdn'}
                    className={`games-page__tab${source === 'pgcdn' ? ' is-active' : ''}`}
                    onClick={() => setSource('pgcdn')}
                  >
                    Curated Browser
                    <span
                      className={`games-page__tab-info${infoOpen ? ' is-open' : ''}`}
                      role="button"
                      tabIndex={0}
                      aria-label="About Curated Browser"
                      aria-expanded={infoOpen}
                      title="About Curated Browser"
                      onClick={(event) => {
                        event.stopPropagation()
                        setSource('pgcdn')
                        setInfoOpen((open) => !open)
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter' && event.key !== ' ') return
                        event.preventDefault()
                        event.stopPropagation()
                        setSource('pgcdn')
                        setInfoOpen((open) => !open)
                      }}
                    >
                      <svg viewBox="0 0 512 512" aria-hidden="true">
                        <path d="M256 512A256 256 0 1 0 256 0a256 256 0 1 0 0 512zM216 336l24 0 0-64-24 0c-13.3 0-24-10.7-24-24s10.7-24 24-24l48 0c13.3 0 24 10.7 24 24l0 88 8 0c13.3 0 24 10.7 24 24s-10.7 24-24 24l-80 0c-13.3 0-24-10.7-24-24s10.7-24 24-24zM256 160a32 32 0 1 1 0 64 32 32 0 1 1 0-64z" />
                      </svg>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={source === 'lumin'}
                    className={`games-page__tab${source === 'lumin' ? ' is-active' : ''}`}
                    onClick={() => {
                      setSource('lumin')
                      setInfoOpen(false)
                    }}
                  >
                    LuminSDK
                  </button>
                  {EXTERNAL_SOURCES.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      role="tab"
                      aria-selected={source === entry.id}
                      className={`games-page__tab${source === entry.id ? ' is-active' : ''}`}
                      onClick={() => {
                        setSource(entry.id)
                        setInfoOpen(false)
                      }}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
                {source === 'pgcdn' && infoOpen && (
                  <div className="games-page__info">
                    <p className="games-page__info-note" role="status">
                      Curated Browser is a set of games picked and checked by Plutonium. Each game syncs its
                      saves and progress to your account in the cloud, so you can pick up on any device.
                    </p>
                  </div>
                )}
                {source !== 'pgcdn' && (
                  <div className="games-page__info">
                    <p className="games-page__info-note" role="status">
                      Some games in this section may not work, as we do not control or edit them.
                    </p>
                  </div>
                )}
              </div>

              <div id="lumin-container" className="games-page__lumin" aria-hidden="true" />

              {source === 'lumin' ? (
                luminState === 'error' ? (
                  <div className="games-page__note games-page__note--lumin">
                    <p>LuminSDK could not start: {luminError}</p>
                    <button type="button" className="games-page__retry" onClick={() => setLuminState('idle')}>
                      Try again
                    </button>
                  </div>
                ) : luminState !== 'ready' ? (
                  <p className="games-page__note games-page__note--loading">
                    <img className="games-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                    Starting LuminSDK…
                  </p>
                ) : luminGames.length === 0 ? (
                  <p className="games-page__note">No LuminSDK games match “{search.trim()}”.</p>
                ) : (
                  <>
                    <div className="game-tile-grid">
                      {luminGames.map((game, index) => (
                        <LuminCover
                          key={game.id}
                          game={game}
                          index={index}
                          onClick={() => setGate({ label: game.name, start: () => playLumin(game) })}
                        />
                      ))}
                    </div>
                    {luminPage < luminPages && (
                      <div className="games-page__more">
                        <button type="button" className="games-page__retry" onClick={moreLumin} disabled={luminBusy}>
                          {luminBusy && (
                            <img
                              className="games-page__spinner games-page__spinner--sm"
                              src="/spinner.svg"
                              alt=""
                              aria-hidden="true"
                              draggable={false}
                            />
                          )}
                          {luminBusy ? 'Loading…' : 'Load more'}
                        </button>
                      </div>
                    )}
                  </>
                )
              ) : isExternalSource(source) ? (
                externalState === 'loading' || externalState === 'idle' ? (
                  <p className="games-page__note games-page__note--loading">
                    <img className="games-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                    Loading {EXTERNAL_SOURCES.find((entry) => entry.id === source)?.label}…
                  </p>
                ) : externalState === 'empty' ? (
                  <p className="games-page__note">The catalog could not be reached. Try again in a moment.</p>
                ) : results.length === 0 ? (
                  <p className="games-page__note">No games match “{search.trim()}”.</p>
                ) : (
                  <>
                    <div className="game-tile-grid">
                      {visibleResults.map((game, index) => (
                        <GCDNCover
                          key={game.id}
                          game={game}
                          index={index}
                          onClick={() => setGate({ label: game.name, start: () => setPlaying(game) })}
                        />
                      ))}
                    </div>
                    {hasMoreResults && <div ref={sentinelRef} className="games-page__sentinel" aria-hidden="true" />}
                  </>
                )
              ) : state === 'empty' ? (
                <p className="games-page__note">The catalog could not be reached. Try again in a moment.</p>
              ) : results.length === 0 ? (
                <p className="games-page__note">No games match “{search.trim()}”.</p>
              ) : (
                <>
                  <div className="game-tile-grid">
                    {visibleResults.map((game, index) => (
                      <GCDNCover
                        key={game.id}
                        game={game}
                        index={index}
                        onClick={() => setGate({ label: game.name, start: () => setPlaying(game) })}
                      />
                    ))}
                  </div>
                  {hasMoreResults && <div ref={sentinelRef} className="games-page__sentinel" aria-hidden="true" />}
                </>
              )}
            </>
          )}

          {section === 'cloud' && (
            <CloudGamingPage embedded searchQuery={search} onCount={setCloudCount} />
          )}

          {section === 'playables' && (
            <PlayablesPage embedded query={search} launchId={launchId} onCount={setPlayableCount} />
          )}

          {section === 'multiplayer' && (
            <PartyGamesPage embedded query={search} onCount={setPartyCount} />
          )}
        </div>
      </div>

      {toast && <div className="games-page__toast">{toast}</div>}
    </div>
  )
}

function GCDNCover({ game, index, onClick }: { game: Game; index: number; onClick: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const src = imageUrl(game)

  useEffect(() => {
    if (!src) return
    let alive = true
    let objectUrl: string | null = null
    fetch(src)
      .then((response) => (response.ok ? response.blob() : null))
      .then((blob) => {
        if (!alive || !blob) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      })
      .catch(() => {})
    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [src])

  return <GameTile name={game.name} image={url || undefined} index={index} onClick={onClick} />
}

function LuminCover({ game, index, onClick }: { game: LuminGame; index: number; onClick: () => void }) {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setUrl(null)
    void luminImage(game.image_token).then((next) => {
      if (alive && next) setUrl(next)
    })
    return () => {
      alive = false
    }
  }, [game.image_token])

  return <GameTile name={game.name} image={url || undefined} index={index} onClick={onClick} />
}

function LuminPlayer({
  game,
  url,
  error,
  onBack,
}: {
  game: LuminGame
  url: string | null
  error: string
  onBack: () => void
}) {
  const frameRef = useRef<HTMLIFrameElement>(null)

  function fullscreen() {
    void frameRef.current?.requestFullscreen?.().catch(() => {})
  }

  return (
    <div className="games-page__player">
      <div className="games-page__bar">
        <button type="button" className="games-page__back" onClick={onBack}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          All games
        </button>
        <span className="games-page__now">{game.name}</span>
        <ClipButton variant="pill" target={() => frameRef.current} label={() => game.name} source="game" />
        <button type="button" className="games-page__action games-page__full" onClick={fullscreen}>
          Fullscreen
        </button>
      </div>
      {error ? (
        <p className="games-page__note">{error}</p>
      ) : url ? (
        <iframe
          ref={frameRef}
          className="games-page__frame"
          src={url}
          title={game.name}
          allow="autoplay; fullscreen; gamepad; pointer-lock"
        />
      ) : (
        <p className="games-page__note">Opening {game.name}…</p>
      )}
    </div>
  )
}
