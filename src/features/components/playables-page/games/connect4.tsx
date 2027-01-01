import { useEffect, useMemo, useRef, useState } from 'react'
import { useScheme } from '@/lib/scheme'
import {
  COLS,
  ROWS,
  applyMove,
  dropCell,
  initialGame,
  legalMoves,
  statusOf,
  type Connect4Color,
  type Connect4State,
} from '@/features/lib/playables/connect4'
import { createRoom, joinRoom, type RoomLink, type RoomSnapshot } from '@/features/lib/playables/rooms'
import { useAccount } from '@/features/hooks/use-account'
import { play } from '@/features/lib/playables/sound'
import RoomInvite from '../room-invite'
import VersusPopup from '../versus-popup'
import { Connect4Scene, type C4Last } from './connect43d'
import './connect4.css'

function PlayerBar({
  color,
  active,
  placed,
  you,
}: {
  color: Connect4Color
  active: boolean
  placed: number
  you: boolean
}) {
  return (
    <div className={`c4__player${active ? ' is-active' : ''}`}>
      <span className="c4__player-info">
        <span className={`c4__player-mark is-${color}`} />
        <span className="c4__player-name">{color === 'r' ? 'Red' : 'Yellow'}</span>
        {you && <span className="c4__player-tag">you</span>}
        {active && <span className="c4__player-turn">to move</span>}
      </span>
      <span className="c4__player-tray" aria-hidden="true">
        {Array.from({ length: placed }, (_, index) => (
          <span key={index} className={`c4__tray-disc is-${color}`} />
        ))}
      </span>
    </div>
  )
}

