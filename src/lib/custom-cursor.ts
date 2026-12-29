import { useEffect } from 'react'
import { getUiPrefs, subscribeUiPrefs } from './ui-prefs'

/* Theme-coloured arrow cursor. It is off by default (Appearance setting).
   Pages that run a game, a video or a VM block it, so the normal cursor
   comes back while they play. Over clickable things the arrow gains an
   outline in the text colour, the way a normal pointer changes. */

const ARROW =
  'M15 26 A16 16 0 0 1 42.5 14.9 L166.1 142.9 A21.3 21.3 0 0 1 150.7 179 L123 179 Q119 179 119 183 C121 191 129 197 129 208 C129 221 121 231 107 232.5 C104 233 101 233 98 232.5 C91 231 84 224 79 214 C76 208 74 204 72 201 Q70.5 199.3 68.8 202 L47.8 225.2 A19 19 0 0 1 15 212 Z'

/* Things that act like links or buttons when clicked. */
const CLICKABLE = [
  'a[href]',
  'button',
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="option"]',
  'input[type="submit"]',
  'input[type="button"]',
  'input[type="reset"]',
  'input[type="checkbox"]',
  'input[type="radio"]',
  'select',
  'summary',
  'label',
  '[data-clickable]',
].join(', ')

function mixHex(a: string, b: string, amount: number): string | null {
  if (!/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return null
  const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const [ar, ag, ab] = parse(a)
  const [br, bg, bb] = parse(b)
  const to = (x: number, y: number) =>
    Math.round(x + (y - x) * amount)
      .toString(16)
      .padStart(2, '0')
  return '#' + to(ar, br) + to(ag, bg) + to(ab, bb)
}

/* Make the cursor image from the current theme colours. The outlined copy is
   for clickable things: a wider stroke of the text colour sits behind the
   arrow, so the outline shows on any background. */
function buildCursor(soft: string, primary: string, outline: string, link: boolean) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="20" viewBox="0 0 197 245">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="' +
    soft +
    '"/><stop offset="1" stop-color="' +
    primary +
    '"/>' +
    '</linearGradient></defs>' +
    (link
      ? '<path d="' + ARROW + '" fill="none" stroke="' + outline + '" stroke-width="28" stroke-linejoin="round"/>'
      : '') +
    '<path d="' +
    ARROW +
    '" fill="url(#g)" stroke="url(#g)" stroke-width="6" stroke-linejoin="round"/>' +
    '</svg>'
  /* The hotspot sits on the rounded tip of the arrow. */
  return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '") 2 1'
}

/* Keys of the pages that currently hide the cursor. */
const blockers = new Set<string>()

let cursorNormal = ''
let cursorLink = ''
let linkHover = false

function paint() {
  const root = document.documentElement
  const on = getUiPrefs().customCursor && blockers.size === 0
  root.classList.toggle('plu-cursor', on)
  if (!on) {
    linkHover = false
    return
  }
  const next = linkHover ? cursorLink : cursorNormal
  if (next && root.style.getPropertyValue('--plu-cursor') !== next) {
    root.style.setProperty('--plu-cursor', next)
  }
}

function update() {
  if (typeof document === 'undefined') return
  const styles = getComputedStyle(document.documentElement)
  /* --cursor-color lets a scheme pick its own arrow colour; most schemes
     leave it unset and use the primary colour. */
  const primary =
    styles.getPropertyValue('--cursor-color').trim() ||
    styles.getPropertyValue('--primary').trim() ||
    '#88d1fb'
  const outline = styles.getPropertyValue('--on-surface').trim() || '#ffffff'
  const soft = mixHex(primary, '#ffffff', 0.2) ?? primary
  cursorNormal = buildCursor(soft, primary, outline, false)
  cursorLink = buildCursor(soft, primary, outline, true)
  paint()
}

/* Check the element under the pointer through event delegation, so it works
   for buttons and links that come and go. */
function onPointerMove(event: PointerEvent) {
  if (!getUiPrefs().customCursor || blockers.size > 0) return
  const target = event.target
  const clickable = target instanceof Element && !!target.closest(CLICKABLE)
  if (clickable === linkHover) return
  linkHover = clickable
  paint()
}

if (typeof document !== 'undefined') {
  subscribeUiPrefs(update)
  /* A new scheme or wallpaper theme changes the color roles on the root. */
  new MutationObserver(update).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['style', 'data-scheme', 'data-wallpaper-theme'],
  })
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  window.addEventListener('pointerleave', () => {
    if (!linkHover) return
    linkHover = false
    paint()
  })
  update()
}

/* Hide the custom cursor while `hidden` is true. `key` names the page. */
export function useHideCursor(hidden: boolean, key: string) {
  useEffect(() => {
    if (!hidden) return
    blockers.add(key)
    update()
    return () => {
      blockers.delete(key)
      update()
    }
  }, [hidden, key])
}
