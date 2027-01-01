import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import GameTile from '@/legacy/components/games-page/game-tile'
import { useAccount } from '@/legacy/hooks/use-account'
import { useHideCursor } from '@/lib/custom-cursor'
import {
  fetchPartyDirectory,
  isCourtPath,
  PARTY_API,
  LEAGUE_ARENAS,
  partyAction,
  PartyError,
  type PartyDirectory,
  type PartyGame,
  type PartyMine,
  type PartyRoom,
} from '@/legacy/lib/party-games'
import './party-games-page.css'

const POLL_MS = 4000

function gameArt(id: string): ReactNode {
  const key = id.toLowerCase()
  if (key.includes('chess')) {
    return (
      <>
        <path d="M7 20h10" />
        <path d="M8 16h8l1-7-3.5 2.5L12 6l-1.5 5.5L7 9z" />
      </>
    )
  }
  if (key.includes('basket')) {
    return (
      <>
        <circle cx="12" cy="12" r="8" />
        <path d="M4 12h16M12 4c3 3 3 13 0 16M12 4c-3 3-3 13 0 16" />
      </>
    )
  }
  if (key.includes('slope') || key.includes('polytrack') || key.includes('league')) {
    return (
      <>
        <path d="M4 19l7-14 2 4h6" />
        <path d="M15 9l3-2v4z" />
      </>
    )
  }
  if (key.includes('paperio') || key.includes('four-colors')) {
    return (
      <>
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <path d="M9 9h6v6H9z" />
      </>
    )
  }
  if (key.includes('tennis')) {
    return (
      <>
        <circle cx="9" cy="9" r="5" />
        <path d="M13 13l6 6" />
      </>
    )
  }
  if (key.includes('geometry')) {
    return (
      <>
        <path d="M12 4l8 14H4z" />
        <path d="M8 13h8" />
      </>
    )
  }
  if (key.includes('sniper')) {
    return (
      <>
        <circle cx="12" cy="12" r="7" />
        <path d="M12 2v5M12 17v5M2 12h5M17 12h5" />
      </>
    )
  }
  if (key.includes('bowl')) {
    return (
      <>
        <ellipse cx="12" cy="12" rx="9" ry="6" transform="rotate(-25 12 12)" />
        <path d="M9 13l6-4M10.5 11l1 1M12.5 10l1 1" />
      </>
    )
  }
  if (key.includes('moto') || key.includes('bike')) {
    return (
      <>
        <circle cx="6" cy="17" r="3" />
        <circle cx="18" cy="17" r="3" />
        <path d="M6 17l4-7h4l2 7M10 10l5 5" />
      </>
    )
  }
  if (key.includes('crossy') || key.includes('survival') || key.includes('race')) {
    return (
      <>
        <path d="M5 20V9l5-4 3 3 2-1 4 3v10" />
        <path d="M5 14h14" />
      </>
    )
  }
  if (key.includes('granny')) {
    return (
      <>
        <path d="M6 20V10a6 6 0 0 1 12 0v10" />
        <path d="M9 12h.01M15 12h.01M9 20v-4h6v4" />
      </>
    )
  }
  if (key.includes('yohoho')) {
    return (
      <>
        <circle cx="12" cy="7" r="4" />
        <path d="M12 11v9M8 17h8M5 11c1 6 5 9 7 9s6-3 7-9" />
      </>
    )
  }
  return (
    <>
      <rect x="3" y="7" width="18" height="10" rx="3" />
      <path d="M8 10v4M6 12h4M16 11.5h.01M18 13.5h.01" />
    </>
  )
}

function canJoinRoom(room: PartyRoom) {
  return Boolean(room.joinable) && (!room.kind || room.kind === 'hosted')
}

