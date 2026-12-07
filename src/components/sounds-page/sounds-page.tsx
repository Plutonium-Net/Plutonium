import { useEffect, useState } from 'react'
import BorderBeam from '@/components/border-beam/border-beam'
import GlassSurface from '@/components/glass-surface/GlassSurface'
import { BEAM_PROPS } from '@/lib/beam'
import { embedUrl, loadInstants, type InstantSound } from '@/lib/sounds/api'
import './sounds-page.css'

const SEARCH_DELAY = 300

type Status = 'loading' | 'ready' | 'empty' | 'error'

export default function SoundsPage() {
  const [query, setQuery] = useState('')
  const [needle, setNeedle] = useState('')
  const [sounds, setSounds] = useState<InstantSound[]>([])
  const [next, setNext] = useState<number | null>(null)
  const [status, setStatus] = useState<Status>('loading')
  const [attempt, setAttempt] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  const [focused, setFocused] = useState(false)

  // Typing waits a beat, so a search is one request instead of one per key.
  useEffect(() => {
    const timer = window.setTimeout(() => setNeedle(query.trim()), SEARCH_DELAY)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    const controller = new AbortController()
    setStatus('loading')
    setMoreFailed(false)

    loadInstants(1, needle, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setSounds(result.sounds)
        setNext(result.next)
        setStatus(result.sounds.length ? 'ready' : 'empty')
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setSounds([])
        setNext(null)
        setStatus('error')
      })

    return () => controller.abort()
  }, [needle, attempt])

  const loadMore = () => {
    if (next === null || loadingMore) return
    setLoadingMore(true)
    setMoreFailed(false)

    loadInstants(next, needle)
      .then((result) => {
        setSounds((current) => [...current, ...result.sounds])
        setNext(result.next)
      })
      .catch(() => setMoreFailed(true))
      .finally(() => setLoadingMore(false))
  }

  const meta =
    status === 'loading'
      ? 'loading…'
      : status === 'error'
        ? 'unavailable'
        : needle
          ? `${sounds.length} ${sounds.length === 1 ? 'result' : 'results'}`
          : `${sounds.length} sounds`

  return (
    <div className="sounds-page">
      <div className="sounds-page__scroll">
        <header className="sounds-page__head">
          <h1 className="sounds-page__title">Sounds</h1>
          <p className="sounds-page__sub">A soundboard of instant clips. Tap a button to play it.</p>

          <div className={`sounds-page__search${focused ? ' is-focused' : ''}`}>
            <BorderBeam className="sounds-page__search-beam" {...BEAM_PROPS} borderRadius={999} active={focused}>
              <GlassSurface
                className="sounds-page__search-glass"
                width="100%"
                height="100%"
                borderRadius={999}
                backgroundOpacity={0.1}
                saturation={1.2}
                displace={0.5}
              >
                <form className="sounds-page__search-inner" onSubmit={(event) => event.preventDefault()}>
                  <svg className="sounds-page__search-icon" viewBox="0 0 20 20" aria-hidden="true">
                    <circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
                    <line
                      x1="13.4"
                      y1="13.4"
                      x2="17.5"
                      y2="17.5"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                  <input
                    className="sounds-page__search-input"
                    type="search"
                    value={query}
                    placeholder="Search sounds"
                    aria-label="Search sounds"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => setQuery(event.target.value)}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                  />
                </form>
              </GlassSurface>
            </BorderBeam>
          </div>

          <p className="sounds-page__meta">{meta}</p>
        </header>

        {status === 'error' && (
          <div className="sounds-page__error">
            <h2>No sounds came back</h2>
            <p>The soundboard service did not answer. Try again in a moment.</p>
            <button type="button" className="sounds-page__retry" onClick={() => setAttempt((value) => value + 1)}>
              Retry
            </button>
          </div>
        )}

        {status === 'ready' && (
          <>
            <div className="sounds-page__grid">
              {sounds.map((sound, index) => (
                <iframe
                  key={sound.id}
                  className="sound-embed"
                  src={embedUrl(sound.slug)}
                  title={sound.name}
                  // A frame is small but the glass sprite only appears once its
                  // document has loaded, so the ones near the top load eagerly.
                  loading={index < 40 ? 'eager' : 'lazy'}
                  sandbox="allow-scripts allow-same-origin allow-popups"
                  referrerPolicy="no-referrer"
                />
              ))}
            </div>

            {next !== null && (
              <div className="sounds-page__more">
                <button type="button" className="sounds-page__more-btn" onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? 'Loading…' : 'Load more'}
                </button>
                {moreFailed && <span className="sounds-page__more-note">That page did not load.</span>}
              </div>
            )}
          </>
        )}

        {status === 'empty' && <p className="sounds-page__note">Nothing matches “{needle}”.</p>}
      </div>
    </div>
  )
}
