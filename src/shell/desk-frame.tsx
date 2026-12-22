import { useRef } from 'react'

/* Notches cut into the top and right frame. The path starts at the frame edge,
   curves down (tangent) into the tab side, rounds the bottom corners, and
   curves back up into the frame, so each handle looks like part of the shell. */
const TOP_PATH =
  'M0 0 A11 11 0 0 1 11 11 V20 A9 9 0 0 0 20 29 H132 A9 9 0 0 0 141 20 V11 A11 11 0 0 1 152 0 Z'
const RIGHT_PATH =
  'M29 0 A11 11 0 0 1 18 11 H9 A9 9 0 0 0 0 20 V132 A9 9 0 0 0 9 141 H18 A11 11 0 0 1 29 152 Z'
const BOTTOM_PATH =
  'M0 29 A11 11 0 0 0 11 18 V9 A9 9 0 0 1 20 0 H132 A9 9 0 0 1 141 9 V18 A11 11 0 0 0 152 29 Z'

/* How far the handle must be pulled in its open direction before the menu
   counts as pulled open. */
const PULL_DISTANCE = 22

type Direction = 'down' | 'left' | 'up'

function pullAmount(direction: Direction, dx: number, dy: number) {
  if (direction === 'down') return dy
  if (direction === 'up') return -dy
  return -dx
}

/* One handle on the frame. A click toggles its menu as before. A drag in the
   direction the handle opens (top pulls down, right pulls left, bottom pulls
   up) also opens the menu, and the click that follows the drag does nothing. */
function DeskHandle({
  kind,
  direction,
  isOpen,
  label,
  hint,
  onToggle,
}: {
  kind: 'top' | 'right' | 'bottom'
  direction: Direction
  isOpen: boolean
  label: string
  hint: string
  onToggle: () => void
}) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null)
  const pulled = useRef(false)
  const suppressClick = useRef(false)

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    start.current = { x: event.clientX, y: event.clientY, id: event.pointerId }
    pulled.current = false
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // The pointer may already be gone; the drag just stops here.
    }
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const origin = start.current
    if (!origin || origin.id !== event.pointerId || pulled.current) return
    const dx = event.clientX - origin.x
    const dy = event.clientY - origin.y
    if (pullAmount(direction, dx, dy) < PULL_DISTANCE) return
    pulled.current = true
    suppressClick.current = true
    if (!isOpen) onToggle()
  }

  const endDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (start.current?.id !== event.pointerId) return
    start.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const handleClick = () => {
    if (suppressClick.current) {
      suppressClick.current = false
      return
    }
    onToggle()
  }

  return (
    <button
      type="button"
      className={`desk-handle desk-handle--${kind}${isOpen ? ' is-open' : ''}`}
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      aria-label={label}
      title={hint}
    >
      <svg className="desk-handle__shape" viewBox={kind === 'right' ? '0 0 29 152' : '0 0 152 29'} aria-hidden="true" focusable="false">
        <path
          d={kind === 'top' ? TOP_PATH : kind === 'right' ? RIGHT_PATH : BOTTOM_PATH}
        />
        {kind === 'right' ? (
          <rect className="desk-handle__bar" x="11.5" y="58" width="5" height="36" rx="2.5" />
        ) : (
          <rect
            className="desk-handle__bar"
            x="58"
            y={kind === 'top' ? '11.5' : '12.5'}
            width="36"
            height="5"
            rx="2.5"
          />
        )}
      </svg>
    </button>
  )
}

export default function DeskFrame({
  dashboardOpen,
  slidersOpen,
  launcherOpen,
  onToggleDashboard,
  onToggleSliders,
  onToggleLauncher,
}: {
  dashboardOpen: boolean
  slidersOpen: boolean
  launcherOpen: boolean
  onToggleDashboard: () => void
  onToggleSliders: () => void
  onToggleLauncher: () => void
}) {
  return (
    <>
      <DeskHandle
        kind="top"
        direction="down"
        isOpen={dashboardOpen}
        label="Open dashboard"
        hint="Dashboard"
        onToggle={onToggleDashboard}
      />
      <DeskHandle
        kind="right"
        direction="left"
        isOpen={slidersOpen}
        label="Open volume and brightness"
        hint="Volume and brightness"
        onToggle={onToggleSliders}
      />
      <DeskHandle
        kind="bottom"
        direction="up"
        isOpen={launcherOpen}
        label="Open launcher"
        hint="Launcher"
        onToggle={onToggleLauncher}
      />
    </>
  )
}
