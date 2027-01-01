import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import AdGate from '@/features/components/ad-gate/ad-gate'
import GameTile from '@/features/components/games-page/game-tile'
import {
  CG_REGIONS,
  fetchCatalog,
  fetchGenres,
  gameArt,
  probeHealth,
  type CgGame,
  type CgGenre,
  type CgHealth,
  type CgRegion,
} from '@/features/lib/cgapi'
import { usePresenceActivity } from '@/features/hooks/use-presence-activity'
import { getPref, setPref } from '@/lib/prefs'
import { useHideCursor } from '@/lib/custom-cursor'
import CloudPlayer from './cloud-player'
import './cloud-gaming-page.css'

const REGION_KEY = 'cgRegion'
const BATCH = 60
const COLLAPSED_GENRES = 8

function savedRegion(): CgRegion {
  const id = getPref<string>(REGION_KEY)
  return CG_REGIONS.find((region) => region.id === id) ?? CG_REGIONS[0]
}

function playersLabel(game: CgGame) {
  const min = game.min_players ?? 1
  const max = game.max_players ?? min
  if (max <= 1) return '1 player'
  return `${min}–${max} players`
}

export default function CloudGamingPage({
  initialQuery = '',
  embedded = false,
  searchQuery,
  onCount,
}: {
  initialQuery?: string
  embedded?: boolean
  searchQuery?: string
  onCount?: (count: number) => void
}) {
  const [region, setRegion] = useState<CgRegion>(savedRegion)
  const [health, setHealth] = useState<Record<string, CgHealth>>({})
  const [games, setGames] = useState<CgGame[]>([])
  const [genres, setGenres] = useState<CgGenre[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [reload, setReload] = useState(0)
  const [genre, setGenre] = useState('All')
  const [catsOpen, setCatsOpen] = useState(false)
  const [query, setQuery] = useState(initialQuery)
  const [limit, setLimit] = useState(BATCH)
  const [openGame, setOpenGame] = useState<CgGame | null>(null)
  const [playingGame, setPlayingGame] = useState<CgGame | null>(null)
  const [gate, setGate] = useState<CgGame | null>(null)
  const [cloudPlaying, setCloudPlaying] = useState(false)
  useHideCursor(Boolean(playingGame), 'cloud-gaming')
  const [menuOpen, setMenuOpen] = useState(false)
  const autoRegion = useRef(!CG_REGIONS.some((entry) => entry.id === getPref<string>(REGION_KEY)))
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const pickerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setQuery(initialQuery)
  }, [initialQuery])

  useEffect(() => {
    if (embedded && searchQuery !== undefined) setQuery(searchQuery)
  }, [embedded, searchQuery])

  usePresenceActivity(
    playingGame && cloudPlaying
      ? { kind: 'cloud-game', id: playingGame.game_id, title: playingGame.title, region: region.name }
      : null,
  )

  useEffect(() => {
    setCloudPlaying(false)
  }, [playingGame?.game_id])

  useEffect(() => {
    let alive = true
    const controllers = new Set<AbortController>()

    function probe() {
      for (const entry of CG_REGIONS) {
        const controller = new AbortController()
        controllers.add(controller)
        void probeHealth(entry, controller.signal).then((result) => {
          controllers.delete(controller)
          if (alive) setHealth((current) => ({ ...current, [entry.id]: result }))
        })
      }
    }

    probe()
    const timer = window.setInterval(probe, 30_000)
    return () => {
      alive = false
      window.clearInterval(timer)
      controllers.forEach((controller) => controller.abort())
    }
  }, [])

  useEffect(() => {
    if (!autoRegion.current) return
    if (CG_REGIONS.some((entry) => !health[entry.id])) return
    const fastest = CG_REGIONS.filter((entry) => health[entry.id]?.state === 'up').sort(
      (a, b) => (health[a.id]?.ms ?? Infinity) - (health[b.id]?.ms ?? Infinity),
    )[0]
    autoRegion.current = false
    if (fastest && fastest.id !== region.id) setRegion(fastest)
  }, [health, region.id])

  useEffect(() => {
    const controller = new AbortController()
    setStatus('loading')
    setGames([])
    setGenres([])
    setGenre('All')
    setCatsOpen(false)
    setLimit(BATCH)
    void Promise.all([fetchCatalog(region, controller.signal), fetchGenres(region, controller.signal)])
      .then(([catalog, genreList]) => {
        if (controller.signal.aborted) return
        setGames(catalog)
        setGenres(genreList)
        setStatus('ready')
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error')
      })
    return () => controller.abort()
  }, [region.id, reload])

  useEffect(() => {
    setLimit(BATCH)
  }, [genre, query])

  useEffect(() => {
    if (!openGame) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !playingGame && !gate) setOpenGame(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openGame, playingGame, gate])

  useEffect(() => {
    if (!menuOpen) return
    function onPointerDown(event: PointerEvent) {
      if (!pickerRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return games.filter((game) => {
      if (genre !== 'All' && !(game.genres || []).some((entry) => entry.id === genre)) return false
      if (!needle) return true
      const haystack = `${game.title} ${(game.genres || []).map((entry) => entry.name).join(' ')}`.toLowerCase()
      return haystack.includes(needle)
    })
  }, [games, genre, query])

  const shown = visible.slice(0, limit)

  useEffect(() => {
    onCount?.(status === 'ready' ? visible.length : -1)
  }, [onCount, status, visible.length])

  useEffect(() => {
    if (status !== 'ready' || shown.length >= visible.length) return
    const node = sentinelRef.current
    if (!node) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return
        setLimit((value) => Math.min(value + BATCH, visible.length))
      },
      { root: embedded ? null : scrollRef.current, rootMargin: '800px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [status, shown.length, visible.length])
  const live = health[region.id] ?? { state: 'checking' as const, ms: null }
  const countLabel = status === 'loading' ? 'loading…' : status === 'error' ? 'unavailable' : `${visible.length} games`

  function chooseRegion(next: CgRegion) {
    autoRegion.current = false
    setRegion(next)
    setPref(REGION_KEY, next.id)
  }

  return (
    <div className={`cg-page${embedded ? ' cg-page--embedded' : ''}`}>
      <div className="cg-page__scroll" ref={scrollRef}>
        <div className="cg-page__inner">
          <header className="cg-page__head">
            <label className="cg-page__search">
              <svg className="cg-page__search-icon" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" />
                <path d="m16 16 4 4" />
              </svg>
              <input
                className="cg-page__search-input"
                type="search"
                value={query}
                placeholder="search cloud games…"
                aria-label="Search cloud games"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>

            <div className="cg-page__titlebar">
              <div className="cg-page__heading">
                <h1 className="cg-page__title">cloud gaming</h1>
                <p className="cg-page__meta">{countLabel}</p>
              </div>

              <div className="cg-region" ref={pickerRef}>
                <button
                  type="button"
                  className={`cg-region__button${menuOpen ? ' is-open' : ''}`}
                  onClick={() => setMenuOpen((open) => !open)}
                  aria-haspopup="listbox"
                  aria-expanded={menuOpen}
                  aria-label={`Region: ${region.name}`}
                >
                  <span className={`cg-page__dot is-${live.state}`} />
                  <span className="cg-region__value">{region.short}</span>
                  {live.state === 'up' && <span className="cg-region__ms">{live.ms} ms</span>}
                  <svg className="cg-region__chevron" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>

                {menuOpen && (
                  <div className="cg-region__menu" role="listbox" aria-label="CGAPI region">
                    {CG_REGIONS.map((entry) => {
                      const state = health[entry.id]?.state ?? 'checking'
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          role="option"
                          aria-selected={entry.id === region.id}
                          className={`cg-region__item${entry.id === region.id ? ' is-active' : ''}`}
                          onClick={() => {
                            chooseRegion(entry)
                            setMenuOpen(false)
                          }}
                        >
                          <span className={`cg-page__dot is-${state}`} />
                          <span className="cg-region__name">{entry.short}</span>
                          <span className="cg-region__ms">
                            {state === 'up' ? `${health[entry.id]?.ms ?? '–'} ms` : state === 'down' ? 'down' : '…'}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="cg-page__cats">
              <button type="button" className={`cg-chip${genre === 'All' ? ' is-active' : ''}`} onClick={() => setGenre('All')}>
                All
              </button>
              {(catsOpen ? genres : genres.slice(0, COLLAPSED_GENRES)).map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`cg-chip${genre === entry.id ? ' is-active' : ''}`}
                  onClick={() => setGenre(entry.id)}
                >
                  {entry.name}
                </button>
              ))}
              {!catsOpen && genres.length > COLLAPSED_GENRES && (
                <button type="button" className="cg-chip cg-chip--more" onClick={() => setCatsOpen(true)}>
                  Show more categories
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
              )}
            </div>
          </header>

          {status === 'error' ? (
            <div className="cg-page__error">
              <p>The {region.short} catalog could not be reached.</p>
              <button type="button" className="cg-page__more" onClick={() => setReload((value) => value + 1)}>
                Try again
              </button>
            </div>
          ) : (
            <>
              {status === 'loading' && (
                <div className="cg-page__loading">
                  <img className="cg-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                </div>
              )}
              <div className="game-tile-grid">
                {shown.map((game, index) => (
                  <GameCard key={game.game_id} game={game} index={index} onOpen={() => setOpenGame(game)} />
                ))}
                {status === 'loading' &&
                  Array.from({ length: 12 }, (_, index) => <span key={`skeleton-${index}`} className="cg-page__skeleton" />)}
              </div>
            </>
          )}

          {status === 'ready' && !visible.length && (
            <p className="cg-page__note">
              {query.trim() ? `Nothing matches “${query.trim()}”.` : 'Nothing in this category yet.'}
            </p>
          )}

          {status === 'ready' && shown.length < visible.length && <div className="cg-page__sentinel" ref={sentinelRef} />}
        </div>
      </div>

      {openGame && (
        <GameDetail
          game={openGame}
          region={region}
          live={live}
          onClose={() => setOpenGame(null)}
          onPlay={() => setGate(openGame)}
        />
      )}

      {gate && (
        <AdGate
          kind="cloud"
          label={gate.title}
          onDone={() => {
            setPlayingGame(gate)
            setGate(null)
          }}
        />
      )}

      {playingGame && (
        <CloudPlayer
          game={playingGame}
          region={region}
          onPlayingChange={setCloudPlaying}
          onClose={() => {
            setCloudPlaying(false)
            setPlayingGame(null)
          }}
        />
      )}
    </div>
  )
}

function GameCard({ game, onOpen, index }: { game: CgGame; onOpen: () => void; index: number }) {
  const art = gameArt(game)
  const meta = (game.genres || []).map((entry) => entry.name).join(' · ') || playersLabel(game)
  return <GameTile name={game.title} image={art || undefined} meta={meta} index={index} onClick={onOpen} />
}

function GameDetail({
  game,
  region,
  live,
  onClose,
  onPlay,
}: {
  game: CgGame
  region: CgRegion
  live: CgHealth
  onClose: () => void
  onPlay: () => void
}) {
  const [broken, setBroken] = useState(false)
  const art = gameArt(game, true)

  return createPortal(
    <div
      className="cg-modal"
      role="dialog"
      aria-modal="true"
      aria-label={game.title}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="cg-modal__shell">
        <button type="button" className="cg-modal__close" onClick={onClose} aria-label="Close game">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        <div className="cg-modal__art">
          {art && !broken ? <img src={art} alt="" onError={() => setBroken(true)} /> : <span className="cg-modal__art-empty" />}
        </div>

        <div className="cg-modal__copy">
          <h2 className="cg-modal__title">{game.title}</h2>
          <div className="cg-modal__chips">
            {(game.genres || []).map((entry) => (
              <span key={entry.id} className="cg-modal__chip">
                {entry.name}
              </span>
            ))}
            <span className="cg-modal__chip">{playersLabel(game)}</span>
            {typeof game.min_age === 'number' && game.min_age > 0 && <span className="cg-modal__chip">{game.min_age}+</span>}
          </div>

          <p className="cg-modal__desc">{game.description || 'No description available for this game yet.'}</p>

          <button type="button" className="cg-modal__play" onClick={onPlay}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M8 5.5v13l11-6.5z" />
            </svg>
            Play now
          </button>

          <p className="cg-modal__source">
            <span className={`cg-page__dot is-${live.state}`} />
            Catalog served by {region.name}
            <code>{region.host}</code>
            {live.state === 'up' && <span>{live.ms} ms</span>}
          </p>
        </div>
      </div>
    </div>,
    document.body,
  )
}
