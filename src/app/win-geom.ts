/* Geometry for the v4 windows. Up to four windows share the desktop:
   one fills it, two split left and right, three put one tall window on the
   chosen side and stack two on the other side, and four make a 2x2 grid.
   `useWindowLayout` below supplies the desktop area: everything inside the
   frame and the sidebar. */

export type Slot = { x: number; y: number; w: number; h: number }

export const WIN_GAP = 10
export const WIN_PAD = 14
export const WIN_MIN_W = 320
export const WIN_MIN_H = 220
export const WIN_MAX = 4

export type ThreeLayout = 'left' | 'right'

export type SnapPosition = 'full' | 'left' | 'right' | 'tl' | 'tr' | 'bl' | 'br'

/* A slot for one window sent to a desktop position. */
export function snapRect(area: Slot, position: SnapPosition): Slot {
  const col = (area.w - WIN_GAP) / 2
  const row = (area.h - WIN_GAP) / 2
  const rightX = area.x + col + WIN_GAP
  const bottomY = area.y + row + WIN_GAP
  switch (position) {
    case 'left':
      return { x: area.x, y: area.y, w: col, h: area.h }
    case 'right':
      return { x: rightX, y: area.y, w: col, h: area.h }
    case 'tl':
      return { x: area.x, y: area.y, w: col, h: row }
    case 'tr':
      return { x: rightX, y: area.y, w: col, h: row }
    case 'bl':
      return { x: area.x, y: bottomY, w: col, h: row }
    case 'br':
      return { x: rightX, y: bottomY, w: col, h: row }
    default:
      return { ...area }
  }
}

/* One slot per open tab, in tab order. */
export function layoutSlots(area: Slot, count: number, threeLayout: ThreeLayout = 'left'): Slot[] {
  const n = Math.min(Math.max(count, 0), WIN_MAX)
  if (n === 0) return []
  if (n === 1) return [{ ...area }]

  const col = (area.w - WIN_GAP) / 2
  const row = (area.h - WIN_GAP) / 2
  const rightX = area.x + col + WIN_GAP
  const bottomY = area.y + row + WIN_GAP

  if (n === 2) {
    return [
      { x: area.x, y: area.y, w: col, h: area.h },
      { x: rightX, y: area.y, w: col, h: area.h },
    ]
  }

  if (n === 3) {
    if (threeLayout === 'right') {
      return [
        { x: area.x + col + WIN_GAP, y: area.y, w: col, h: area.h },
        { x: area.x, y: area.y, w: col, h: row },
        { x: area.x, y: bottomY, w: col, h: row },
      ]
    }
    return [
      { x: area.x, y: area.y, w: col, h: area.h },
      { x: rightX, y: area.y, w: col, h: row },
      { x: rightX, y: bottomY, w: col, h: row },
    ]
  }

  return [
    { x: area.x, y: area.y, w: col, h: row },
    { x: rightX, y: area.y, w: col, h: row },
    { x: area.x, y: bottomY, w: col, h: row },
    { x: rightX, y: bottomY, w: col, h: row },
  ]
}

/* One slot per open tab, in tab order. When a tab is not visible (closed, or
   the desktop is showing) the rest keep their slots. */
export function windowRects(
  tabs: { id: string }[],
  area: Slot,
  threeLayout: ThreeLayout = 'left',
): Map<string, Slot> {
  const rects = new Map<string, Slot>()
  if (area.w <= 0 || area.h <= 0 || tabs.length === 0) return rects
  const slots = layoutSlots(area, tabs.length, threeLayout)
  tabs.forEach((tab, index) => {
    const slot = slots[index]
    if (slot) rects.set(tab.id, slot)
  })
  return rects
}
