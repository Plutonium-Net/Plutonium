import { useEffect, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { dismissScreen, getActiveScreen, subscribeScreen } from '@/features/lib/screens/remote'
import './screen-overlay.css'

/*
 * The full screen image sent by an admin. It covers the whole viewport and
 * tries to enter browser fullscreen right away. Fullscreen needs a user
 * gesture in most browsers, so it asks again on the first click or key press.
 * The friend can disable it with the button or Escape.
 */
export default function ScreenOverlay() {
  const screen = useSyncExternalStore(subscribeScreen, getActiveScreen, getActiveScreen)

  useEffect(() => {
    if (!screen) return undefined
    let owned = false
    let active = true

    function enter() {
      if (document.fullscreenElement) return
      const request = document.documentElement.requestFullscreen?.()
      if (!request) return
      void request
        .then(() => {
          if (active) owned = true
        })
        .catch(() => {})
    }

    enter()
    window.addEventListener('pointerdown', enter)
    window.addEventListener('keydown', onKey)

    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        dismissScreen()
        return
      }
      enter()
    }

    return () => {
      active = false
      window.removeEventListener('pointerdown', enter)
      window.removeEventListener('keydown', onKey)
      if (owned && document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    }
  }, [screen?.id])

  if (!screen) return null

  return createPortal(
    <div className="screen-overlay" role="dialog" aria-label="Image sent by an admin">
      <img className="screen-overlay__image" src={screen.image} alt="" draggable={false} />
      <div className="screen-overlay__bar">
        <span className="screen-overlay__from">Sent by {screen.fromName}</span>
        <button type="button" className="screen-overlay__close" onClick={dismissScreen}>
          Disable
        </button>
      </div>
    </div>,
    document.body,
  )
}
