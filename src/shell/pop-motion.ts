import type { TargetAndTransition, Transition } from 'motion/react'

/* True when the user or the shell asks for less motion. */
export function calmMotion() {
  if (typeof document === 'undefined') return false
  const root = document.documentElement
  return (
    root.dataset.motion === 'off' ||
    root.dataset.eco === 'on' ||
    !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  )
}

/* Menus pop out with a light spring that overshoots a little, then settles. */
const POP_OPEN: Transition = { type: 'spring', stiffness: 460, damping: 17, mass: 0.65 }
/* Menus shrink back with a tighter spring, so they feel springy but stop fast. */
const POP_CLOSE: Transition = { type: 'spring', stiffness: 560, damping: 30, mass: 0.6 }

export function popTransition(closing: boolean): Transition {
  if (calmMotion()) return { duration: 0 }
  return closing ? POP_CLOSE : POP_OPEN
}

/* Props for a popout menu: `hidden` is the shrunk state, `show` is the open
   state. Closing plays the `hidden` state with the close spring. */
export function popProps(closing: boolean, hidden: TargetAndTransition, show: TargetAndTransition) {
  return {
    initial: calmMotion() ? false : hidden,
    animate: closing ? hidden : show,
    transition: popTransition(closing),
  }
}

/* Props for one menu item. Items rise in one after the next. */
export function popItem(index: number) {
  const delay = 0.04 + index * 0.03
  return {
    initial: calmMotion() ? false : { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    transition: calmMotion()
      ? { duration: 0 }
      : { type: 'spring' as const, stiffness: 520, damping: 28, mass: 0.6, delay },
  }
}

/* Window open and close: scale up with a small bounce, shrink away fast. */
export function windowMotion(closing: boolean) {
  const open = { opacity: 1, scale: 1, y: 0 }
  const closed = { opacity: 0, scale: closing ? 0.9 : 0.92, y: closing ? 10 : 16 }
  return {
    initial: calmMotion() ? false : closed,
    animate: closing ? closed : open,
    transition: calmMotion()
      ? { duration: 0 }
      : closing
        ? { type: 'spring' as const, stiffness: 650, damping: 34, mass: 0.5 }
        : { type: 'spring' as const, stiffness: 420, damping: 20, mass: 0.7 },
  }
}
