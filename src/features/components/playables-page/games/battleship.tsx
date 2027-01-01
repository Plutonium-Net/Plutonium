import { useEffect, useRef, useState } from 'react'
import { useScheme } from '@/lib/scheme'
import {
  CELLS,
  SHIPS,
  SIZE,
  clearFleet,
  fire as fireAt,
  initialGame,
  nextShip,
  otherSeat,
  placeShip,
  randomFleet,
  readyUp,
  setFleet,
  shipsAfloat,
  sunkShips,
  type BattleshipState,
  type Fleet,
  type Shot,
} from '@/features/lib/playables/battleship'
import { createRoom, joinRoom, type RoomLink, type RoomSnapshot } from '@/features/lib/playables/rooms'
import { useAccount } from '@/features/hooks/use-account'
import { play } from '@/features/lib/playables/sound'
import RoomInvite from '../room-invite'
import VersusPopup from '../versus-popup'
import { BattleshipScene, type BsSceneState } from './battleship3d'
import './battleship.css'

function PlayerBar({
  seat,
  active,
  afloat,
  you,
}: {
  seat: number
  active: boolean
  afloat: number | null
  you: boolean
}) {
  const tone = seat === 0 ? 'a' : 'b'
  return (
    <div className={`bat__player${active ? ' is-active' : ''}`}>
      <span className="bat__player-info">
        <span className={`bat__player-mark is-${tone}`} />
        <span className="bat__player-name">Player {seat + 1}</span>
        {you && <span className="bat__player-tag">you</span>}
        {active && <span className="bat__player-turn">to move</span>}
      </span>
      <span className="bat__player-tray" aria-hidden="true">
        {afloat === null
          ? null
          : Array.from({ length: SHIPS.length }, (_, index) => (
              <span key={index} className={`bat__tray-ship${index < afloat ? ' is-afloat' : ''}`} />
            ))}
      </span>
    </div>
  )
}

