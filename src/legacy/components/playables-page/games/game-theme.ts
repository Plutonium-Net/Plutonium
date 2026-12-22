import * as THREE from 'three'

/* Colours for the 3D boards, taken from the v4 colour scheme tokens so the
   games follow the user's UI theme (sky blue, lavender, orange, white). */

const FALLBACK: Record<string, string> = {
  '--primary': '#88d1fb',
  '--on-primary': '#00354d',
  '--primary-container': '#004d6e',
  '--on-primary-container': '#c4e9ff',
  '--secondary': '#adccde',
  '--tertiary': '#c9bfec',
  '--error': '#ffaea7',
  '--surface': '#121b20',
  '--surface-low': '#0d1519',
  '--surface-lowest': '#080f14',
  '--surface-container': '#182126',
  '--surface-high': '#232b31',
  '--surface-highest': '#2d363c',
  '--on-surface': '#d9e4ec',
  '--on-surface-variant': '#bac9d2',
  '--outline': '#85939c',
  '--outline-variant': '#3c4951',
}

export function cssColor(name: string): number {
  let raw = ''
  if (typeof document !== 'undefined') {
    raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  }
  const color = new THREE.Color()
  try {
    color.set(raw || FALLBACK[name] || '#ffffff')
  } catch {
    color.set(FALLBACK[name] || '#ffffff')
  }
  return color.getHex()
}

export function mixHex(a: number, b: number, t: number): number {
  return new THREE.Color(a).lerp(new THREE.Color(b), t).getHex()
}

/* CSS rgba() string from a 0xRRGGBB number, for canvas textures. */
export function rgba(hex: number, alpha: number): string {
  const r = (hex >> 16) & 255
  const g = (hex >> 8) & 255
  const b = hex & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function gameTheme() {
  const base = {
    primary: cssColor('--primary'),
    onPrimary: cssColor('--on-primary'),
    primaryContainer: cssColor('--primary-container'),
    onPrimaryContainer: cssColor('--on-primary-container'),
    secondary: cssColor('--secondary'),
    tertiary: cssColor('--tertiary'),
    error: cssColor('--error'),
    surface: cssColor('--surface'),
    surfaceLow: cssColor('--surface-low'),
    surfaceLowest: cssColor('--surface-lowest'),
    surfaceContainer: cssColor('--surface-container'),
    surfaceHigh: cssColor('--surface-high'),
    surfaceHighest: cssColor('--surface-highest'),
    onSurface: cssColor('--on-surface'),
    onSurfaceVariant: cssColor('--on-surface-variant'),
    outline: cssColor('--outline'),
    outlineVariant: cssColor('--outline-variant'),
  }

  return {
    ...base,
    /* Board frame, squares and rim: theme surfaces with an accent hint. */
    boardFrame: mixHex(base.surfaceLow, base.surfaceLowest, 0.4),
    boardLight: mixHex(base.surfaceHigh, base.onSurface, 0.22),
    boardDark: mixHex(base.surface, base.surfaceLowest, 0.35),
    boardUnder: base.surfaceLowest,
    boardRim: mixHex(base.surfaceHighest, base.primary, 0.4),
    boardLabel: base.onSurfaceVariant,
    /* Overlay marks (selection, hover, targets) use the accent colour. */
    mark: base.primary,
    /* Chess and checkers pieces. */
    pieceLight: mixHex(base.onSurface, 0xffffff, 0.35),
    pieceDark: mixHex(base.surfaceHighest, base.primary, 0.18),
    pieceRed: mixHex(base.error, base.primary, 0.1),
    /* Connect 4 board and discs. */
    c4Board: mixHex(base.primary, base.surfaceContainer, 0.52),
    c4Red: base.error,
    c4Yellow: base.primary,
    /* Battleship case, ships and pegs. */
    bsBoard: mixHex(base.primary, base.surfaceContainer, 0.6),
    bsShip: mixHex(base.onSurface, base.surfaceHigh, 0.35),
    bsSunk: mixHex(base.error, base.surfaceHigh, 0.45),
    bsSunkGlow: mixHex(base.error, 0x000000, 0.72),
    bsHit: base.error,
    bsMiss: base.onSurface,
    bsHoverOk: base.primary,
    bsHoverBad: base.error,
    bsHoverAim: base.tertiary,
  }
}

export type GameTheme = ReturnType<typeof gameTheme>
