import { useCallback, useEffect, useRef, useState } from 'react'
import BorderBeam from '@/components/border-beam/border-beam'
import GlassSurface from '@/components/glass-surface/GlassSurface'
import { BEAM_PROPS } from '@/lib/beam'
import { loadButtons, loadInstants, type InstantSound, type SoundButton } from '@/lib/sounds/api'
import './sounds-page.css'

const SEARCH_DELAY = 300

type Status = 'loading' | 'ready' | 'empty' | 'error'

/*
 * The Worker forwards myinstants' own button element and its stylesheet, so a
 * pad is that markup in a shadow root: their glass sprite, shadows and colours
 * keep working, and none of their page styles leak into the board. Every pad
 * adopts the same two constructed stylesheets, so a page of a hundred parses
 * the upstream CSS once.
 */
const PAD_STYLE = `
:host {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  overflow: hidden;
}
.instant {
  margin: 0 !important;
}
.loader,
.result-page-instant-sharebox {
  display: none !important;
}
.instant-link {
  cursor: pointer;
}
.pad-label {
  padding: 0 10px;
  font-family: inherit;
  font-size: 11.5px;
  line-height: 1.45;
  color: rgba(255, 255, 255, 0.72);
  text-align: center;
  word-break: break-word;
}
`

let frameSheet: CSSStyleSheet | null = null
const upstreamSheets = new Map<string, CSSStyleSheet>()

function makeSheet(css: string) {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  return sheet
}

function padSheets(css: string) {
  if (!frameSheet) frameSheet = makeSheet(PAD_STYLE)
  if (!css) return [frameSheet]

  let upstream = upstreamSheets.get(css)
  if (!upstream) {
    upstream = makeSheet(css)
    upstreamSheets.set(css, upstream)
  }
  return [upstream, frameSheet]
}

/* The Worker already strips their scripts and inline handlers; this is a
 * second pass for the document we are about to inject. */
function sanitize(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(href|src)\s*=\s*("javascript:[^"]*"|'javascript:[^']*')/gi, '')
}

function plainPad(root: ShadowRoot, name: string) {
  const label = document.createElement('span')
  label.className = 'pad-label'
  label.textContent = name
  root.replaceChildren(label)
}

/*
 * One pad. The button is a real <button> in the shadow root, so it keeps its
 * focus ring and Enter/Space for free; the card around it plays the clip too,
 * because a board is easier to drum on than to aim at.
 */
function SoundPad({
  sound,
  button,
  css,
  playing,
  onPlay,
}: {
  sound: InstantSound
  button?: SoundButton
  css: string
  playing: boolean
  onPlay: (sound: InstantSound, button?: SoundButton) => void
}) {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const node = host.current
    if (!node) return

    const root = node.shadowRoot ?? node.attachShadow({ mode: 'open' })
    const sheets = padSheets(css)

    try {
      root.adoptedStyleSheets = sheets
    } catch {
      // Older Safari: same rules, injected as a <style> instead.
      const style = document.createElement('style')
      style.textContent = `${css}\n${PAD_STYLE}`
      root.replaceChildren(style)
    }

    if (!button || !css) {
      plainPad(root, sound.name)
      return
    }

    const wrapper = document.createElement('div')
    wrapper.innerHTML = sanitize(button.html)
    // Their label links back to myinstants; on a pad it is just the name.
    wrapper.querySelectorAll('a[href]').forEach((link) => link.removeAttribute('href'))
    wrapper.querySelector('script')?.remove()
    wrapper.querySelector('.result-page-instant-sharebox')?.remove()
    root.replaceChildren(...Array.from(wrapper.childNodes))
  }, [button, css, sound.name])

  const play = () => onPlay(sound, button)

  const plain = !button
  return (
    <div
      ref={host}
      className={`sound-pad${plain ? ' sound-pad--plain' : ''}${playing ? ' is-playing' : ''}`}
      role={plain ? 'button' : undefined}
      tabIndex={plain ? 0 : undefined}
      aria-label={plain ? `Play ${sound.name}` : undefined}
      onClick={play}
      onKeyDown={
        plain
          ? (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              play()
            }
          : undefined
      }
    />
  )
}