export default function BattleshipGame({
  initialCode = '',
  initialKey = 0,
}: {
  initialCode?: string
  initialKey?: number
}) {
  const { user } = useAccount()

  const [mode, setMode] = useState<'local' | 'online'>('local')
  const [game, setGame] = useState<BattleshipState>(initialGame)
  const [active, setActive] = useState(0)
  const [horizontal, setHorizontal] = useState(true)
  const [message, setMessage] = useState('')
  const [awaitingPass, setAwaitingPass] = useState(false)
  const [lastShot, setLastShot] = useState<{ label: string; hit: boolean } | null>(null)

  const [room, setRoom] = useState<RoomSnapshot<BattleshipState> | null>(null)
  const [seat, setSeat] = useState<number | null>(null)
  const [joinCode, setJoinCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const link = useRef<RoomLink | null>(null)

  const stageRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<BattleshipScene | null>(null)
  const [sceneError, setSceneError] = useState(false)
  const onPlaceRef = useRef<(cell: number) => void>(() => {})
  const onFireRef = useRef<(cell: number) => void>(() => {})
  const onRotateRef = useRef<() => void>(() => {})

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

  const scheme = useScheme()

  useEffect(() => {
    if (!stageRef.current) return
    let scene: BattleshipScene | null = null
    try {
      scene = new BattleshipScene(stageRef.current, {
        onPlace: (cell) => onPlaceRef.current(cell),
        onFire: (cell) => onFireRef.current(cell),
        onRotate: () => onRotateRef.current(),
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

  const online = mode === 'online'
  const board = online && room ? room.state : game
  const finished = board.phase === 'won'
  const viewer = online ? seat : active
  const placing = board.phase === 'place'
  const spectating = online && seat === null
  const canPlace = viewer !== null && placing && !board.ready[viewer]
  const myFleet = viewer === null ? [] : board.fleets[viewer]
  const theirFleet = viewer === null ? [] : board.fleets[otherSeat(viewer)]
  const myShots = viewer === null ? [] : board.shots[viewer]
  const incoming = viewer === null ? [] : board.shots[otherSeat(viewer)]
  const myTurn =
    board.phase === 'battle' &&
    (online ? seat !== null && board.turn === (seat === 0 ? 'a' : 'b') : !awaitingPass)
  const opponent = room ? room.seats.find((entry) => entry.seat !== seat) : undefined
  const next = viewer === null ? null : nextShip(board, viewer)

  const sceneReady = myTurn && !finished && (online || !awaitingPass)

  useEffect(() => {
    // One case: the tray holds this player's fleet and incoming pins, and the
    // standing lid is the pin board for this player's own shots.
    const fleet = viewer === null ? [] : myFleet
    let trayShots: Shot[] = []
    let lidShots: Shot[] = []
    if (viewer === null) {
      trayShots = board.shots[1]
      lidShots = board.shots[0]
    } else if (!placing) {
      trayShots = incoming
      lidShots = myShots
    }
    const state: BsSceneState = {
      phase: board.phase,
      fleet,
      trayShots,
      lidShots,
      nextShip: next ? { name: next.name, size: next.size } : null,
      horizontal,
      canPlace,
      canFire: sceneReady,
    }
    sceneRef.current?.update(state)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board, active, horizontal, online, awaitingPass, seat, placing, canPlace, sceneReady, next])

  function leave() {
    const current = link.current
    link.current = null
    current?.close()
    setRoom(null)
    setSeat(null)
    setNotice(null)
    setMessage('')
    setAwaitingPass(false)
    setLastShot(null)
  }

  function connect(code: string) {
    if (!user) {
      setNotice('Sign in to play online.')
      return
    }

    leave()
    setBusy(true)
    setNotice(null)

    link.current = joinRoom<BattleshipState>(code, 'battleship', {
      onOpen: () => setBusy(false),
      onSeat: (assigned, snapshot) => {
        setBusy(false)
        setSeat(assigned)
        setRoom(snapshot)
        if (assigned === null) setNotice('This room is full. You are watching as a spectator.')
      },
      onSnapshot: (snapshot, echo) => {
        setRoom(snapshot)
        setMessage('')
        if (!echo) return
        if (echo.fired) {
          if (typeof echo.cell === 'number') {
            setLastShot({
              label: `Column ${(echo.cell % SIZE) + 1} · row ${Math.floor(echo.cell / SIZE) + 1}`,
              hit: Boolean(echo.hit),
            })
          }
          if (echo.hit) play(echo.sunk ? 'sink' : 'hit')
          else play('miss')
          if (snapshot.state.phase === 'won') play('win')
        } else {
          play('select')
        }
      },
      onError: (text) => {
        setBusy(false)
        setNotice(text)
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
      connect(await createRoom('battleship'))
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

  function place(cell: number) {
    if (viewer === null || !canPlace) return
    if (online) {
      link.current?.move({ start: cell, horizontal })
      return
    }
    const nextState = placeShip(game, viewer, cell, horizontal)
    if (!nextState) {
      play('error')
      return
    }
    setGame(nextState)
    setMessage('')
    play('select')
  }

  function shuffle() {
    if (viewer === null || !canPlace) return
    const fleet = randomFleet()
    if (online) {
      link.current?.move({ fleet })
      return
    }
    const nextState = setFleet(game, viewer, fleet)
    if (!nextState) return
    setGame(nextState)
    setMessage('')
    play('select')
  }

  function wipe() {
    if (viewer === null || !canPlace) return
    if (online) {
      link.current?.move({ clear: true })
      return
    }
    const nextState = clearFleet(game, viewer)
    if (!nextState) return
    setGame(nextState)
    setMessage('')
    play('select')
  }

  function ready(fleet: Fleet) {
    if (viewer === null) return
    if (fleet.length < SHIPS.length) return
    if (online) {
      link.current?.move({ ready: true })
      return
    }

    const nextState = readyUp(game, viewer)
    if (!nextState) return
    setGame(nextState)
    setMessage('')
    play('select')

    if (viewer === 0) {
      setActive(1)
    } else {
      setActive(0)
      setAwaitingPass(false)
    }
  }

  function fire(cell: number) {
    if (viewer === null || finished) return

    if (online) {
      if (!myTurn) return
      link.current?.move({ cell })
      return
    }

    if (awaitingPass || board.phase !== 'battle') return
    const nextState = fireAt(game, viewer, cell)
    if (!nextState) return

    const target = otherSeat(viewer)
    const hitShip = game.fleets[target].find((ship) => ship.cells.includes(cell))
    const destroyed = hitShip && sunkShips(game.fleets[target], nextState.shots[viewer]).includes(hitShip)

    setGame(nextState)
    setLastShot({
      label: `Column ${(cell % SIZE) + 1} · row ${Math.floor(cell / SIZE) + 1}`,
      hit: Boolean(hitShip),
    })
    setMessage(destroyed ? `Hit · ${hitShip.name} sunk.` : hitShip ? 'Hit.' : 'Miss.')

    if (destroyed) play('sink')
    else play(hitShip ? 'hit' : 'miss')

    if (nextState.phase === 'won') play('win')
    else setAwaitingPass(true)
  }

  function passTurn() {
    setActive(otherSeat(active))
    setAwaitingPass(false)
    setMessage('')
  }

  function restart() {
    play('select')
    setGame(initialGame())
    setActive(0)
    setHorizontal(true)
    setMessage('')
    setAwaitingPass(false)
    setLastShot(null)
  }

  onPlaceRef.current = place
  onFireRef.current = fire
  onRotateRef.current = () => {
    if (!canPlace) return
    setHorizontal((value) => !value)
    play('select')
  }

  const afloatOf = (s: number): number | null => {
    if (!online || viewer === s) return shipsAfloat(board.fleets[s], board.shots[otherSeat(s)])
    return null
  }

  let activeSeat: number | null = null
  if (placing) {
    if (!online) activeSeat = active
    else if (seat !== null && !board.ready[seat]) activeSeat = seat
  } else if (!finished) {
    if (!online) activeSeat = awaitingPass ? active : board.turn === 'a' ? 0 : 1
    else activeSeat = board.turn === 'a' ? 0 : 1
  }

  let label: string
  if (finished) {
    if (!online || seat === null) label = `Player ${(board.winner ?? 0) + 1} wins · fleet destroyed`
    else label = board.winner === seat ? 'You win · enemy fleet destroyed' : 'You lose · your fleet is gone'
  } else if (placing) {
    if (!online) {
      label = `Player ${active + 1} · place your fleet${next ? ` · ${next.name} (${next.size})` : ' · ready'}`
    } else if (seat === null) {
      label = 'Spectating · fleets are being placed'
    } else if (board.ready[seat]) {
      label = 'Fleet ready · waiting for the other player'
    } else {
      label = next ? `Place your ${next.name} (${next.size})` : 'Fleet placed · ready when you are'
    }
  } else if (awaitingPass) {
    label = `Player ${active + 1} fired · pass the device`
  } else if (!online) {
    label = `Player ${active + 1} · fire at Player ${otherSeat(active) + 1}`
  } else if (seat === null) {
    label = `${board.turn === 'a' ? 'Player 1' : 'Player 2'} to fire`
  } else if (myTurn) {
    label = 'Your move · fire at the enemy grid'
  } else {
    label = 'Waiting for the other player'
  }

  let fleetLabel: string
  if (placing) {
    if (viewer === null) fleetLabel = 'Waiting for both fleets'
    else fleetLabel = `${myFleet.length}/${SHIPS.length} ships placed · ${horizontal ? 'horizontal' : 'vertical'}`
  } else if (viewer === null) {
    fleetLabel = 'Spectating'
  } else if (!online) {
    fleetLabel = `Afloat · Player ${active + 1}: ${shipsAfloat(
      board.fleets[active],
      board.shots[otherSeat(active)],
    )} · Player ${otherSeat(active) + 1}: ${shipsAfloat(
      board.fleets[otherSeat(active)],
      board.shots[active],
    )}`
  } else {
    const mine = shipsAfloat(myFleet, incoming)
    const theirs = theirFleet.length
      ? ` · opponent: ${shipsAfloat(theirFleet, myShots)}`
      : ''
    fleetLabel = `Afloat · you: ${mine}${theirs}`
  }

  let endTitle = ''
  let endTone: 'a' | 'b' | 'pass' = 'pass'
  let endNote = ''
  if (finished && board.winner !== null) {
    endTone = board.winner === 0 ? 'a' : 'b'
    const winnerName = `Player ${board.winner + 1}`
    if (online && seat !== null) {
      const won = board.winner === seat
      endTitle = won ? 'You win' : 'You lose'
      endNote = won ? 'Enemy fleet destroyed' : 'Your fleet is gone'
    } else {
      endTitle = `${winnerName} wins`
      endNote = 'Fleet destroyed'
    }
  }

  const showPass = !online && !placing && !finished && awaitingPass
  const lastShotLabel = lastShot
    ? `${lastShot.label} · ${lastShot.hit ? 'Hit' : 'Miss'}`
    : 'No shots yet'

  let hint = 'Drag to turn'
  if (placing && canPlace) hint = 'Click a square to place · Rotate for vertical · Drag to turn'
  else if (!placing && myTurn && !finished) hint = 'Click a pin hole on the lid to fire · Drag to turn'

  function srClick(cell: number) {
    if (canPlace) place(cell)
    else if (myTurn && !finished && !awaitingPass && !spectating) fire(cell)
  }

  return (
    <div className="ply-game bs">
      <header className="bat__top">
        <div className="bat__modes" role="group" aria-label="Battleship mode">
          <button
            type="button"
            className={`bat__mode${online ? '' : ' is-active'}`}
            aria-pressed={!online}
            onClick={() => {
              play('select')
              setMode('local')
            }}
          >
            Local Game
          </button>
          <button
            type="button"
            className={`bat__mode${online ? ' is-active' : ''}`}
            aria-pressed={online}
            onClick={() => {
              play('select')
              setMode('online')
            }}
          >
            Online
          </button>
        </div>
        <span className="bat__top-tag">{online ? 'online room' : 'same screen'}</span>
      </header>

      {online && !user ? (
        <p className="bat__note">Sign in to play online. Local Game works without an account.</p>
      ) : null}

      {online && user && !room ? (
        <div className="bat__join">
          <button type="button" className="ply-btn is-primary" onClick={host} disabled={busy}>
            {busy ? 'Opening…' : 'Create room'}
          </button>
          <form
            className="bat__join-row"
            onSubmit={(event) => {
              event.preventDefault()
              join()
            }}
          >
            <input
              className="bat__join-input"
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

      <div className="bat__layout">
        <section className="bat__table" aria-label="Battleship table">
          <PlayerBar seat={1} active={activeSeat === 1} afloat={afloatOf(1)} you={online && seat === 1} />

          <div className={`bat__board-wrap${finished ? ' is-finished' : ''}${showPass ? ' is-pass' : ''}`}>
            <div className="bat__stage" ref={stageRef}>
              <div className="bat__stage-glow" aria-hidden="true" />
              {sceneError ? (
                <p className="bat__stage-error">The 3D table needs WebGL. Use the square list below to play.</p>
              ) : null}
              {!sceneError ? (
                <span className="bat__stage-hint" aria-hidden="true">
                  {hint}
                </span>
              ) : null}
            </div>

            <div className="bat__sr" role="grid" aria-label="Battleship board">
              {Array.from({ length: CELLS }, (_, cell) => {
                const shot = incoming.find((entry) => entry.cell === cell) ?? myShots.find((entry) => entry.cell === cell)
                return (
                  <button
                    key={cell}
                    type="button"
                    role="gridcell"
                    aria-label={`Column ${(cell % SIZE) + 1}, row ${Math.floor(cell / SIZE) + 1}${
                      shot ? (shot.hit ? ', hit' : ', miss') : ', empty'
                    }`}
                    disabled={!(canPlace || (myTurn && !finished && !awaitingPass && !spectating))}
                    onClick={() => srClick(cell)}
                  />
                )
              })}
            </div>

            {showPass ? (
              <div className="bat__end" role="dialog" aria-labelledby="bat-pass-title">
                <div className="bat__end-card">
                  <span className="bat__end-mark is-pass" aria-hidden="true">
                    <span className="bat__end-disc is-a" />
                    <span className="bat__end-disc is-b" />
                  </span>
                  <span className="bat__eyebrow">hot seat</span>
                  <h2 className="bat__end-title" id="bat-pass-title">
                    Pass to Player {otherSeat(active) + 1}
                  </h2>
                  <p className="bat__end-note">
                    {message ? `${message} ` : ''}Hand the screen to Player {otherSeat(active) + 1}, then press accept.
                  </p>
                  <div className="bat__end-actions">
                    <button type="button" className="ply-btn is-primary" onClick={passTurn}>
                      Accept · Player {otherSeat(active) + 1}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {finished ? (
              <div className="bat__end" role="dialog" aria-labelledby="bat-end-title" aria-describedby="bat-end-note">
                <div className="bat__end-card">
                  <span className={`bat__end-mark is-${endTone}`} aria-hidden="true">
                    <span className={`bat__end-disc is-${endTone}`} />
                  </span>
                  <span className="bat__eyebrow">game over</span>
                  <h2 className="bat__end-title" id="bat-end-title">
                    {endTitle}
                  </h2>
                  <p className="bat__end-note" id="bat-end-note">
                    {endNote}
                  </p>
                  <div className="bat__end-actions">
                    {online ? (
                      <button type="button" className="ply-btn" onClick={leave}>
                        Leave room
                      </button>
                    ) : (
                      <button type="button" className="ply-btn is-primary" onClick={restart}>
                        New game
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <PlayerBar seat={0} active={activeSeat === 0} afloat={afloatOf(0)} you={online && seat === 0} />
        </section>

        <aside className="bat__side">
          <div className="bat__card bat__card--status">
            <span className="bat__eyebrow">game status</span>
            <p className={`bat__status${finished ? ' is-strong' : ''}`} aria-live="polite">
              {label}
            </p>
          </div>

          <div className="bat__card">
            <span className="bat__eyebrow">fleet</span>
            <p className="bat__lastmove is-set">{fleetLabel}</p>
          </div>

          <div className="bat__card">
            <span className="bat__eyebrow">last shot</span>
            <p className={`bat__lastmove${lastShot ? ' is-set' : ''}`}>{lastShotLabel}</p>
            {message ? <p className="bat__shot">{message}</p> : null}
          </div>

          {online && room ? (
            <div className="bat__card">
              <span className="bat__eyebrow">room</span>
              <div className="bat__room">
                <span className="bat__code">{room.code}</span>
                <span>{seat === null ? 'Spectating' : `You are Player ${seat + 1}`}</span>
                <span>
                  {opponent?.name ? `${opponent.name} · ${opponent.online ? 'online' : 'away'}` : 'Waiting for an opponent'}
                </span>
                <RoomInvite game="battleship" gameName="Battleship" roomCode={room.code} />
                <button type="button" className="ply-btn" onClick={leave}>
                  Leave
                </button>
              </div>
            </div>
          ) : null}

          <div className="bat__card">
            <span className="bat__eyebrow">controls</span>
            <div className="bat__actions">
              {canPlace ? (
                <>
                  <button
                    type="button"
                    className="ply-btn"
                    onClick={() => {
                      play('select')
                      setHorizontal(!horizontal)
                    }}
                  >
                    Rotate
                  </button>
                  <button type="button" className="ply-btn" onClick={shuffle}>
                    Random
                  </button>
                  <button type="button" className="ply-btn" onClick={wipe} disabled={!myFleet.length}>
                    Clear
                  </button>
                  <button
                    type="button"
                    className="ply-btn is-primary"
                    onClick={() => ready(myFleet)}
                    disabled={myFleet.length < SHIPS.length}
                  >
                    {online ? 'Ready' : active === 0 ? 'Next player' : 'Start battle'}
                  </button>
                </>
              ) : null}
              {showPass ? (
                <button type="button" className="ply-btn is-primary" onClick={passTurn}>
                  Accept · Player {otherSeat(active) + 1}
                </button>
              ) : null}
              {!online ? (
                <button type="button" className="ply-btn" onClick={restart}>
                  New game
                </button>
              ) : null}
            </div>
          </div>

          {online && viewer !== null && placing && !canPlace ? (
            <p className="bat__note">Waiting for the other player to finish placing.</p>
          ) : null}
          {notice ? <p className="bat__note">{notice}</p> : null}
        </aside>
      </div>
      <VersusPopup room={room} seat={seat} />
    </div>
  )
}