export default function PartyGamesPage({
  embedded = false,
  query = '',
  onCount,
}: {
  embedded?: boolean
  query?: string
  onCount?: (count: number) => void
}) {
  const { user } = useAccount()
  const [directory, setDirectory] = useState<PartyDirectory | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [connection, setConnection] = useState('')
  const [codeInput, setCodeInput] = useState('')
  const [copied, setCopied] = useState(false)
  const [frameNonce, setFrameNonce] = useState(0)
  const [iframeError, setIframeError] = useState(false)

  const mine = directory?.mine ?? null
  const directoryRef = useRef<PartyDirectory | null>(null)
  const mineRef = useRef<PartyMine | null>(null)
  const csrfRef = useRef('')
  const readingRef = useRef(false)
  const busyRef = useRef(false)
  const copyTimer = useRef(0)
  const frameRef = useRef<HTMLIFrameElement>(null)

  directoryRef.current = directory
  mineRef.current = mine
  if (directory?.csrf) csrfRef.current = directory.csrf
  useHideCursor(Boolean(mine?.started), 'party-games')

  useEffect(() => () => window.clearTimeout(copyTimer.current), [])

  const refresh = useCallback(async () => {
    if (!user || readingRef.current) return
    if (typeof document !== 'undefined' && document.hidden) return
    readingRef.current = true
    try {
      const info = await fetchPartyDirectory()
      if (info.csrf) csrfRef.current = info.csrf
      setDirectory(info)
      setConnection(info.offline ? 'Directory offline. Local matches can continue.' : '')
    } catch (error) {
      if (error instanceof PartyError && error.signIn) {
        setDirectory(null)
        setConnection(error.message)
      } else {
        setConnection(error instanceof Error ? error.message : 'Connection interrupted. Retrying…')
      }
    } finally {
      readingRef.current = false
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    if (!user) {
      setDirectory(null)
      setLoading(false)
      setConnection('')
      setNotice('')
      return undefined
    }
    setLoading(true)
    void refresh()
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh()
    }, POLL_MS)
    const onVisible = () => {
      if (!document.hidden) void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onVisible)
    }
  }, [user, refresh])

  /* Room events: refresh when the room version changes or the room closes. */
  const roomCode = mine?.code ?? ''
  const roomVersion = mine?.version ?? 0
  useEffect(() => {
    if (!user || !roomCode || typeof EventSource === 'undefined') return undefined
    const events = new EventSource(`${PARTY_API}/api/game-parties/${roomCode}/events`, { withCredentials: true })
    let queued = 0
    const update = () => {
      window.clearTimeout(queued)
      queued = window.setTimeout(() => void refresh(), 100)
    }
    const onRoom = (event: Event) => {
      let report: { version?: number } | null = null
      try {
        report = JSON.parse((event as MessageEvent).data as string)
      } catch {
        report = null
      }
      if (report?.version !== roomVersion) update()
    }
    const onClosed = () => update()
    const onUnavailable = () => setConnection('Match connection interrupted. Reconnect from the party controls.')
    events.addEventListener('room', onRoom)
    events.addEventListener('closed', onClosed)
    events.addEventListener('match-unavailable', onUnavailable)
    return () => {
      window.clearTimeout(queued)
      events.removeEventListener('room', onRoom)
      events.removeEventListener('closed', onClosed)
      events.removeEventListener('match-unavailable', onUnavailable)
      events.close()
    }
  }, [user, roomCode, roomVersion, refresh])

  const act = useCallback(
    async (op: string, extra: Record<string, unknown> = {}) => {
      if (busyRef.current) return
      const current = mineRef.current
      const csrf = csrfRef.current
      if (!csrf) {
        setNotice('Refresh the party list and try again.')
        return
      }
      const body = current?.server ? { code: current.code, round: current.round, ...extra } : { ...extra }
      busyRef.current = true
      setBusy(true)
      setNotice('')
      try {
        const result = await partyAction(op, body, csrf)
        setDirectory((prev) => {
          const base = prev ?? { games: [], rooms: [], mine: result.mine }
          return { ...base, mine: result.mine }
        })
        if (op === 'leave') {
          setDirectory((prev) => (prev ? { ...prev, mine: null } : prev))
          setCodeInput('')
          setIframeError(false)
          void refresh()
        }
      } catch (error) {
        setNotice(error instanceof Error ? error.message : 'Party unavailable. Check your account and try again.')
        if (error instanceof PartyError && error.signIn) setDirectory(null)
        if (error instanceof PartyError && (error.status === 409 || error.status === 403)) void refresh()
      } finally {
        busyRef.current = false
        setBusy(false)
      }
    },
    [refresh],
  )

  const games = directory?.games ?? []
  const rooms = directory?.rooms ?? []
  const needle = query.trim().toLowerCase()

  const filteredGames = useMemo(() => {
    if (!needle) return games
    return games.filter((game) => `${game.title} ${game.id}`.toLowerCase().includes(needle))
  }, [games, needle])

  const filteredRooms = useMemo(() => {
    if (!needle) return rooms
    return rooms.filter((room) => `${room.title} ${room.site ?? ''} ${room.game}`.toLowerCase().includes(needle))
  }, [rooms, needle])

  useEffect(() => {
    onCount?.(loading ? -1 : filteredGames.length)
  }, [filteredGames.length, loading, onCount])

  async function copyCode() {
    if (!mine) return
    try {
      await navigator.clipboard.writeText(mine.code)
      setCopied(true)
      window.clearTimeout(copyTimer.current)
      copyTimer.current = window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setNotice(`Invite code · ${mine.code}`)
    }
  }

  function leaveParty() {
    const current = mineRef.current
    if (!current) return
    if (!current.host || current.players < 2 || window.confirm('End this party for everyone?')) {
      void act('leave')
    }
  }

  function switchGame(current: PartyMine, game: string) {
    if (!game) return
    if (!current.started || window.confirm('End the current round and switch games for everyone?')) {
      void act('switch', { game })
    }
  }

  function fullscreen() {
    void frameRef.current?.requestFullscreen?.().catch(() => {})
  }

  function reconnect() {
    setIframeError(false)
    setFrameNonce((value) => value + 1)
  }

  const shell = `party-page${embedded ? ' party-page--embedded' : ''}`
  const statusLine = notice || connection

  if (!user) {
    return (
      <div className={shell}>
        <div className="party-page__signin">
          <h2 className="party-page__title">Play with friends</h2>
          <p className="party-page__note">
            Live multiplayer games need a Plutonium account. Sign in to start a party, share an invite code or join a
            public match.
          </p>
          <button
            type="button"
            className="party-page__btn is-primary"
            onClick={() => window.dispatchEvent(new CustomEvent('plu:open-account'))}
          >
            Sign in
          </button>
        </div>
      </div>
    )
  }

  if (loading && !directory) {
    return (
      <div className={shell}>
        <p className="party-page__note party-page__note--loading">
          <img className="party-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
          Loading multiplayer games…
        </p>
      </div>
    )
  }

  /* ------------------------------------------------------------ in a match */
  if (mine && mine.started && isCourtPath(mine.path)) {
    const publicRoom = mine.visibility === 'public'
    const path = mine.path as string
    return (
      <div className={`${shell} party-page--playing`}>
        <div className="party-page__bar">
          <button type="button" className="party-page__btn is-leave" onClick={leaveParty} disabled={busy}>
            {mine.host ? 'End party' : 'Leave party'}
          </button>
          <span className="party-page__now">{mine.title}</span>
          <button
            type="button"
            className="party-page__pill party-page__code"
            onClick={() => void copyCode()}
            title="Copy invite code"
            aria-label={`Copy invite code ${mine.code}`}
          >
            {copied ? 'Copied' : mine.code}
          </button>
          <span className="party-page__meta">
            {publicRoom ? 'Public on partner sites' : 'Private · Invite only'} · {mine.players} / {mine.capacity}{' '}
            players{mine.track ? ` · ${mine.track}` : ''}
          </span>
          <span className="party-page__bar-gap" />
          {mine.host && (
            <button
              type="button"
              className="party-page__btn"
              aria-pressed={publicRoom}
              onClick={() => void act('visibility', { visibility: publicRoom ? 'private' : 'public' })}
              disabled={busy}
            >
              {publicRoom ? 'Make private' : 'List publicly'}
            </button>
          )}
          <button type="button" className="party-page__btn" onClick={fullscreen}>
            Fullscreen
          </button>
          <button type="button" className="party-page__btn" onClick={reconnect}>
            Reconnect
          </button>
        </div>

        <div className="party-page__roster party-page__roster--bar">
          {mine.roster.map((member, index) => (
            <span key={`${member.name}-${index}`} className={`party-page__member${member.me ? ' is-me' : ''}`}>
              {member.name}
              {member.me ? ' · You' : ''}
              {member.host ? ' · Host' : ''}
            </span>
          ))}
        </div>

        {statusLine && (
          <p className="party-page__status" role="status">
            {statusLine}
          </p>
        )}
        {iframeError && (
          <p className="party-page__note">
            Unable to start this round. Check the game server and press Reconnect.
          </p>
        )}
        <div className="party-page__stage">
          <iframe
            ref={frameRef}
            key={`${path}#${frameNonce}`}
            className="party-page__frame"
            src={path}
            title={mine.title}
            sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock"
            allow="fullscreen; gamepad"
            referrerPolicy="no-referrer"
            onLoad={() => {
              try {
                const doc = frameRef.current?.contentDocument
                if (doc && (doc.contentType === 'application/json' || doc.contentType === 'text/plain')) {
                  setIframeError(true)
                } else {
                  setIframeError(false)
                }
              } catch {
                setIframeError(false)
              }
            }}
          />
        </div>
      </div>
    )
  }

  /* ---------------------------------------------------------- lobby / party */
  if (mine) {
    const publicRoom = mine.visibility === 'public'
    const isLeague = mine.game === 'chirpetleague'
    const roundMissing = mine.started && !isCourtPath(mine.path)
    const hint =
      (roundMissing
        ? 'This round did not load. Refresh the party to get the current game address.'
        : mine.reason) ||
      (mine.players < 2
        ? 'Share your invite code or make this party public.'
        : mine.host
          ? 'Choose an arena and start when everyone is ready.'
          : 'Waiting for the host to start.')
    return (
      <div className={shell}>
        <div className="party-page__lobby card">
          <div className="party-page__lobby-head">
            <div className="party-page__lobby-title">
              <h2 className="party-page__title">{mine.title}</h2>
              <p className="party-page__meta">
                {publicRoom ? 'Public on partner sites' : 'Private · Invite only'} · {mine.players} / {mine.capacity}{' '}
                players{mine.track ? ` · ${mine.track}` : ''}
              </p>
            </div>
            <button
              type="button"
              className="party-page__pill party-page__code"
              onClick={() => void copyCode()}
              title="Copy invite code"
              aria-label={`Copy invite code ${mine.code}`}
            >
              {copied ? 'Copied' : mine.code}
            </button>
          </div>

          <div className="party-page__roster">
            {mine.roster.map((member, index) => (
              <span key={`${member.name}-${index}`} className={`party-page__member${member.me ? ' is-me' : ''}`}>
                {member.name}
                {member.me ? ' · You' : ''}
                {member.host ? ' · Host' : ''}
              </span>
            ))}
          </div>

          {statusLine && (
            <p className="party-page__status" role="status">
              {statusLine}
            </p>
          )}

          <div className="party-page__tools">
            {roundMissing && (
              <button
                type="button"
                className="party-page__btn is-primary"
                onClick={() => void refresh()}
                disabled={busy}
              >
                Refresh
              </button>
            )}
            {mine.host && (
              <button
                type="button"
                className="party-page__btn"
                aria-pressed={publicRoom}
                onClick={() => void act('visibility', { visibility: publicRoom ? 'private' : 'public' })}
                disabled={busy}
              >
                {publicRoom ? 'Make private' : 'List publicly'}
              </button>
            )}
            {mine.host && isLeague && (
              <>
                <select
                  className="party-page__select"
                  aria-label="Arena"
                  value={mine.map ?? LEAGUE_ARENAS[0]}
                  disabled={busy || Boolean(mine.started)}
                  onChange={(event) => void act('map', { map: event.target.value })}
                >
                  {LEAGUE_ARENAS.map((arena) => (
                    <option key={arena} value={arena}>
                      {arena[0].toUpperCase() + arena.slice(1)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="party-page__btn is-primary"
                  onClick={() => void act('start')}
                  disabled={busy || mine.players < 2 || Boolean(mine.started)}
                >
                  Start match
                </button>
              </>
            )}
            {mine.host && !isLeague && mine.phase === 'ended' && mine.players >= 2 && (
              <button type="button" className="party-page__btn is-primary" onClick={() => void act('rematch')} disabled={busy}>
                Play again
              </button>
            )}
            {mine.host && (
              <select
                className="party-page__select"
                aria-label="Switch games"
                value=""
                disabled={busy}
                onChange={(event) => switchGame(mine, event.target.value)}
              >
                <option value="">Switch games</option>
                {games
                  .filter((game) => game.id !== mine.game)
                  .map((game) => (
                    <option key={game.id} value={game.id} disabled={game.capacity < mine.players}>
                      {game.title} · {game.capacity}
                    </option>
                  ))}
              </select>
            )}
            <button type="button" className="party-page__btn is-leave" onClick={leaveParty} disabled={busy}>
              {mine.host ? 'End party' : 'Leave party'}
            </button>
          </div>
          <p className="party-page__hint">{hint}</p>
        </div>
      </div>
    )
  }

  /* ----------------------------------------------------- public + create */
  return (
    <div className={shell}>
      <div className="party-page__intro">
        <div>
          <h2 className="party-page__title">Live multiplayer</h2>
          <p className="party-page__note">Play live matches with other people on Plutonium. New parties are private.</p>
        </div>
        <button
          type="button"
          className="party-page__btn"
          onClick={() => void refresh()}
          disabled={readingRef.current}
        >
          Refresh
        </button>
      </div>

      {statusLine && (
        <p className="party-page__status" role="status">
          {statusLine}
        </p>
      )}

      <section className="party-page__section">
        <div className="party-page__section-head">
          <h3>Public parties</h3>
          <span>
            {filteredRooms.length
              ? `${filteredRooms.length} · ${filteredRooms.reduce((total, room) => total + room.players, 0)} players`
              : ''}
          </span>
        </div>
        {filteredRooms.length ? (
          <div className="party-page__rooms">
            {filteredRooms.map((room) => {
              const joinable = canJoinRoom(room)
              return (
                <article key={room.id} className="party-page__room">
                  <div className="party-page__room-copy">
                    <strong>{room.title}</strong>
                    <span>
                      {room.site || 'Chirp'} · {room.players} / {room.capacity} players
                    </span>
                  </div>
                  <button
                    type="button"
                    className="party-page__btn is-primary"
                    disabled={busy || !joinable}
                    onClick={() => void act('join', { id: room.id, game: room.game })}
                  >
                    {joinable ? 'Join' : room.players >= room.capacity ? 'Full' : 'In game'}
                  </button>
                </article>
              )
            })}
          </div>
        ) : (
          <p className="party-page__note">
            {needle ? `No public parties match “${query.trim()}”.` : 'No public parties right now.'}
          </p>
        )}
      </section>

      <section className="party-page__section">
        <div className="party-page__section-head">
          <h3>Start a game</h3>
          <span>
            {filteredGames.length} of {games.length} games
          </span>
        </div>
        <form
          className="party-page__join"
          onSubmit={(event) => {
            event.preventDefault()
            if (codeInput.length === 8) void act('invite', { code: codeInput })
          }}
        >
          <input
            className="party-page__code-input"
            value={codeInput}
            onChange={(event) =>
              setCodeInput(event.target.value.toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 8))
            }
            placeholder="Private code"
            required
            maxLength={8}
            pattern="[A-Za-z2-9]{8}"
            aria-label="Private party code"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
          />
          <button type="submit" className="party-page__btn is-primary" disabled={busy || codeInput.length !== 8}>
            Join with code
          </button>
        </form>

        {!games.length ? (
          <p className="party-page__note">No multiplayer games are available right now.</p>
        ) : filteredGames.length ? (
          <div className="game-tile-grid">
            {filteredGames.map((game: PartyGame, index: number) => (
              <GameTile
                key={game.id}
                name={game.title}
                art={gameArt(game.id)}
                meta={`Up to ${game.capacity} players`}
                index={index}
                onClick={busy ? undefined : () => void act('create', { game: game.id })}
              />
            ))}
          </div>
        ) : (
          <p className="party-page__note">No multiplayer games match “{query.trim()}”.</p>
        )}
      </section>
    </div>
  )
}