export default function SoundsPage() {
  const [query, setQuery] = useState('')
  const [needle, setNeedle] = useState('')
  const [sounds, setSounds] = useState<InstantSound[]>([])
  const [pads, setPads] = useState<Record<string, SoundButton>>({})
  const [padCss, setPadCss] = useState('')
  const [next, setNext] = useState<number | null>(null)
  const [status, setStatus] = useState<Status>('loading')
  const [attempt, setAttempt] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  const [focused, setFocused] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState<InstantSound[]>([])
  const players = useRef(new Map<string, HTMLAudioElement>())

  /*
   * Every pad gets its own clip, so tapping a few in a row layers them, the way
   * a soundboard should. Each running clip is one pill in the stop stack.
   */
  const stopClip = useCallback((id: string) => {
    const audio = players.current.get(id)
    if (audio) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      players.current.delete(id)
    }
    setPlaying((list) => list.filter((item) => item.id !== id))
  }, [])

  const stopAll = useCallback(() => {
    for (const audio of players.current.values()) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
    players.current.clear()
    setPlaying([])
  }, [])

  const play = useCallback(
    (sound: InstantSound, button?: SoundButton) => {
      const source = button?.audio ?? sound.sound
      if (!source) return

      const audio = players.current.get(sound.id) ?? new Audio()
      players.current.set(sound.id, audio)
      audio.pause()
      audio.src = source
      audio.currentTime = 0
      audio.onended = () => stopClip(sound.id)
      audio.onerror = () => stopClip(sound.id)

      void audio
        .play()
        .then(() =>
          setPlaying((list) => (list.some((item) => item.id === sound.id) ? list : [...list, sound])),
        )
        .catch(() => stopClip(sound.id))
    },
    [stopClip],
  )

  // A different board takes the clips that were playing with it.
  useEffect(() => {
    stopAll()
  }, [needle, stopAll])

  // Nothing keeps playing once the page is gone.
  useEffect(() => {
    return () => {
      for (const audio of players.current.values()) audio.pause()
    }
  }, [])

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

  // One request per page of sounds: the Worker forwards all of the buttons at
  // once, so a pad only stays plain if its own page did not come back.
  useEffect(() => {
    setPads({})
    setPadCss('')
    if (!sounds.length) return

    const controller = new AbortController()
    loadButtons(
      sounds.map((sound) => sound.slug),
      controller.signal,
    )
      .then((bundle) => {
        if (controller.signal.aborted) return
        setPads(Object.fromEntries(bundle.buttons))
        setPadCss(bundle.css)
      })
      .catch(() => {
        // The board still plays: a plain pad falls back to its own clip URL.
      })

    return () => controller.abort()
  }, [sounds])

  const loadMore = useCallback(() => {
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
  }, [next, needle, loadingMore])

  // The observer is created once per page, so it needs the current loader
  // without being torn down every time a page arrives.
  const moreRef = useRef(loadMore)
  useEffect(() => {
    moreRef.current = loadMore
  }, [loadMore])

  /*
   * The end of the grid is the loader: as it comes into view the next page is
   * asked for, so the board keeps filling while the page is scrolled.
   */
  useEffect(() => {
    const sentinel = sentinelRef.current
    const root = scrollRef.current
    if (!sentinel || !root || next === null) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) moreRef.current()
      },
      { root, rootMargin: '600px 0px' },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [next])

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
      <div className="sounds-page__scroll" ref={scrollRef}>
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
              {sounds.map((sound) => (
                <SoundPad
                  key={sound.id}
                  sound={sound}
                  button={pads[sound.slug]}
                  css={padCss}
                  playing={playing.some((item) => item.id === sound.id)}
                  onPlay={play}
                />
              ))}
            </div>

            {next !== null && (
              <div className="sounds-page__more" ref={sentinelRef}>
                {moreFailed ? (
                  <button type="button" className="sounds-page__more-retry" onClick={loadMore}>
                    That page did not load. Tap to retry.
                  </button>
                ) : (
                  <>
                    <span className="sounds-page__more-spinner" aria-hidden="true" />
                    <span className="sounds-page__more-note">Loading more sounds…</span>
                  </>
                )}
              </div>
            )}
          </>
        )}

        {status === 'empty' && <p className="sounds-page__note">Nothing matches “{needle}”.</p>}
      </div>

      {playing.length > 0 && (
        <div className="sounds-page__stop-stack">
          {playing.map((sound) => (
            <button
              key={sound.id}
              type="button"
              className="sounds-page__stop"
              onClick={() => stopClip(sound.id)}
              aria-label={`Stop ${sound.name}`}
            >
              <GlassSurface
                className="sounds-page__stop-glass"
                width="100%"
                height="100%"
                borderRadius={999}
                backgroundOpacity={0.06}
                saturation={1.2}
                displace={0.4}
              >
                <span className="sounds-page__stop-body">
                  <svg className="sounds-page__stop-icon" viewBox="0 0 12 12" aria-hidden="true">
                    <rect x="1.6" y="1.6" width="8.8" height="8.8" rx="1.6" fill="currentColor" />
                  </svg>
                  <span className="sounds-page__stop-name">{sound.name}</span>
                  <span className="sounds-page__stop-action">Stop</span>
                </span>
              </GlassSurface>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