export default function Connect4Game({
  initialCode = '',
  initialKey = 0,
}: {
  initialCode?: string
  initialKey?: number
}) {
  const { user } = useAccount()

  const [mode, setMode] = useState<'local' | 'online'>('local')
  const [game, setGame] = useState<Connect4State>(initialGame)
  const [history, setHistory] = useState<Connect4State[]>([])
  const [last, setLast] = useState<C4Last | null>(null)

  const [room, setRoom] = useState<RoomSnapshot<Connect4State> | null>(null)
  const [seat, setSeat] = useState<number | null>(null)
  const [joinCode, setJoinCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const link = useRef<RoomLink | null>(null)
  const connecting = useRef(false)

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
  const status = online && room ? room.status : statusOf(board)
  const finished = status !== 'playing'
  const open = useMemo(() => legalMoves(board), [board])

  const myColor: Connect4Color | null = seat === 0 ? 'r' : seat === 1 ? 'y' : null
  const myTurn = !online || (myColor !== null && board.turn === myColor)

  const scheme = useScheme()
  const stageRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<Connect4Scene | null>(null)
  const onColumnRef = useRef(onColumn)
  onColumnRef.current = onColumn
  const onBounceRef = useRef(onBounce)
  onBounceRef.current = onBounce
  const onSpillRef = useRef(() => play('c4spill'))
  const resultRef = useRef<'win' | 'draw' | null>(null)
  const [sceneError, setSceneError] = useState(false)
  // The draw dialog waits until the spill and shatter animation has ended.
  const [drawShown, setDrawShown] = useState(false)
  const onDrawDoneRef = useRef(() => setDrawShown(true))
  const showEnd = finished && (!board.draw || drawShown || sceneError)

  useEffect(() => {
    if (!stageRef.current) return
    let scene: Connect4Scene | null = null
    try {
      scene = new Connect4Scene(stageRef.current, {
        onColumn: (col) => onColumnRef.current(col),
        onBounce: (strength) => onBounceRef.current(strength),
        onSpill: () => onSpillRef.current(),
        onDrawDone: () => onDrawDoneRef.current(),
      })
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
      line: board.line,
      turn: board.turn,
      last,
      interactive: !finished && myTurn,
      finished,
    })
  }, [board, last, finished, myTurn])

  const opponent = room ? room.seats.find((entry) => entry.seat !== seat) : undefined

  function leave() {
    const current = link.current
    link.current = null
    connecting.current = false
    current?.close()
    setRoom(null)
    setSeat(null)
    setNotice(null)
    setDrawShown(false)
  }

  function connect(code: string) {
    if (!user) {
      setNotice('Sign in to play online.')
      return
    }

    leave()
    setBusy(true)
    setNotice(null)
    connecting.current = true

    // A second click or a rejoin replaces the old socket. Events from that
    // replaced link are ignored, so its late close cannot clear the new link.
    const conn: { link: RoomLink | null } = { link: null }
    const stale = () => link.current !== conn.link
    conn.link = joinRoom<Connect4State>(code, 'connect4', {
      onOpen: () => {
        if (stale()) return
        connecting.current = false
        setBusy(false)
      },
      onSeat: (assigned, snapshot) => {
        if (stale()) return
        connecting.current = false
        setBusy(false)
        setSeat(assigned)
        setRoom(snapshot)
        if (assigned === null) setNotice('This room is full. You are watching as a spectator.')
      },
      onSnapshot: (snapshot, echo) => {
        if (stale()) return
        setRoom(snapshot)
        if (echo) {
          setLast({ col: echo.col ?? 0, cell: echo.cell ?? -1, ply: echo.ply })
          play('c4drop')
          resultRef.current = snapshot.status === 'won' ? 'win' : snapshot.status === 'draw' ? 'draw' : null
          if (sceneError) {
            if (snapshot.status === 'won') play('c4win')
            else if (snapshot.status === 'draw') play('c4draw')
            resultRef.current = null
          }
        }
      },
      onError: (message) => {
        if (stale()) return
        connecting.current = false
        setBusy(false)
        setNotice(message)
        play('c4error')
      },
      onClosed: () => {
        if (stale()) return
        link.current = null
        connecting.current = false
        setBusy(false)
        setNotice('Disconnected from the room.')
      },
    })
    link.current = conn.link
  }

  async function host() {
    if (!user) {
      setNotice('Sign in to play online.')
      return
    }
    if (connecting.current) return
    connecting.current = true
    setBusy(true)
    setNotice(null)
    try {
      connect(await createRoom('connect4'))
    } catch (error) {
      connecting.current = false
      setBusy(false)
      setNotice(error instanceof Error ? error.message : 'Could not create a room')
      play('c4error')
    }
  }

  function join() {
    if (connecting.current) return
    const code = joinCode.trim().toUpperCase()
    if (!/^[A-Z0-9]{5}$/.test(code)) {
      setNotice('Room codes are five characters.')
      play('c4error')
      return
    }
    connect(code)
  }

  function drop(col: number) {
    if (finished || !myTurn || !open.includes(col)) return

    if (online) {
      link.current?.move({ col })
      return
    }

    const cell = dropCell(board.board, col)
    const next = applyMove(board, col)
    setHistory((past) => [...past, board])
    setGame(next)
    setLast({ col, cell, ply: (last?.ply ?? 0) + 1 })

    play('c4drop')
    resultRef.current = next.winner ? 'win' : next.draw ? 'draw' : null
    if (next.draw) setDrawShown(false)
    if (sceneError) {
      if (next.winner) play('c4win')
      else if (next.draw) play('c4draw')
      resultRef.current = null
    }
  }

  function onColumn(col: number) {
    drop(col)
  }

  function onBounce(strength: number) {
    if (strength <= 0.85) return
    play('c4land')
    const result = resultRef.current
    if (result === 'win') play('c4win')
    else if (result === 'draw') play('c4draw')
    resultRef.current = null
  }

  function undo() {
    if (!history.length) return
    play('c4undo')
    resultRef.current = null
    setDrawShown(false)
    setHistory((past) => {
      if (!past.length) return past
      setGame(past[past.length - 1])
      setLast(null)
      return past.slice(0, -1)
    })
  }

  function restart() {
    play('c4new')
    resultRef.current = null
    setDrawShown(false)
    setGame(initialGame())
    setHistory([])
    setLast(null)
  }

  let whiteDiscs = 0
  let blackDiscs = 0
  for (const disc of board.board) {
    if (disc === 'r') whiteDiscs += 1
    else if (disc === 'y') blackDiscs += 1
  }

  const side = board.turn === 'r' ? 'Red' : 'Yellow'
  let label: string
  if (board.winner) {
    label = `${board.winner === 'r' ? 'Red' : 'Yellow'} wins`
  } else if (board.draw) {
    label = 'Draw · the board is full'
  } else if (online && room) {
    if (myColor === null) label = `${side} to move · spectating`
    else if (board.turn === myColor) label = 'Your move'
    else label = `Waiting for ${side}`
  } else {
    label = `${side} to move`
  }

  let endTitle = ''
  let endNote = ''
  let endTone: Connect4Color | 'draw' = 'draw'
  if (board.winner) {
    endTone = board.winner
    const winnerName = board.winner === 'r' ? 'Red' : 'Yellow'
    if (online && myColor !== null) endTitle = board.winner === myColor ? 'You win' : 'You lose'
    else endTitle = `${winnerName} wins`
    endNote = 'Four in a row'
  } else if (board.draw) {
    endTitle = 'Draw'
    endNote = 'The board is full'
  }

  let lastMoveLabel = 'Drop the first disc'
  if (last) {
    const row = last.cell >= 0 ? ` · row ${ROWS - Math.floor(last.cell / COLS)}` : ''
    lastMoveLabel = `Column ${last.col + 1}${row}`
  }

  return (
    <div className="ply-game c4">
      <header className="c4__top">
        <div className="c4__modes" role="group" aria-label="Connect 4 mode">
          <button
            type="button"
            className={`c4__mode${online ? '' : ' is-active'}`}
            aria-pressed={!online}
            onClick={() => {
              play('c4select')
              setMode('local')
            }}
          >
            Local Game
          </button>
          <button
            type="button"
            className={`c4__mode${online ? ' is-active' : ''}`}
            aria-pressed={online}
            onClick={() => {
              play('c4select')
              setMode('online')
            }}
          >
            Online
          </button>
        </div>
        <span className="c4__top-tag">{online ? 'online room' : 'same screen'}</span>
      </header>

      {online && !user ? (
        <p className="c4__note">Sign in to play online. Local Game works without an account.</p>
      ) : null}

      {online && user && !room ? (
        <div className="c4__join">
          <button type="button" className="ply-btn is-primary" onClick={host} disabled={busy}>
            {busy ? 'Opening…' : 'Create room'}
          </button>
          <form
            className="c4__join-row"
            onSubmit={(event) => {
              event.preventDefault()
              join()
            }}
          >
            <input
              className="c4__join-input"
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

      <div className="c4__layout">
        <section className="c4__table" aria-label="Connect 4 board">
          <PlayerBar
            color="y"
            active={!finished && board.turn === 'y'}
            placed={blackDiscs}
            you={online && myColor === 'y'}
          />

          <div className={`c4__board-wrap${showEnd ? ' is-finished' : ''}`}>
            <div className="c4__stage" ref={stageRef}>
              <div className="c4__stage-glow" aria-hidden="true" />
              {sceneError ? (
                <p className="c4__stage-error">The 3D board needs WebGL. Use the column list below to play.</p>
              ) : null}
              {!sceneError ? (
                <span className="c4__stage-hint" aria-hidden="true">
                  Hover a column · Click to drop · Drag to turn
                </span>
              ) : null}
            </div>

            <div className="c4__sr" role="grid" aria-label="Connect 4 board">
              {Array.from({ length: ROWS * COLS }, (_, cell) => {
                const disc = board.board[cell]
                return (
                  <button
                    key={cell}
                    type="button"
                    role="gridcell"
                    aria-label={`Column ${(cell % COLS) + 1}, row ${ROWS - Math.floor(cell / COLS)}${
                      disc ? `, ${disc === 'r' ? 'red' : 'yellow'} disc` : ', empty'
                    }`}
                    onClick={() => drop(cell % COLS)}
                  />
                )
              })}
            </div>

            {showEnd ? (
              <div className="c4__end" role="dialog" aria-labelledby="c4-end-title" aria-describedby="c4-end-note">
                <div className="c4__end-card">
                  <span className={`c4__end-mark${endTone === 'draw' ? ' is-draw' : ''}`} aria-hidden="true">
                    {endTone === 'draw' ? (
                      <>
                        <span className="c4__end-disc is-r" />
                        <span className="c4__end-disc is-y" />
                      </>
                    ) : (
                      <span className={`c4__end-disc is-${endTone}`} />
                    )}
                  </span>
                  <span className="c4__eyebrow">game over</span>
                  <h2 className="c4__end-title" id="c4-end-title">
                    {endTitle}
                  </h2>
                  <p className="c4__end-note" id="c4-end-note">
                    {endNote}
                  </p>
                  <div className="c4__end-actions">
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
            color="r"
            active={!finished && board.turn === 'r'}
            placed={whiteDiscs}
            you={online && myColor === 'r'}
          />
        </section>

        <aside className="c4__side">
          <div className="c4__card c4__card--status">
            <span className="c4__eyebrow">game status</span>
            <p
              className={`c4__status${finished ? ' is-strong' : ''}`}
              aria-live="polite"
            >
              {label}
            </p>
          </div>

          <div className="c4__card">
            <span className="c4__eyebrow">last move</span>
            <p className={`c4__lastmove${last ? ' is-set' : ''}`}>{lastMoveLabel}</p>
          </div>

          {online && room ? (
            <div className="c4__card">
              <span className="c4__eyebrow">room</span>
              <div className="c4__room">
                <span className="c4__code">{room.code}</span>
                <span>{myColor ? `You are ${myColor === 'r' ? 'Red' : 'Yellow'}` : 'Spectating'}</span>
                <span>
                  {opponent?.name ? `${opponent.name} · ${opponent.online ? 'online' : 'away'}` : 'Waiting for an opponent'}
                </span>
                <RoomInvite game="connect4" gameName="Connect 4" roomCode={room.code} />
                <button type="button" className="ply-btn" onClick={leave}>
                  Leave
                </button>
              </div>
            </div>
          ) : null}

          {online ? null : (
            <div className="c4__card">
              <span className="c4__eyebrow">controls</span>
              <div className="c4__actions">
                <button type="button" className="ply-btn is-primary" onClick={restart}>
                  New game
                </button>
                <button type="button" className="ply-btn" onClick={undo} disabled={!history.length}>
                  Undo
                </button>
              </div>
            </div>
          )}

          {notice ? <p className="c4__note">{notice}</p> : null}
        </aside>
      </div>
      <VersusPopup room={room} seat={seat} />
    </div>
  )
}
