import { useEffect, useRef, useState } from 'react'
import { getCloak, subscribeCloak } from '@/features/lib/cloak'
import './cloak-cover.css'

const COVER_FADE_MS = 320

const COVER_TITLE = 'Dashboard | Plutonium Education'
const COVER_ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%231c4f8b'/%3E%3Cpath d='M9 22V10l7 8 7-8v12' fill='none' stroke='%23fff' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E"

type CoverPhase = 'show' | 'leaving' | 'done'

/**
 * Captured the first time the cover paints, so the page identity we put back is
 * whatever the app had set by then (a tab cloak, or the plain defaults).
 */
let savedIdentity: { title: string; icon: HTMLLinkElement | null; href: string | null } | null = null

function takeIdentity() {
  if (savedIdentity) return
  savedIdentity = {
    title: document.title,
    icon: document.querySelector<HTMLLinkElement>('link[rel~="icon"]'),
    href: document.querySelector<HTMLLinkElement>('link[rel~="icon"]')?.getAttribute('href') ?? null,
  }
}

function restoreIdentity() {
  if (!savedIdentity) return
  document.title = savedIdentity.title
  const { icon, href } = savedIdentity
  if (icon && icon.isConnected && href !== null) icon.setAttribute('href', href)
  savedIdentity = null
}

/**
 * Covers the freshly loaded app with the Plutonium Education site, then takes
 * itself away in place. Nothing here navigates, so the address bar never shows
 * the cover and no history entry is created.
 */
export default function CloakCover() {
  const [phase, setPhase] = useState<CoverPhase>('show')
  const posted = useRef(false)

  useEffect(() => {
    takeIdentity()
    document.title = COVER_TITLE
    if (savedIdentity?.icon) savedIdentity.icon.setAttribute('href', COVER_ICON)
  }, [])

  useEffect(() => {
    if (phase !== 'show') return
    // Swap the app in as soon as the DOM is parsed. No hold.
    const start = () => setPhase('leaving')
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start, { once: true })
    } else {
      start()
    }
    // The account may have global cloaking off; its saved settings win.
    const unsubscribe = subscribeCloak(() => {
      if (!getCloak().global) setPhase((current) => (current === 'show' ? 'leaving' : current))
    })
    return () => {
      document.removeEventListener('DOMContentLoaded', start)
      unsubscribe()
    }
  }, [phase])

  useEffect(() => {
    if (phase !== 'leaving') return
    const timer = window.setTimeout(() => setPhase('done'), COVER_FADE_MS)
    return () => window.clearTimeout(timer)
  }, [phase])

  useEffect(() => {
    if (phase !== 'done' || posted.current) return
    posted.current = true
    restoreIdentity()
  }, [phase])

  if (phase === 'done') return null

  return (
    <div className={`cloak-cover${phase === 'leaving' ? ' is-leaving' : ''}`} aria-hidden="true">
      <iframe className="cloak-cover__page" src="/plutonium-education.html" title="Plutonium Education" />
    </div>
  )
}
