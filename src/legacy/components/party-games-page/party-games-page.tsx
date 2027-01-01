import { useEffect, useRef, useState } from 'react'
import { useAccount } from '@/legacy/hooks/use-account'
import { fetchPartyDirectory, type PartyGame } from '@/legacy/lib/party-games'
import './party-games-page.css'

/*
 * The multiplayer UI is the official Chirp Party Kit 2.4.3 widget
 * (`<chirp-parties>`), loaded from /party-games/widget.js on this site.
 * This component gates it behind the Plutonium account, primes the API
 * Worker session cookie with the Bearer token, and keeps the games hub
 * search and count in sync.
 */

const WIDGET_SRC = '/party-games/widget.js'
let widgetLoad: Promise<void> | null = null

function loadWidget(): Promise<void> {
  if (!widgetLoad) {
    widgetLoad = new Promise<void>((resolve, reject) => {
      if (customElements.get('chirp-parties')) {
        resolve()
        return
      }
      const script = document.createElement('script')
      script.src = WIDGET_SRC
      script.async = true
      script.onload = () => {
        customElements.whenDefined('chirp-parties').then(
          () => resolve(),
          () => reject(new Error('Multiplayer widget failed to start.')),
        )
      }
      script.onerror = () => {
        widgetLoad = null
        reject(new Error('Could not load the multiplayer widget.'))
      }
      document.head.append(script)
    })
  }
  return widgetLoad
}

function themeAccent(): string {
  const styles = getComputedStyle(document.documentElement)
  for (const name of ['--plu-highlight', '--primary', '--accent']) {
    const value = styles.getPropertyValue(name).trim()
    if (value) return value
  }
  return ''
}

export default function PartyGamesPage({
  embedded = false,
  query = '',
  onCount,
}: {
  embedded?: boolean
  query?: string
  onCount?: (count: number) => void
}) {
  const { user } = useAccount()
  const hostRef = useRef<HTMLDivElement>(null)
  const [games, setGames] = useState<PartyGame[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')

  /* Game count for the games hub tab meta. */
  useEffect(() => {
    const needle = query.trim().toLowerCase()
    onCount?.(
      needle
        ? games.filter((game) => `${game.title} ${game.id}`.toLowerCase().includes(needle)).length
        : games.length,
    )
  }, [games, query, onCount])

  /* Mount the widget once per signed-in session. */
  useEffect(() => {
    if (!user) {
      setGames([])
      setReady(false)
      setError('')
      return undefined
    }
    let alive = true
    setError('')
    void (async () => {
      // Prime the session cookie with the Bearer token before the widget
      // talks to the API Worker, and read the catalog for the hub count.
      try {
        const data = await fetchPartyDirectory()
        if (alive) setGames(Array.isArray(data.games) ? data.games : [])
      } catch {
        if (alive) setGames([])
      }
      try {
        await loadWidget()
      } catch {
        if (alive) setError('Could not load the multiplayer widget. Refresh and try again.')
        return
      }
      const host = hostRef.current
      if (!alive || !host) return
      host.replaceChildren()
      const widget = document.createElement('chirp-parties')
      widget.setAttribute('brand-label', 'Plutonium Parties')
      widget.setAttribute('layout', 'sidebar')
      const accent = themeAccent()
      if (accent) widget.setAttribute('accent', accent)
      host.append(widget)
      setReady(true)
    })()
    return () => {
      alive = false
      hostRef.current?.replaceChildren()
    }
  }, [user])

  /* Mirror the games hub search box into the widget search. */
  useEffect(() => {
    if (!ready || !hostRef.current) return
    const input = hostRef.current
      .querySelector('chirp-parties')
      ?.shadowRoot?.querySelector('input[type=search]') as HTMLInputElement | null
    if (!input || input.value === query) return
    input.value = query
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, [ready, query])

  const shell = `party-page${embedded ? ' party-page--embedded' : ''}`

  if (!user) {
    return (
      <div className={shell}>
        <div className="party-page__signin">
          <h2 className="party-page__title">Play with friends</h2>
          <p className="party-page__note">
            Live multiplayer games need a Plutonium account. Sign in to start a party, share an invite code or join a
            public match.
          </p>
          <button
            type="button"
            className="party-page__btn is-primary"
            onClick={() => window.dispatchEvent(new CustomEvent('plu:open-account'))}
          >
            Sign in
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className={shell}>
      {error ? (
        <p className="party-page__status" role="status">
          {error}
        </p>
      ) : !ready ? (
        <p className="party-page__note party-page__note--loading">
          <img className="party-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
          Loading multiplayer games…
        </p>
      ) : null}
      <div ref={hostRef} className="party-page__widget" />
    </div>
  )
}
