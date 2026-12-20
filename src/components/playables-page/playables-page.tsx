import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import AdGate from '@/components/ad-gate/ad-gate'
import GameTile from '@/components/games-page/game-tile'
import { play, useMuted } from '@/lib/playables/sound'
import { usePresenceActivity } from '@/hooks/use-presence-activity'
import {
  normalizePlayablesInvite,
  takePendingPlayablesInvite,
  type PlayablesInvite,
} from '@/lib/social/playables-invite'
import BattleshipGame from './games/battleship'
import CheckersGame from './games/checkers'
import ChessGame from './games/chess'
import Connect4Game from './games/connect4'
import MinesweeperGame from './games/minesweeper'
import WordleGame from './games/wordle'
import './games/games.css'
import './playables-page.css'

export type Playable = {
  id: string
  name: string
  description: string
  category: string
  players: string
  icon: ReactNode
}

const PLAYABLES: Playable[] = [
  {
    id: 'chess',
    name: 'Chess',
    description: 'The full game: castling, en passant, promotion and checkmate.',
    category: 'Board',
    players: '2 players',
    icon: (
      <>
        <path d="M7 20h10" />
        <path d="M8 16h8l1-7-3.5 2.5L12 6l-1.5 5.5L7 9z" />
      </>
    ),
  },
  {
    id: 'connect4',
    name: 'Connect 4',
    description: 'Drop discs and line up four before the other colour does.',
    category: 'Classic',
    players: '2 players',
    icon: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <circle cx="9" cy="10" r="1.7" />
        <circle cx="15" cy="10" r="1.7" />
        <circle cx="9" cy="15" r="1.7" />
        <circle cx="15" cy="15" r="1.7" />
      </>
    ),
  },
  {
    id: 'battleship',
    name: 'Battleship',
    description: 'Hide your fleet, then call shots until one navy is gone.',
    category: 'Classic',
    players: '2 players',
    icon: (
      <>
        <path d="M3 15h18l-3 4H6z" />
        <path d="M7 15V9h4v6" />
        <path d="M14 15V6h3v9" />
      </>
    ),
  },
  {
    id: 'checkers',
    name: 'Checkers',
    description: 'Forced captures, chain jumps and kings on the far rank.',
    category: 'Board',
    players: '2 players',
    icon: (
      <>
        <circle cx="9" cy="9" r="4" />
        <circle cx="15" cy="15" r="4" />
      </>
    ),
  },
  {
    id: 'minesweeper',
    name: 'Minesweeper',
    description: 'Ten mines, flood reveals and flags. The first click is safe.',
    category: 'Puzzle',
    players: 'Solo',
    icon: (
      <>
        <circle cx="12" cy="12" r="3.5" />
        <path d="M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2" />
      </>
    ),
  },
  {
    id: 'wordle',
    name: 'Wordle',
    description: 'Six tries at a five-letter word, with colour-coded clues.',
    category: 'Word',
    players: 'Solo',
    icon: (
      <>
        <rect x="3" y="4" width="7" height="7" rx="1.6" />
        <rect x="14" y="4" width="7" height="7" rx="1.6" />
        <rect x="3" y="14" width="7" height="7" rx="1.6" />
      </>
    ),
  },
]

type GameRender = (initialCode: string, initialKey: number) => ReactNode

const GAMES: Record<string, GameRender> = {
  chess: (initialCode, initialKey) => <ChessGame initialCode={initialCode} initialKey={initialKey} />,
  connect4: (initialCode, initialKey) => (
    <Connect4Game initialCode={initialCode} initialKey={initialKey} />
  ),
  battleship: (initialCode, initialKey) => (
    <BattleshipGame initialCode={initialCode} initialKey={initialKey} />
  ),
  checkers: (initialCode, initialKey) => (
    <CheckersGame initialCode={initialCode} initialKey={initialKey} />
  ),
  minesweeper: () => <MinesweeperGame />,
  wordle: () => <WordleGame />,
}

