import { useEffect, useRef, useState } from 'react'
import type { RoomGame, RoomSeat } from '@/features/lib/playables/rooms'

type MatchupRoom = {
  code: string
  game: RoomGame
  seats: RoomSeat[]
}

const SIDE_LABELS: Record<RoomGame, Record<string, string>> = {
  chess: { w: 'White', b: 'Black' },
  checkers: { r: 'Red', b: 'Black' },
  connect4: { r: 'White', y: 'Black' },
  battleship: { a: 'Player 1', b: 'Player 2' },
}

/**
 * Shows "name vs name" once both seats in an online room are taken. The
 * joining player sees it on their welcome and the waiting player sees it when
 * the other seat fills. It fades out on its own and never blocks the game.
 */
export default function VersusPopup({ room, seat }: { room: MatchupRoom | null; seat: number | null }) {
  const seen = useRef('')
  const [shown, setShown] = useState<{
    key: string
    left: string
    right: string
    leftTag: string
    rightTag: string
  } | null>(null)
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    if (!room) {
      seen.current = ''
      setShown(null)
      return
    }
    if (seat === null) return
    const left = room.seats[0]?.name || ''
    const right = room.seats[1]?.name || ''
    if (!left || !right) return

    const key = `${room.code}:${left}|${right}`
    if (seen.current === key) return
    seen.current = key

    const labels = SIDE_LABELS[room.game] || {}
    const tag = (index: number) => {
      const color = room.seats[index]?.color || ''
      const side = labels[color] || `Player ${index + 1}`
      return index === seat ? `${side} · you` : side
    }

    setLeaving(false)
    setShown({ key, left, right, leftTag: tag(0), rightTag: tag(1) })
  }, [room, seat])

  useEffect(() => {
    if (!shown) return
    const outTimer = window.setTimeout(() => setLeaving(true), 2400)
    const doneTimer = window.setTimeout(() => {
      setShown(null)
      setLeaving(false)
    }, 2850)
    return () => {
      window.clearTimeout(outTimer)
      window.clearTimeout(doneTimer)
    }
  }, [shown])

  if (!shown) return null

  return (
    <div className={`ply-vs${leaving ? ' is-leaving' : ''}`} role="status" aria-live="polite">
      <div className="ply-vs__card">
        <span className="ply-vs__player is-left">
          <span className="ply-vs__name">{shown.left}</span>
          <span className="ply-vs__tag">{shown.leftTag}</span>
        </span>
        <span className="ply-vs__badge" aria-hidden="true">
          vs
        </span>
        <span className="ply-vs__player is-right">
          <span className="ply-vs__name">{shown.right}</span>
          <span className="ply-vs__tag">{shown.rightTag}</span>
        </span>
      </div>
    </div>
  )
}
