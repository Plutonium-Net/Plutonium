import { useEffect, useMemo, useRef, useState } from 'react'
import { useScheme } from '@/lib/scheme'
import {
  applyMove,
  colOf,
  drawReason,
  initialGame,
  legalMoves,
  otherColor,
  rowOf,
  statusOf,
  winnerOf,
  type CheckersColor,
  type CheckersState,
} from '@/features/lib/playables/checkers'
import { createRoom, joinRoom, type RoomLink, type RoomSnapshot } from '@/features/lib/playables/rooms'
import { play } from '@/features/lib/playables/sound'
import { useAccount } from '@/features/hooks/use-account'
import RoomInvite from '../room-invite'
import VersusPopup from '../versus-popup'
import { CheckersScene, type SceneLast } from './checkers3d'
import './checkers.css'

const START_PIECES = 12
const MAX_TRAY_GLYPHS = 8

function squareName(sq: number) {
  return `${colOf(sq) + 1}·${8 - rowOf(sq)}`
}

function DiscGlyph({ color, className }: { color: CheckersColor; className: string }) {
  return (
    <svg viewBox="0 0 512 512" className={`${className} is-${color}`} aria-hidden="true">
      <circle cx="256" cy="256" r="222" />
    </svg>
  )
}

function PlayerBar({
  color,
  active,
  captured,
  edge,
  you,
}: {
  color: CheckersColor
  active: boolean
  captured: number
  edge: number
  you: boolean
}) {
  const taken: CheckersColor = otherColor(color)
  const shown = Math.min(captured, MAX_TRAY_GLYPHS)
  const extra = captured - shown
  return (
    <div className={`chk__player${active ? ' is-active' : ''}`}>
      <span className="chk__player-info">
        <span className={`chk__player-mark is-${color}`} />
        <span className="chk__player-name">{color === 'r' ? 'Red' : 'Black'}</span>
        {you && <span className="chk__player-tag">you</span>}
        {active && <span className="chk__player-turn">to move</span>}
      </span>
      <span className="chk__player-tray" aria-hidden="true">
        {Array.from({ length: shown }, (_, index) => (
          <DiscGlyph key={index} color={taken} className="chk__tray-piece" />
        ))}
        {extra > 0 && <span className="chk__player-edge">+{extra}</span>}
        {edge > 0 && <span className="chk__player-edge">+{edge}</span>}
      </span>
    </div>
  )
}