export default function PlayablesPage({
  query = '',
  launchId = '',
  embedded = false,
  onCount,
}: {
  query?: string
  launchId?: string
  embedded?: boolean
  onCount?: (count: number) => void
}) {
  const [search, setSearch] = useState(query)

  useEffect(() => {
    setSearch(query)
  }, [query])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [gate, setGate] = useState<string | null>(null)
  const [invite, setInvite] = useState<{ game: string; code: string; key: number } | null>(null)
  const [muted, toggleMuted] = useMuted()

  const trimmed = search.trim()
  const results = useMemo(() => {
    const needle = trimmed.toLowerCase()
    if (!needle) return PLAYABLES
    return PLAYABLES.filter((playable) =>
      `${playable.name} ${playable.description} ${playable.category}`.toLowerCase().includes(needle),
    )
  }, [trimmed])

  useEffect(() => {
    onCount?.(results.length)
  }, [onCount, results.length])

  const active = PLAYABLES.find((playable) => playable.id === activeId) ?? null

  useEffect(() => {
    if (!launchId || activeId) return
    if (!PLAYABLES.some((playable) => playable.id === launchId)) return
    setGate((current) => current ?? launchId)
  }, [launchId, activeId])

  usePresenceActivity(active ? { kind: 'playable', id: active.id, title: active.name } : null)

  const openInvite = useCallback((incoming: PlayablesInvite) => {
    if (Date.now() >= incoming.expiresAt) return
    setGate(null)
    setActiveId(incoming.game)
    setInvite((current) => ({
      game: incoming.game,
      code: incoming.roomCode,
      key: (current?.key ?? 0) + 1,
    }))
  }, [])

  useEffect(() => {
    const pending = takePendingPlayablesInvite()
    if (pending) openInvite(pending)
    function onJoin(event: Event) {
      const detail = normalizePlayablesInvite((event as CustomEvent).detail)
      if (!detail) return
      event.preventDefault()
      const stored = takePendingPlayablesInvite()
      openInvite(stored ?? detail)
    }
    window.addEventListener('plu:playables-join', onJoin)
    return () => window.removeEventListener('plu:playables-join', onJoin)
  }, [openInvite])

  // Chess is a 3D table: it fills the page under the top bar and floats its controls.
  const fullscreen = active?.id === 'chess'
  const shellClass = `playables-page${embedded ? ' playables-page--embedded' : ''}${fullscreen ? ' playables-page--fullscreen' : ''}`

  if (gate) {
    const pending = PLAYABLES.find((playable) => playable.id === gate) ?? null
    return (
      <div className={shellClass}>
        <AdGate
          kind="game"
          label={pending?.name ?? 'your game'}
          onDone={() => {
            setActiveId(gate)
            setGate(null)
            setInvite(null)
          }}
        />
      </div>
    )
  }

  if (active) {
    return (
      <div className={shellClass}>
        <div className="playables-page__bar">
          <button
            type="button"
            className="playables-page__back"
            onClick={() => {
              setActiveId(null)
              setInvite(null)
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
            {embedded ? 'Back' : 'All playables'}
          </button>
          <span className="playables-page__now">{active.name}</span>
          <button
            type="button"
            className={`playables-page__sound${muted ? ' is-off' : ''}`}
            aria-label={muted ? 'Turn sound effects on' : 'Turn sound effects off'}
            aria-pressed={!muted}
            title={muted ? 'Sound off' : 'Sound on'}
            onClick={() => {
              toggleMuted()
              if (muted) play('select')
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 9.5h3l4-3.5v12l-4-3.5H4z" />
              {muted ? <path d="M15 9l5 6M20 9l-5 6" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />}
            </svg>
          </button>
          <span className="playables-page__players">{active.players}</span>
        </div>
        <div className="playables-page__stage">
          {GAMES[active.id](
            invite && invite.game === active.id ? invite.code : '',
            invite && invite.game === active.id ? invite.key : 0,
          )}
        </div>
      </div>
    )
  }

  if (embedded) {
    return (
      <div className="playables-page playables-page--embedded">
        {results.length ? (
          <div className="game-tile-grid">
            {results.map((playable, index) => (
              <GameTile
                key={playable.id}
                name={playable.name}
                image={`/playables/${playable.id}.webp`}
                meta={`${playable.category} · ${playable.players}`}
                art={playable.icon}
                index={index}
                onClick={() => setGate(playable.id)}
              />
            ))}
          </div>
        ) : (
          <p className="playables-page__note">No playables match “{trimmed}”.</p>
        )}
      </div>
    )
  }

  return (
    <div className="playables-page">
      <div className="playables-page__scroll">
        <div className="playables-page__inner">
          <header className="playables-page__head">
            <label className="playables-page__search">
              <svg className="playables-page__search-icon" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" />
                <path d="m16 16 4 4" />
              </svg>
              <input
                className="playables-page__search-input"
                type="search"
                aria-label="Search playables"
                placeholder="search playables…"
                autoComplete="off"
                spellCheck={false}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>

            <div className="playables-page__titlebar">
              <h1 className="playables-page__title">playables</h1>
              <p className="playables-page__meta">
                {trimmed ? `${results.length} of ${PLAYABLES.length} playables` : `${PLAYABLES.length} playables`}
              </p>
            </div>
          </header>

          {results.length ? (
            <div className="playables-page__grid">
              {results.map((playable) => (
                <button
                  key={playable.id}
                  type="button"
                  className="playables-page__card"
                  onClick={() => setGate(playable.id)}
                >
                  <span className="playables-page__card-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24">{playable.icon}</svg>
                  </span>
                  <span className="playables-page__card-name">{playable.name}</span>
                  <span className="playables-page__card-desc">{playable.description}</span>
                  <span className="playables-page__card-meta">
                    {playable.category} · {playable.players}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="playables-page__note">No playables match “{trimmed}”.</p>
          )}
        </div>
      </div>
    </div>
  )
}
