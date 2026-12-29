import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { motion } from 'motion/react'
import Icon from '@/ui/icon'
import { calmMotion } from '@/shell/pop-motion'
import type { SnapPosition } from './win-geom'

const SNAP_OPTIONS: { id: SnapPosition; label: string }[] = [
  { id: 'full', label: 'Full' },
  { id: 'left', label: 'Left half' },
  { id: 'right', label: 'Right half' },
  { id: 'tl', label: 'Top left' },
  { id: 'tr', label: 'Top right' },
  { id: 'bl', label: 'Bottom left' },
  { id: 'br', label: 'Bottom right' },
]

/* A small desktop picture with the chosen area filled in. */
function SnapGlyph({ id }: { id: SnapPosition }) {
  if (id === 'full') {
    return (
      <span className="win__snap-glyph is-full" aria-hidden="true">
        <i className="is-on" />
      </span>
    )
  }
  if (id === 'left') {
    return (
      <span className="win__snap-glyph" aria-hidden="true">
        <i className="is-on" />
        <i />
      </span>
    )
  }
  if (id === 'right') {
    return (
      <span className="win__snap-glyph" aria-hidden="true">
        <i />
        <i className="is-on" />
      </span>
    )
  }
  const on = { tl: 0, tr: 1, bl: 2, br: 3 }[id]
  return (
    <span className="win__snap-glyph is-grid" aria-hidden="true">
      {[0, 1, 2, 3].map((cell) => (
        <i key={cell} className={cell === on ? 'is-on' : undefined} />
      ))}
    </span>
  )
}

/* The frame of one open window: a title bar with the close button and the
   position menu at the top left, then the page. It fills the slot the window
   manager gives it. */
export default function WindowFrame({
  title,
  icon,
  fullscreen,
  focused = true,
  onClose,
  onSnap,
  onFullscreen,
  onDragStart,
  onResizeStart,
  children,
}: {
  title: string
  icon?: string
  fullscreen?: boolean
  focused?: boolean
  onClose: () => void
  onSnap?: (position: SnapPosition) => void
  onFullscreen?: () => void
  onDragStart?: (event: ReactPointerEvent<HTMLElement>) => void
  onResizeStart?: (event: ReactPointerEvent<HTMLElement>) => void
  children: ReactNode
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return
      setMenuOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  function pick(position: SnapPosition) {
    setMenuOpen(false)
    onSnap?.(position)
  }

  return (
    <motion.section
      className={`win${fullscreen ? ' is-fullscreen' : ''}`}
      aria-label={title}
      initial={false}
      animate={{ scale: fullscreen || focused ? 1 : 0.985 }}
      transition={
        calmMotion() ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 30, mass: 0.6 }
      }
    >
      <header
        className="win__bar"
        onPointerDown={(event) => {
          if (event.target instanceof Element && event.target.closest('.win__close, .win__menu-wrap, .win__fullscreen')) return
          onDragStart?.(event)
        }}
      >
        <button
          type="button"
          className="win__close"
          onClick={onClose}
          aria-label="Close window"
          title="Close window"
        >
          <Icon name="close" />
        </button>
        {onSnap && (
          <div className="win__menu-wrap" ref={menuRef}>
            <button
              type="button"
              className={`win__menu-btn${menuOpen ? ' is-open' : ''}`}
              onClick={() => setMenuOpen((open) => !open)}
              aria-label="Window position"
              title="Window position"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <Icon name="grid_view" />
            </button>
            {menuOpen && (
              <div className="win__menu" role="menu" aria-label="Window position">
                {SNAP_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="menuitem"
                    className={`win__snap win__snap--${option.id}`}
                    onClick={() => pick(option.id)}
                    aria-label={option.label}
                    title={option.label}
                  >
                    <SnapGlyph id={option.id} />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {onFullscreen && (
          <button
            type="button"
            className="win__fullscreen"
            onClick={onFullscreen}
            aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            <Icon name={fullscreen ? 'fullscreen_exit' : 'fullscreen'} />
          </button>
        )}
        {icon && (
          <span className="win__icon" aria-hidden="true">
            <Icon name={icon} />
          </span>
        )}
        <span className="win__title">{title}</span>
      </header>
      <div className="win__body">{children}</div>
      {fullscreen && onFullscreen && (
        <button
          type="button"
          className="win__fullscreen-exit"
          onClick={onFullscreen}
          aria-label="Exit fullscreen"
          title="Exit fullscreen"
        >
          <Icon name="fullscreen_exit" />
        </button>
      )}
      {onResizeStart && <div className="win__resize" onPointerDown={onResizeStart} aria-hidden="true" />}
    </motion.section>
  )
}
