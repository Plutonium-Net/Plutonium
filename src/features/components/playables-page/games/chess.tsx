import { useEffect, useMemo, useRef, useState } from 'react'
import { useScheme } from '@/lib/scheme'
import {
  applyMove,
  drawReason,
  fileOf,
  inCheck,
  initialGame,
  legalMoves,
  rankOf,
  statusOf,
  type ChessState,
  type ChessStatus,
  type Color,
  type PieceType,
} from '@/features/lib/playables/chess'
import { createRoom, joinRoom, type RoomLink, type RoomSnapshot } from '@/features/lib/playables/rooms'
import { play } from '@/features/lib/playables/sound'
import { useAccount } from '@/features/hooks/use-account'
import RoomInvite from '../room-invite'
import VersusPopup from '../versus-popup'
import { ChessScene, type SceneLast } from './chess3d'
import './chess.css'

// Drawn as SVG rather than font glyphs: symbol fonts render chess pieces with
// wildly different weights and fall back inconsistently across machines.
// Font Awesome Free 6.7.2 chess icons, CC BY 4.0 (c) Fonticons, Inc.
// https://fontawesome.com/license/free - credit this set in the app's notices.
// The flat base, rounded heads and mitre slit match the reference set closely.
const PIECES: Record<PieceType, { width: number; d: string }> = {
  p: {
    width: 320,
    d: 'M215.5 224c29.2-18.4 48.5-50.9 48.5-88c0-57.4-46.6-104-104-104S56 78.6 56 136c0 37.1 19.4 69.6 48.5 88L96 224c-17.7 0-32 14.3-32 32c0 16.5 12.5 30 28.5 31.8L80 400l160 0L227.5 287.8c16-1.8 28.5-15.3 28.5-31.8c0-17.7-14.3-32-32-32l-8.5 0zM22.6 473.4c-4.2 4.2-6.6 10-6.6 16C16 501.9 26.1 512 38.6 512l242.7 0c12.5 0 22.6-10.1 22.6-22.6c0-6-2.4-11.8-6.6-16L256 432 64 432 22.6 473.4z',
  },
  r: {
    width: 448,
    d: 'M32 192L32 48c0-8.8 7.2-16 16-16l64 0c8.8 0 16 7.2 16 16l0 40c0 4.4 3.6 8 8 8l32 0c4.4 0 8-3.6 8-8l0-40c0-8.8 7.2-16 16-16l64 0c8.8 0 16 7.2 16 16l0 40c0 4.4 3.6 8 8 8l32 0c4.4 0 8-3.6 8-8l0-40c0-8.8 7.2-16 16-16l64 0c8.8 0 16 7.2 16 16l0 144c0 10.1-4.7 19.6-12.8 25.6L352 256l16 144L80 400 96 256 44.8 217.6C36.7 211.6 32 202.1 32 192zm176 96l32 0c8.8 0 16-7.2 16-16l0-48c0-17.7-14.3-32-32-32s-32 14.3-32 32l0 48c0 8.8 7.2 16 16 16zM22.6 473.4L64 432l320 0 41.4 41.4c4.2 4.2 6.6 10 6.6 16c0 12.5-10.1 22.6-22.6 22.6L38.6 512C26.1 512 16 501.9 16 489.4c0-6 2.4-11.8 6.6-16z',
  },
  n: {
    width: 448,
    d: 'M96 48L82.7 61.3C70.7 73.3 64 89.5 64 106.5l0 132.4c0 10.7 5.3 20.7 14.2 26.6l10.6 7c14.3 9.6 32.7 10.7 48.1 3l3.2-1.6c2.6-1.3 5-2.8 7.3-4.5l49.4-37c6.6-5 15.7-5 22.3 0c10.2 7.7 9.9 23.1-.7 30.3L90.4 350C73.9 361.3 64 380 64 400l320 0 28.9-159c2.1-11.3 3.1-22.8 3.1-34.3l0-14.7C416 86 330 0 224 0L83.8 0C72.9 0 64 8.9 64 19.8c0 7.5 4.2 14.3 10.9 17.7L96 48zm24 68a20 20 0 1 1 40 0 20 20 0 1 1 -40 0zM22.6 473.4c-4.2 4.2-6.6 10-6.6 16C16 501.9 26.1 512 38.6 512l370.7 0c12.5 0 22.6-10.1 22.6-22.6c0-6-2.4-11.8-6.6-16L384 432 64 432 22.6 473.4z',
  },
  b: {
    width: 320,
    d: 'M128 0C110.3 0 96 14.3 96 32c0 16.1 11.9 29.4 27.4 31.7C78.4 106.8 8 190 8 288c0 47.4 30.8 72.3 56 84.7L64 400l192 0 0-27.3c25.2-12.5 56-37.4 56-84.7c0-37.3-10.2-72.4-25.3-104.1l-99.4 99.4c-6.2 6.2-16.4 6.2-22.6 0s-6.2-16.4 0-22.6L270.8 154.6c-23.2-38.1-51.8-69.5-74.2-90.9C212.1 61.4 224 48.1 224 32c0-17.7-14.3-32-32-32L128 0zM48 432L6.6 473.4c-4.2 4.2-6.6 10-6.6 16C0 501.9 10.1 512 22.6 512l274.7 0c12.5 0 22.6-10.1 22.6-22.6c0-6-2.4-11.8-6.6-16L272 432 48 432z',
  },
  q: {
    width: 512,
    d: 'M256 0a56 56 0 1 1 0 112A56 56 0 1 1 256 0zM134.1 143.8c3.3-13 15-23.8 30.2-23.8c12.3 0 22.6 7.2 27.7 17c12 23.2 36.2 39 64 39s52-15.8 64-39c5.1-9.8 15.4-17 27.7-17c15.3 0 27 10.8 30.2 23.8c7 27.8 32.2 48.3 62.1 48.3c10.8 0 21-2.7 29.8-7.4c8.4-4.4 18.9-4.5 27.6 .9c13 8 17.1 25 9.2 38L399.7 400 384 400l-40.4 0-175.1 0L128 400l-15.7 0L5.4 223.6c-7.9-13-3.8-30 9.2-38c8.7-5.3 19.2-5.3 27.6-.9c8.9 4.7 19 7.4 29.8 7.4c29.9 0 55.1-20.5 62.1-48.3zM256 224s0 0 0 0s0 0 0 0s0 0 0 0zM112 432l288 0 41.4 41.4c4.2 4.2 6.6 10 6.6 16c0 12.5-10.1 22.6-22.6 22.6L86.6 512C74.1 512 64 501.9 64 489.4c0-6 2.4-11.8 6.6-16L112 432z',
  },
  k: {
    width: 448,
    d: 'M224 0c17.7 0 32 14.3 32 32l0 16 16 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-16 0 0 48 152 0c22.1 0 40 17.9 40 40c0 5.3-1 10.5-3.1 15.4L368 400 80 400 3.1 215.4C1 210.5 0 205.3 0 200c0-22.1 17.9-40 40-40l152 0 0-48-16 0c-17.7 0-32-14.3-32-32s14.3-32 32-32l16 0 0-16c0-17.7 14.3-32 32-32zM38.6 473.4L80 432l288 0 41.4 41.4c4.2 4.2 6.6 10 6.6 16c0 12.5-10.1 22.6-22.6 22.6L54.6 512C42.1 512 32 501.9 32 489.4c0-6 2.4-11.8 6.6-16z',
  },
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']

const PROMOTIONS: PieceType[] = ['q', 'r', 'b', 'n']

function squareName(sq: number) {
  return `${FILES[fileOf(sq)]}${8 - rankOf(sq)}`
}

const PIECE_ORDER: PieceType[] = ['q', 'r', 'b', 'n', 'p']
const PIECE_VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
const START_COUNTS: Record<Color, Record<PieceType, number>> = {
  w: { p: 8, r: 2, n: 2, b: 2, q: 1, k: 1 },
  b: { p: 8, r: 2, n: 2, b: 2, q: 1, k: 1 },
}

function PieceGlyph({ type, color }: { type: PieceType; color: Color }) {
  return (
    <svg viewBox="0 0 512 512" className={`chess__tray-piece is-${color}`} aria-hidden="true">
      <g transform={`translate(${(512 - PIECES[type].width) / 2} 0)`}>
        <path d={PIECES[type].d} />
      </g>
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
  color: Color
  active: boolean
  captured: PieceType[]
  edge: number
  you: boolean
}) {
  return (
    <div className={`chess__player${active ? ' is-active' : ''}`}>
      <span className="chess__player-info">
        <span className={`chess__player-mark is-${color}`} />
        <span className="chess__player-name">{color === 'w' ? 'White' : 'Black'}</span>
        {you && <span className="chess__player-tag">you</span>}
        {active && <span className="chess__player-turn">to move</span>}
      </span>
      <span className="chess__player-tray" aria-hidden="true">
        {captured.map((type, index) => (
          <PieceGlyph key={`${type}-${index}`} type={type} color={color === 'w' ? 'b' : 'w'} />
        ))}
        {edge > 0 && <span className="chess__player-edge">+{edge}</span>}
      </span>
    </div>
  )
}

export default function ChessGame({
  initialCode = '',
  initialKey = 0,
}: {
  initialCode?: string
  initialKey?: number
}) {
  const { user } = useAccount()

  const [mode, setMode] = useState<'local' | 'online'>('local')
  const [game, setGame] = useState<ChessState>(initialGame)
  const [history, setHistory] = useState<ChessState[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [last, setLast] = useState<SceneLast | null>(null)
  const [promoting, setPromoting] = useState<{ from: number; to: number } | null>(null)

  const [room, setRoom] = useState<RoomSnapshot | null>(null)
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
  const status: ChessStatus = online && room ? (room.status as ChessStatus) : statusOf(board, moves)
  const reason = status === 'draw' ? drawReason(board) : null
  const finished = status === 'checkmate' || status === 'stalemate' || status === 'draw'

  const myColor: Color | null = seat === 0 ? 'w' : seat === 1 ? 'b' : null
  const myTurn = !online || (myColor !== null && board.turn === myColor)

  // The view always turns to the side to move: White at the bottom on White's
  // turn, then a 180° turn to Black at the bottom on Black's turn, on both
  // players' screens. The square list follows the same order.
  const flipped = board.turn === 'b'

  const targets = useMemo(
    () => (selected === null ? [] : moves.filter((move) => move.from === selected)),
    [moves, selected],
  )

  const scheme = useScheme()
  const stageRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<ChessScene | null>(null)
  const onSquareRef = useRef(onSquare)
  onSquareRef.current = onSquare
  const [sceneError, setSceneError] = useState(false)

  useEffect(() => {
    if (!stageRef.current) return
    let scene: ChessScene | null = null
    try {
      scene = new ChessScene(stageRef.current, { onSquare: (sq) => onSquareRef.current(sq) })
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

  const checking = inCheck(board)
  const kingSquare = checking
    ? board.board.findIndex((piece) => piece?.type === 'k' && piece.color === board.turn)
    : -1

  useEffect(() => {
    sceneRef.current?.update({
      board: board.board,
      flipped,
      selected,
      targets: targets.map((move) => ({
        to: move.to,
        capture: Boolean(board.board[move.to] || move.enPassant),
      })),
      last,
      checkSquare: kingSquare,
      interactive: !finished && myTurn,
      finished,
    })
  }, [board, flipped, selected, targets, last, kingSquare, finished, myTurn])

  const opponent = room ? room.seats.find((entry) => entry.seat !== seat) : undefined

  function leave() {
    const current = link.current
    link.current = null
    current?.close()
    setRoom(null)
    setSeat(null)
    setSelected(null)
    setPromoting(null)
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

    link.current = joinRoom<ChessState>(code, 'chess', {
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
            ply: echo.ply,
            captured: echo.captured ?? null,
            promotion: echo.promotion ?? null,
          })
          if (echo.promotion) play('promote')
          else if (echo.captured != null && echo.captured !== echo.to) play('enpassant')
          else if (echo.captured != null) play('capture')
          else play('move')
          if (snapshot.status === 'checkmate') play('win')
          else if (snapshot.status === 'stalemate' || snapshot.status === 'draw') play('draw')
          else if (snapshot.status === 'check') play('check')
        }
        setSelected(null)
        setPromoting(null)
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
      connect(await createRoom('chess'))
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

  function commit(from: number, to: number, promotion?: PieceType) {
    if (online) {
      link.current?.move({ from, to, promotion })
      setSelected(null)
      setPromoting(null)
      return
    }

    const move = moves.find(
      (candidate) => candidate.from === from && candidate.to === to && (!promotion || candidate.promotion === promotion),
    )
    if (!move) return

    const captured = move.capture ? (move.enPassant ? to + (game.turn === 'w' ? 8 : -8) : to) : null
    const promoted = move.promotion ?? null
    const next = applyMove(game, move)

    setHistory((past) => [...past, game])
    setGame(next)
    setLast({ from, to, ply: (last?.ply ?? 0) + 1, captured, promotion: promoted })
    setSelected(null)
    setPromoting(null)

    if (promoted) play('promote')
    else if (move.enPassant) play('enpassant')
    else if (captured !== null) play('capture')
    else if (move.castle) play('castle')
    else play('move')

    const after = statusOf(next, legalMoves(next))
    if (after === 'checkmate') play('win')
    else if (after === 'stalemate' || after === 'draw') play('draw')
    else if (after === 'check') play('check')
  }

  function onSquare(sq: number) {
    if (finished || !myTurn) return

    const target = targets.find((move) => move.to === sq)
    if (target && selected !== null) {
      if (targets.some((move) => move.to === sq && move.promotion)) {
        setPromoting({ from: selected, to: sq })
        play('chime')
        return
      }
      commit(selected, sq)
      return
    }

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
    setPromoting(null)
  }

  const side = board.turn === 'w' ? 'White' : 'Black'
  let label: string
  if (status === 'checkmate') {
    label = `${board.turn === 'w' ? 'Black' : 'White'} wins by checkmate`
  } else if (status === 'stalemate') {
    label = 'Draw · stalemate'
  } else if (status === 'draw') {
    label = `Draw · ${
      reason === 'fifty-move' ? 'fifty-move rule' : reason === 'threefold' ? 'threefold repetition' : 'insufficient material'
    }`
  } else if (online && room) {
    if (myColor === null) label = `${side} to move · spectating`
    else if (board.turn === myColor) label = status === 'check' ? 'Your move · check' : 'Your move'
    else label = `Waiting for ${board.turn === 'w' ? 'White' : 'Black'}`
  } else {
    label = status === 'check' ? `${side} to move · check` : `${side} to move`
  }

  let endTitle = ''
  let endNote = ''
  let endTone: Color | 'draw' = 'draw'
  if (status === 'checkmate') {
    const winner: Color = board.turn === 'w' ? 'b' : 'w'
    endTone = winner
    const winnerName = winner === 'w' ? 'White' : 'Black'
    if (online && myColor !== null) endTitle = winner === myColor ? 'You win' : 'You lose'
    else endTitle = `${winnerName} wins`
    endNote = 'By checkmate'
  } else if (status === 'stalemate') {
    endTitle = 'Draw'
    endNote = 'By stalemate'
  } else if (status === 'draw') {
    endTitle = 'Draw'
    endNote =
      reason === 'fifty-move'
        ? 'By the fifty-move rule'
        : reason === 'threefold'
          ? 'By threefold repetition'
          : 'By insufficient material'
  }

  const counts: Record<Color, Record<PieceType, number>> = {
    w: { p: 0, r: 0, n: 0, b: 0, q: 0, k: 0 },
    b: { p: 0, r: 0, n: 0, b: 0, q: 0, k: 0 },
  }
  let whiteMaterial = 0
  let blackMaterial = 0
  for (const piece of board.board) {
    if (!piece) continue
    counts[piece.color][piece.type] += 1
    if (piece.color === 'w') whiteMaterial += PIECE_VALUE[piece.type]
    else blackMaterial += PIECE_VALUE[piece.type]
  }
  const capturedBy: Record<Color, PieceType[]> = { w: [], b: [] }
  for (const taker of ['w', 'b'] as Color[]) {
    const taken: Color = taker === 'w' ? 'b' : 'w'
    for (const type of PIECE_ORDER) {
      const lost = Math.max(0, START_COUNTS[taken][type] - counts[taken][type])
      for (let index = 0; index < lost; index += 1) capturedBy[taker].push(type)
    }
  }
  const whiteEdge = whiteMaterial - blackMaterial
  const bottomColor: Color = flipped ? 'b' : 'w'
  const topColor: Color = flipped ? 'w' : 'b'

  return (
    <div className="ply-game chess">
      <header className="chess__top">
        <div className="chess__modes" role="group" aria-label="Chess mode">
          <button
            type="button"
            className={`chess__mode${online ? '' : ' is-active'}`}
            aria-pressed={!online}
            onClick={() => setMode('local')}
          >
            Local Game
          </button>
          <button
            type="button"
            className={`chess__mode${online ? ' is-active' : ''}`}
            aria-pressed={online}
            onClick={() => setMode('online')}
          >
            Online
          </button>
        </div>
        <span className="chess__top-tag">{online ? 'online room' : 'same screen'}</span>
      </header>

      {online && !user ? (
        <p className="chess__note">Sign in to play online. Local Game works without an account.</p>
      ) : null}

      {online && user && !room ? (
        <div className="chess__join">
          <button type="button" className="ply-btn is-primary" onClick={host} disabled={busy}>
            {busy ? 'Opening…' : 'Create room'}
          </button>
          <form
            className="chess__join-row"
            onSubmit={(event) => {
              event.preventDefault()
              join()
            }}
          >
            <input
              className="chess__join-input"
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

      <div className="chess__layout">
        <section className="chess__table" aria-label="Chess table">
          <PlayerBar
            color={topColor}
            active={!finished && board.turn === topColor}
            captured={capturedBy[topColor]}
            edge={topColor === 'w' ? whiteEdge : -whiteEdge}
            you={online && myColor === topColor}
          />

          <div className={`chess__board-wrap${finished ? ' is-finished' : ''}`}>
            <div className="chess__stage" ref={stageRef}>
              <div className="chess__stage-glow" aria-hidden="true" />
              {sceneError ? (
                <p className="chess__stage-error">The 3D board needs WebGL. Use the square list below to play.</p>
              ) : null}
              {!sceneError ? (
                <span className="chess__stage-hint" aria-hidden="true">Drag to turn · Scroll to zoom</span>
              ) : null}
            </div>

            <div className="chess__sr" role="grid" aria-label="Chess board">
              {Array.from({ length: 64 }, (_, index) => {
                const sq = flipped ? 63 - index : index
                const piece = board.board[sq]
                return (
                  <button
                    key={sq}
                    type="button"
                    role="gridcell"
                    data-square={sq}
                    aria-label={`${squareName(sq)}${piece ? ` ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ''}`}
                    onClick={() => onSquare(sq)}
                  />
                )
              })}
            </div>

            {promoting ? (
              <div className="chess__promo" role="group" aria-label="Promote to">
                <span className="chess__promo-title">Promote pawn</span>
                <div className="chess__promo-row">
                  {PROMOTIONS.map((type) => (
                    <button
                      key={type}
                      type="button"
                      className="chess__promo-btn"
                      aria-label={`Promote to ${type}`}
                      onClick={() => commit(promoting.from, promoting.to, type)}
                    >
                      <svg viewBox="0 0 512 512" className="chess__piece is-w" aria-hidden="true">
                        <g transform={`translate(${(512 - PIECES[type].width) / 2} 0)`}>
                          <path d={PIECES[type].d} />
                        </g>
                      </svg>
                    </button>
                  ))}
                </div>
                <button type="button" className="chess__promo-cancel" onClick={() => setPromoting(null)}>
                  Cancel
                </button>
              </div>
            ) : null}

            {finished ? (
              <div className="chess__end" role="dialog" aria-labelledby="chess-end-title" aria-describedby="chess-end-note">
                <div className="chess__end-card">
                  <span className={`chess__end-mark${endTone === 'draw' ? ' is-draw' : ''}`} aria-hidden="true">
                    {endTone === 'draw' ? (
                      <>
                        <span className="chess__end-dot is-w" />
                        <span className="chess__end-dot is-b" />
                      </>
                    ) : (
                      <svg viewBox="0 0 512 512" className={`chess__end-piece is-${endTone}`}>
                        <g transform={`translate(${(512 - PIECES.k.width) / 2} 0)`}>
                          <path d={PIECES.k.d} />
                        </g>
                      </svg>
                    )}
                  </span>
                  <span className="chess__eyebrow">game over</span>
                  <h2 className="chess__end-title" id="chess-end-title">
                    {endTitle}
                  </h2>
                  <p className="chess__end-note" id="chess-end-note">
                    {endNote}
                  </p>
                  <div className="chess__end-actions">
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
            edge={bottomColor === 'w' ? whiteEdge : -whiteEdge}
            you={online && myColor === bottomColor}
          />
        </section>

        <aside className="chess__side">
          <div className="chess__card chess__card--status">
            <span className="chess__eyebrow">game status</span>
            <p
              className={`chess__status${finished || status === 'check' ? ' is-strong' : ''}`}
              aria-live="polite"
            >
              {label}
            </p>
          </div>

          <div className="chess__card">
            <span className="chess__eyebrow">last move</span>
            <p className={`chess__lastmove${last ? ' is-set' : ''}`}>
              {last ? `${squareName(last.from)} to ${squareName(last.to)}` : 'Make the first move'}
            </p>
          </div>

          {online && room ? (
            <div className="chess__card">
              <span className="chess__eyebrow">room</span>
              <div className="chess__room">
                <span className="chess__code">{room.code}</span>
                <span>{myColor ? `You are ${myColor === 'w' ? 'White' : 'Black'}` : 'Spectating'}</span>
                <span>
                  {opponent?.name ? `${opponent.name} · ${opponent.online ? 'online' : 'away'}` : 'Waiting for an opponent'}
                </span>
                <RoomInvite game="chess" gameName="Chess" roomCode={room.code} />
                <button type="button" className="ply-btn" onClick={leave}>
                  Leave
                </button>
              </div>
            </div>
          ) : null}

          {online ? null : (
            <div className="chess__card">
              <span className="chess__eyebrow">controls</span>
              <div className="chess__actions">
                <button type="button" className="ply-btn is-primary" onClick={restart}>
                  New game
                </button>
                <button type="button" className="ply-btn" onClick={undo} disabled={!history.length}>
                  Undo
                </button>
              </div>
            </div>
          )}

          {notice ? <p className="chess__note">{notice}</p> : null}
        </aside>
      </div>
      <VersusPopup room={room} seat={seat} />
    </div>
  )
}