export default function CheckersGame({
  initialCode = '',
  initialKey = 0,
}: {
  initialCode?: string
  initialKey?: number
}) {
  const { user } = useAccount()

  const [mode, setMode] = useState<'local' | 'online'>('local')
  const [game, setGame] = useState<CheckersState>(initialGame)
  const [history, setHistory] = useState<CheckersState[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [last, setLast] = useState<SceneLast | null>(null)

  const [room, setRoom] = useState<RoomSnapshot<CheckersState> | null>(null)
  const [seat, setSeat] = useState<number | null>(null)
  const [joinCode, setJoinCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const link = useRef<RoomLink | null>(null)

  useEffect(() => () => link.current?.close(), [])
  useEffect(() => {
    if (mode === 'local' && link.current) leave()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  const pendingJoin = useRef('')
  useEffect(() => {
    if (initialCode) pendingJoin.current = initialCode
  }, [initialCode, initialKey])
  useEffect(() => {
    if (!user || !pendingJoin.current) return
    const code = pendingJoin.current
    pendingJoin.current = ''
    setMode('online')
    connect(code)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, initialCode, initialKey])

  const online = mode === 'online'
  const board = online && room ? room.state : game
  const moves = useMemo(() => legalMoves(board), [board])
  const status = online && room ? room.status : statusOf(board)
  const won = winnerOf(board)
  const reason = drawReason(board)
  const finished = won !== null || reason !== null

  const myColor: CheckersColor | null = seat === 0 ? 'r' : seat === 1 ? 'b' : null
  const myTurn = !online || (myColor !== null && board.turn === myColor)

  // The view always turns to the side to move, the same as chess: Red at the
  // bottom on Red's turn, then a 180° turn to Black at the bottom.
  const flipped = board.turn === 'b'

  const targets = useMemo(
    () => (selected === null ? [] : moves.filter((move) => move.from === selected)),
    [moves, selected],
  )

  const scheme = useScheme()
  const stageRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<CheckersScene | null>(null)
  const onSquareRef = useRef(onSquare)
  onSquareRef.current = onSquare
  const [sceneError, setSceneError] = useState(false)

  useEffect(() => {
    if (!stageRef.current) return
    let scene: CheckersScene | null = null
    try {
      scene = new CheckersScene(stageRef.current, { onSquare: (sq) => onSquareRef.current(sq) })
      sceneRef.current = scene
      setSceneError(false)
    } catch {
      setSceneError(true)
    }
    return () => {
      scene?.dispose()
      if (sceneRef.current === scene) sceneRef.current = null
    }
    // Rebuild the 3D board when the colour scheme changes so it stays in sync.
  }, [scheme])

  useEffect(() => {
    sceneRef.current?.update({
      board: board.board,
      flipped,
      selected,
      targets: targets.map((move) => ({ to: move.to, capture: move.capture != null })),
      last,
      interactive: !finished && myTurn,
      finished,
    })
  }, [board, flipped, selected, targets, last, finished, myTurn])

  const opponent = room ? room.seats.find((entry) => entry.seat !== seat) : undefined

  function leave() {
    const current = link.current
    link.current = null
    current?.close()
    setRoom(null)
    setSeat(null)
    setSelected(null)
    setNotice(null)
  }

  function connect(code: string) {
    if (!user) {
      setNotice('Sign in to play online.')
      return
    }

    leave()
    setBusy(true)
    setNotice(null)

    link.current = joinRoom<CheckersState>(code, 'checkers', {
      onOpen: () => setBusy(false),
      onSeat: (assigned, snapshot) => {
        setBusy(false)
        setSeat(assigned)
        setRoom(snapshot)
        if (assigned === null) setNotice('This room is full. You are watching as a spectator.')
      },
      onSnapshot: (snapshot, echo) => {
        setRoom(snapshot)
        if (echo) {
          setLast({
            from: echo.from,
            to: echo.to,
            captured: echo.captured ?? null,
            ply: echo.ply,
            kinged: Boolean(echo.kinged),
          })
          if (echo.kinged) play('promote')
          else if (echo.captured != null) play('capture')
          else play('move')
          if (snapshot.status === 'won') play('win')
          else if (snapshot.status === 'draw') play('draw')
        }
        setSelected(null)
      },
      onError: (message) => {
        setBusy(false)
        setNotice(message)
      },
      onClosed: () => {
        if (!link.current) return
        link.current = null
        setBusy(false)
        setNotice('Disconnected from the room.')
      },
    })
  }

  async function host() {
    if (!user) {
      setNotice('Sign in to play online.')
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      connect(await createRoom('checkers'))
    } catch (error) {
      setBusy(false)
      setNotice(error instanceof Error ? error.message : 'Could not create a room')
    }
  }

  function join() {
    const code = joinCode.trim().toUpperCase()
    if (!/^[A-Z0-9]{5}$/.test(code)) {
      setNotice('Room codes are five characters.')
      return
    }
    connect(code)
  }

  function commit(from: number, to: number) {
    if (online) {
      link.current?.move({ from, to })
      setSelected(null)
      return
    }

    const move = moves.find((candidate) => candidate.from === from && candidate.to === to)
    if (!move) return

    const before = board.board[from]
    const next = applyMove(board, move)
    const kinged = Boolean(before && next.board[to]?.king && !before.king)

    setHistory((past) => [...past, game])
    setGame(next)
    setSelected(next.chain)
    setLast({ from, to, captured: move.capture ?? null, ply: (last?.ply ?? 0) + 1, kinged })

    if (kinged) play('promote')
    else play(move.capture != null ? 'capture' : 'move')

    if (winnerOf(next)) play('win')
    else if (drawReason(next)) play('draw')
  }

  function onSquare(sq: number) {
    if (finished || !myTurn) return

    const target = targets.find((move) => move.to === sq)
    if (target && selected !== null) {
      commit(target.from, target.to)
      return
    }
    if (board.chain !== null) return

    const piece = board.board[sq]
    const picked = piece && piece.color === board.turn ? sq : null
    if (picked !== null) play('select')
    setSelected(picked)
  }

  function undo() {
    setHistory((past) => {
      if (!past.length) return past
      setGame(past[past.length - 1])
      setLast(null)
      setSelected(null)
      return past.slice(0, -1)
    })
  }

  function restart() {
    setGame(initialGame())
    setHistory([])
    setSelected(null)
    setLast(null)
  }

  const side = board.turn === 'r' ? 'Red' : 'Black'
  let label: string
  if (won) {
    label = `${won === 'r' ? 'Red' : 'Black'} wins`
  } else if (reason === 'threefold') {
    label = 'Draw · threefold repetition'
  } else if (reason === 'forty-move') {
    label = 'Draw · 40 moves without a capture'
  } else if (online && room) {
    if (myColor === null) label = `${side} to move · spectating`
    else if (board.turn === myColor) label = board.chain !== null ? 'Your move · keep jumping' : 'Your move'
    else label = `Waiting for ${side}`
  } else {
    label = `${side} to move${board.chain !== null ? ' · keep jumping' : ''}`
  }

  let endTitle = ''
  let endNote = ''
  let endTone: CheckersColor | 'draw' = 'draw'
  if (won) {
    endTone = won
    const winnerName = won === 'r' ? 'Red' : 'Black'
    if (online && myColor !== null) {
      endTitle = won === myColor ? 'You win' : 'You lose'
      endNote = won === myColor ? 'Opponent is out of moves' : 'You are out of moves'
    } else {
      endTitle = `${winnerName} wins`
      endNote = 'Opponent is out of moves'
    }
  } else if (reason) {
    endTitle = 'Draw'
    endNote = reason === 'forty-move' ? 'By the forty-move rule' : 'By threefold repetition'
  }

  let redCount = 0
  let blackCount = 0
  for (const cell of board.board) {
    if (!cell) continue
    if (cell.color === 'r') redCount += 1
    else blackCount += 1
  }
  const capturedBy: Record<CheckersColor, number> = {
    r: Math.max(0, START_PIECES - blackCount),
    b: Math.max(0, START_PIECES - redCount),
  }
  const topColor: CheckersColor = flipped ? 'r' : 'b'
  const bottomColor: CheckersColor = flipped ? 'b' : 'r'
  const edgeOf = (color: CheckersColor) => (color === 'r' ? redCount - blackCount : blackCount - redCount)

  return (
    <div className="ply-game chk">
      <header className="chk__top">
        <div className="chk__modes" role="group" aria-label="Checkers mode">
          <button
            type="button"
            className={`chk__mode${online ? '' : ' is-active'}`}
            aria-pressed={!online}
            onClick={() => setMode('local')}
          >
            Local Game
          </button>
          <button
            type="button"
            className={`chk__mode${online ? ' is-active' : ''}`}
            aria-pressed={online}
            onClick={() => setMode('online')}
          >
            Online
          </button>
        </div>
        <span className="chk__top-tag">{online ? 'online room' : 'same screen'}</span>
      </header>

      {online && !user ? (
        <p className="chk__note">Sign in to play online. Local Game works without an account.</p>
      ) : null}

      {online && user && !room ? (
        <div className="chk__join">
          <button type="button" className="ply-btn is-primary" onClick={host} disabled={busy}>
            {busy ? 'Opening…' : 'Create room'}
          </button>
          <form
            className="chk__join-row"
            onSubmit={(event) => {
              event.preventDefault()
              join()
            }}
          >
            <input
              className="chk__join-input"
              value={joinCode}
              onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
              placeholder="CODE"
              aria-label="Room code"
              maxLength={5}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
            />
            <button type="submit" className="ply-btn" disabled={busy || joinCode.trim().length !== 5}>
              Join
            </button>
          </form>
        </div>
      ) : null}

      <div className="chk__layout">
        <section className="chk__table" aria-label="Checkers table">
          <PlayerBar
            color={topColor}
            active={!finished && board.turn === topColor}
            captured={capturedBy[topColor]}
            edge={edgeOf(topColor)}
            you={online && myColor === topColor}
          />

          <div className={`chk__board-wrap${finished ? ' is-finished' : ''}`}>
            <div className="chk__stage" ref={stageRef}>
              <div className="chk__stage-glow" aria-hidden="true" />
              {sceneError ? (
                <p className="chk__stage-error">The 3D board needs WebGL. Use the square list below to play.</p>
              ) : null}
              {!sceneError ? (
                <span className="chk__stage-hint" aria-hidden="true">Drag to turn · Scroll to zoom</span>
              ) : null}
            </div>

            <div className="chk__sr" role="grid" aria-label="Checkers board">
              {Array.from({ length: 64 }, (_, index) => {
                const sq = flipped ? 63 - index : index
                const cell = board.board[sq]
                const playableSquare = (rowOf(sq) + colOf(sq)) % 2 === 1
                return (
                  <button
                    key={sq}
                    type="button"
                    role="gridcell"
                    data-square={sq}
                    aria-label={`Square ${colOf(sq) + 1}, ${8 - rowOf(sq)}${
                      playableSquare && cell
                        ? ` ${cell.color === 'r' ? 'red' : 'black'}${cell.king ? ' king' : ' piece'}`
                        : ''
                    }`}
                    onClick={() => onSquare(sq)}
                  />
                )
              })}
            </div>

            {finished ? (
              <div className="chk__end" role="dialog" aria-labelledby="chk-end-title" aria-describedby="chk-end-note">
                <div className="chk__end-card">
                  <span className="chk__end-mark" aria-hidden="true">
                    {endTone === 'draw' ? (
                      <>
                        <span className="chk__end-dot is-r" />
                        <span className="chk__end-dot is-b" />
                      </>
                    ) : (
                      <DiscGlyph color={endTone} className="chk__end-piece" />
                    )}
                  </span>
                  <span className="chk__eyebrow">game over</span>
                  <h2 className="chk__end-title" id="chk-end-title">
                    {endTitle}
                  </h2>
                  <p className="chk__end-note" id="chk-end-note">
                    {endNote}
                  </p>
                  <div className="chk__end-actions">
                    {online ? (
                      <button type="button" className="ply-btn" onClick={leave}>
                        Leave room
                      </button>
                    ) : (
                      <>
                        <button type="button" className="ply-btn is-primary" onClick={restart}>
                          New game
                        </button>
                        <button type="button" className="ply-btn" onClick={undo} disabled={!history.length}>
                          Undo
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <PlayerBar
            color={bottomColor}
            active={!finished && board.turn === bottomColor}
            captured={capturedBy[bottomColor]}
            edge={edgeOf(bottomColor)}
            you={online && myColor === bottomColor}
          />
        </section>

        <aside className="chk__side">
          <div className="chk__card chk__card--status">
            <span className="chk__eyebrow">game status</span>
            <p
              className={`chk__status${finished ? ' is-strong' : ''}`}
              aria-live="polite"
            >
              {label}
            </p>
          </div>

          <div className="chk__card">
            <span className="chk__eyebrow">last move</span>
            <p className={`chk__lastmove${last ? ' is-set' : ''}`}>
              {last ? `${squareName(last.from)} to ${squareName(last.to)}` : 'Make the first move'}
            </p>
          </div>

          {online && room ? (
            <div className="chk__card">
              <span className="chk__eyebrow">room</span>
              <div className="chk__room">
                <span className="chk__code">{room.code}</span>
                <span>{myColor ? `You are ${myColor === 'r' ? 'Red' : 'Black'}` : 'Spectating'}</span>
                <span>
                  {opponent?.name ? `${opponent.name} · ${opponent.online ? 'online' : 'away'}` : 'Waiting for an opponent'}
                </span>
                <RoomInvite game="checkers" gameName="Checkers" roomCode={room.code} />
                <button type="button" className="ply-btn" onClick={leave}>
                  Leave
                </button>
              </div>
            </div>
          ) : null}

          {online ? null : (
            <div className="chk__card">
              <span className="chk__eyebrow">controls</span>
              <div className="chk__actions">
                <button type="button" className="ply-btn is-primary" onClick={restart}>
                  New game
                </button>
                <button type="button" className="ply-btn" onClick={undo} disabled={!history.length}>
                  Undo
                </button>
              </div>
            </div>
          )}

          {notice ? <p className="chk__note">{notice}</p> : null}
        </aside>
      </div>
      <VersusPopup room={room} seat={seat} />
    </div>
  )
}
