import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import WidgetView from '@/widgets/widgets'
import {
  cycleWidgetSize,
  findFreeSpot,
  footprint,
  moveWidget,
  resolveLayout,
  type GridRect,
  type WidgetId,
  type WidgetPlacement,
} from '@/lib/widgets'

const PAD = 20
const GAP = 12
const MIN_CELL = 72
/* Aim for a 1x1 cell around 140px so the grid is not huge on wide screens. */
const TARGET_CELL = 140

function columnsFor(width: number) {
  const fit = Math.floor((Math.max(0, width) - PAD * 2 + GAP) / (TARGET_CELL + GAP))
  return Math.min(12, Math.max(2, fit))
}

/* A square-cell snap grid. Widgets sit at saved column and row positions and
   drag by their header to any free spot; the grid cells show where they snap. */
export default function WidgetBoard({
  placements,
  editable = false,
  fitScreen = true,
  onNavigate,
  onOpenLauncher,
}: {
  placements: WidgetPlacement[]
  editable?: boolean
  fitScreen?: boolean
  onNavigate: (input: string) => void
  onOpenLauncher: () => void
}) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [drag, setDrag] = useState<{ id: WidgetId; x: number; y: number; dx: number; dy: number } | null>(null)

  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const measure = () => {
      const rect = el.getBoundingClientRect()
      setBox((prev) => (prev.w === rect.width && prev.h === rect.height ? prev : { w: rect.width, h: rect.height }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const cols = columnsFor(box.w || 1200)
  const cell = Math.max(
    MIN_CELL,
    Math.floor((Math.max(0, box.w) - PAD * 2 - GAP * (cols - 1)) / cols),
  )
  const pitch = cell + GAP
  /* Only the rows that fit on this screen: the home grid has no scrolling. */
  const fitRows = Math.max(1, Math.floor((Math.max(0, box.h) - PAD * 2 + GAP) / pitch))
  const layout = resolveLayout(placements, cols, fitScreen ? fitRows : undefined)
  const maxRow = [...layout.values()].reduce((max, rect) => Math.max(max, rect.y + rect.h), 0)
  const dragMaxRow = drag
    ? (() => {
        const item = placements.find((placement) => placement.id === drag.id)
        if (!item) return 0
        return drag.y + footprint(item.size, cols).h
      })()
    : 0
  const rows = fitScreen
    ? fitRows
    : Math.max(fitRows, 4, maxRow + 2, dragMaxRow + 2)
  const canvasHeight = PAD * 2 + rows * pitch - GAP
  const metricsRef = useRef({ cols, cell, pitch, rows, viewW: box.w, canvasH: canvasHeight })
  metricsRef.current = { cols, cell, pitch, rows, viewW: box.w, canvasH: canvasHeight }

  const beginDrag = useCallback(
    (id: WidgetId, event: ReactPointerEvent<HTMLElement>) => {
      if (!editable || event.button !== 0) return
      const item = placements.find((placement) => placement.id === id)
      const start = layout.get(id)
      if (!item || !start) return
      event.preventDefault()
      const { cols: activeCols, cell: activeCell, pitch: activePitch, rows: activeRows, viewW, canvasH } = metricsRef.current
      const { w, h } = footprint(item.size, activeCols)
      const cardW = w * activeCell + (w - 1) * GAP
      const cardH = h * activeCell + (h - 1) * GAP
      const others: GridRect[] = []
      layout.forEach((rect, key) => {
        if (key !== id) others.push(rect)
      })
      const startX = start.x
      const startY = start.y
      const startLeft = PAD + startX * activePitch
      const startTop = PAD + startY * activePitch
      const originX = event.clientX
      const originY = event.clientY
      let last = { x: startX, y: startY }
      setDrag({ id, x: last.x, y: last.y, dx: 0, dy: 0 })
      document.body.style.userSelect = 'none'
      scrollerRef.current?.classList.add('is-dragging')

      function onMove(moveEvent: PointerEvent) {
        /* The card follows the pointer freely; only its drop cell snaps. */
        const pixelLeft = Math.min(Math.max(0, startLeft + (moveEvent.clientX - originX)), Math.max(0, viewW - cardW))
        const pixelTop = Math.min(
          Math.max(0, startTop + (moveEvent.clientY - originY)),
          Math.max(0, canvasH - cardH),
        )
        const rawX = Math.round((pixelLeft - PAD) / activePitch)
        const rawY = Math.round((pixelTop - PAD) / activePitch)
        const targetX = Math.min(Math.max(0, rawX), Math.max(0, activeCols - w))
        const maxY = fitScreen ? Math.max(0, activeRows - h) : Math.max(0, rawY)
        const targetY = Math.min(Math.max(0, rawY), maxY)
        const spot = findFreeSpot(others, w, h, activeCols, targetX, targetY, fitScreen ? activeRows : undefined)
        if (!spot) return
        last = spot
        setDrag({
          id,
          x: spot.x,
          y: spot.y,
          dx: pixelLeft - (PAD + spot.x * activePitch),
          dy: pixelTop - (PAD + spot.y * activePitch),
        })
      }

      function onUp() {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        document.body.style.userSelect = ''
        scrollerRef.current?.classList.remove('is-dragging')
        if (last.x !== startX || last.y !== startY) moveWidget(id, last.x, last.y)
        setDrag(null)
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    },
    [editable, fitScreen, layout, placements],
  )

  const cells: { key: string; x: number; y: number }[] = []
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) cells.push({ key: `${row}:${col}`, x: col, y: row })
  }

  return (
    <div className={`widget-grid${fitScreen ? '' : ' is-scrollable'}`} ref={scrollerRef}>
      <div className="widget-grid__canvas" style={{ height: canvasHeight }}>
        {cells.map((item) => (
          <span
            key={item.key}
            className="wcell"
            style={{
              left: PAD + item.x * pitch,
              top: PAD + item.y * pitch,
              width: cell,
              height: cell,
            }}
            aria-hidden="true"
          />
        ))}
        {placements.map((placement) => {
          const rect = layout.get(placement.id)
          if (!rect) return null
          const activeDrag = drag && drag.id === placement.id ? drag : null
          const x = activeDrag ? activeDrag.x : rect.x
          const y = activeDrag ? activeDrag.y : rect.y
          const width = rect.w * cell + (rect.w - 1) * GAP
          const height = rect.h * cell + (rect.h - 1) * GAP
          return (
            <div
              key={placement.id}
              className={`wslot${activeDrag ? ' is-dragging' : ''}`}
              style={{
                left: PAD + x * pitch,
                top: PAD + y * pitch,
                width,
                height,
                ['--wcard-radius' as string]: `${Math.round(Math.min(width, height) * 0.3)}px`,
                transform: activeDrag
                  ? `translate3d(${activeDrag.dx}px, ${activeDrag.dy}px, 0)`
                  : undefined,
              }}
            >
              <WidgetView
                placement={{ ...placement, x, y }}
                onNavigate={onNavigate}
                onOpenLauncher={onOpenLauncher}
                editing={editable}
                onDragStart={editable ? (event) => beginDrag(placement.id, event) : undefined}
                onCycleSize={editable ? () => cycleWidgetSize(placement.id, cols) : undefined}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}
