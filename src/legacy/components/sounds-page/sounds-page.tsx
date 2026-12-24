import { useCallback, useEffect, useRef, useState } from 'react'
import { onAuthChange } from '@/lib/cloud-store'
import { pushToast } from '@/lib/toast'
import { loadInstants, loadPadTemplate, type InstantSound, type PadTemplate } from '@/legacy/lib/sounds/api'
import { sendSoundToClient, subscribeOpenClients } from '@/legacy/lib/sounds/remote'
import { listFriends, type Friend } from '@/legacy/lib/social/api'
import './sounds-page.css'

const SEARCH_DELAY = 300

type Status = 'loading' | 'ready' | 'empty' | 'error'

/*
 * The Worker forwards one of myinstants' own button elements and its
 * stylesheet, so a pad is that markup in a shadow root: their shading, shadows
 * and red colour keep working, and none of their page styles leak into the
 * board. The whole board wears that one button, so the Worker is asked for one
 * pad instead of one per sound.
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

/* The sanitized pad markup, parsed once and cloned for every pad. */
const buttonTemplates = new Map<string, HTMLTemplateElement>()

function buttonTemplate(html: string) {
  let template = buttonTemplates.get(html)
  if (!template) {
    template = document.createElement('template')
    template.innerHTML = sanitize(html)
    // Their label links back to myinstants; on a pad it is just the name.
    template.content.querySelectorAll('a[href]').forEach((link) => link.removeAttribute('href'))
    template.content.querySelector('.result-page-instant-sharebox')?.remove()
    buttonTemplates.set(html, template)
  }
  return template
}

function plainPad(root: ShadowRoot, name: string) {
  const label = document.createElement('span')
  label.className = 'pad-label'
  label.textContent = name
  root.replaceChildren(label)
}

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="10.8" cy="10.8" r="5.6" />
    <path d="m15.2 15.2 4 4" />
  </svg>
)

const CloseIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="m6.6 6.6 10.8 10.8M17.4 6.6 6.6 17.4" />
  </svg>
)

const GridIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4" y="4" width="7" height="7" rx="1.6" />
    <rect x="13" y="4" width="7" height="7" rx="1.6" />
    <rect x="4" y="13" width="7" height="7" rx="1.6" />
    <rect x="13" y="13" width="7" height="7" rx="1.6" />
  </svg>
)

const StopIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />
  </svg>
)

/*
 * One pad. The button is a real <button> in the shadow root, so it keeps its
 * focus ring and Enter/Space for free; the card around it plays the clip too,
 * because a board is easier to drum on than to aim at. Every pad wears the one
 * forwarded button, with its own name on the label.
 */
function SoundPad({
  sound,
  pad,
  playing,
  onPlay,
}: {
  sound: InstantSound
  pad: PadTemplate | null
  playing: boolean
  onPlay: (sound: InstantSound) => void
}) {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const node = host.current
    if (!node) return

    const root = node.shadowRoot ?? node.attachShadow({ mode: 'open' })
    const css = pad?.css ?? ''
    const sheets = padSheets(css)

    try {
      root.adoptedStyleSheets = sheets
    } catch {
      // Older Safari: same rules, injected as a <style> instead.
      const style = document.createElement('style')
      style.textContent = `${css}\n${PAD_STYLE}`
      root.replaceChildren(style)
    }

    if (!pad) {
      plainPad(root, sound.name)
      return
    }

    const content = buttonTemplate(pad.html).content.cloneNode(true) as DocumentFragment
    const label = content.querySelector('.instant-link')
    if (label) label.textContent = sound.name
    root.replaceChildren(content)
  }, [pad, sound.name])

  const play = () => onPlay(sound)

  const plain = !pad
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

export default function SoundsPage({ initialQuery = '' }: { initialQuery?: string }) {
  const [query, setQuery] = useState(initialQuery)
  const [needle, setNeedle] = useState('')
  const [sounds, setSounds] = useState<InstantSound[]>([])
  const [pad, setPad] = useState<PadTemplate | null>(null)
  const [next, setNext] = useState<number | null>(null)
  const [status, setStatus] = useState<Status>('loading')
  const [attempt, setAttempt] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState<InstantSound[]>([])
  const players = useRef(new Map<string, HTMLAudioElement>())

  // Friends whose open clients can be targeted, plus who is online right now.
  const [friends, setFriends] = useState<Friend[]>([])
  const [signedIn, setSignedIn] = useState(false)
  const [targetUid, setTargetUid] = useState('')
  const [sendingName, setSendingName] = useState('')
  const [sendError, setSendError] = useState('')
  const [openFriends, setOpenFriends] = useState<Set<string>>(new Set())
  const targetFriend = targetUid ? friends.find((friend) => friend.uid === targetUid) ?? null : null

  useEffect(() => {
    return subscribeOpenClients(
      friends.map((friend) => friend.uid),
      setOpenFriends,
    )
  }, [friends])

  useEffect(() => {
    setQuery(initialQuery)
  }, [initialQuery])

  useEffect(() => {
    let alive = true
    let requestId = 0
    const stop = onAuthChange((user) => {
      const run = ++requestId
      setSignedIn(Boolean(user))
      setFriends([])
      setTargetUid('')
      setSendError('')
      if (!user) return
      listFriends(user.uid)
        .then((list) => {
          if (alive && run === requestId) setFriends(list)
        })
        .catch(() => {})
    })
    return () => {
      alive = false
      stop()
    }
  }, [])

  // A friend who closes their client is no longer a target.
  useEffect(() => {
    if (targetUid && friends.length > 0 && !openFriends.has(targetUid)) setTargetUid('')
  }, [targetUid, friends, openFriends])

  /*
   * Every pad gets its own clip, so tapping a few in a row layers them, the way
   * a soundboard should. Each running clip is one chip in the bar at the foot.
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
    (sound: InstantSound) => {
      const source = sound.sound
      if (!source) return

      if (targetFriend) {
        setSendError('')
        setSendingName(sound.name)
        sendSoundToClient(targetFriend.uid, { name: sound.name, sound: source })
          .then(() => pushToast(`Played on @${targetFriend.handle || targetFriend.name}`, 'graphic_eq'))
          .catch((error: unknown) => {
            setSendError(error instanceof Error ? error.message : 'Could not send the sound.')
          })
          .finally(() => setSendingName(''))
        return
      }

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
    [stopClip, targetFriend],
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

  // One button for the whole board. The Worker forwards a single red pad and
  // every pad wears it, so a page of a hundred costs one request, not a batch
  // of slugs. A failed load leaves plain pads that still play their own clip.
  useEffect(() => {
    let live = true
    loadPadTemplate().then((template) => {
      if (live) setPad(template)
    })
    return () => {
      live = false
    }
  }, [])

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
      <div className="sounds-page__top">
        <label className="sounds-page__search">
          <span className="sounds-page__search-icon" aria-hidden="true">
            <SearchIcon />
          </span>
          <input
            value={query}
            placeholder="search sounds"
            aria-label="Search sounds"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query.length > 0 && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search">
              <CloseIcon />
            </button>
          )}
        </label>
      </div>

      <div className="sounds-page__body">
        <aside className="sounds-page__rail">
          <p className="sounds-page__label">board</p>
          <nav className="sounds-page__nav">
            <button type="button" className="is-active" onClick={() => setQuery('')}>
              <GridIcon />
              all sounds
            </button>
          </nav>
          <p className="sounds-page__label sounds-page__label--targets">play on</p>
          <div className="sounds-page__targets">
            <button
              type="button"
              className={`sounds-page__target${targetUid === '' ? ' is-active' : ''}`}
              onClick={() => {
                setTargetUid('')
                setSendError('')
              }}
            >
              <span className="sounds-page__target-name">my client</span>
            </button>
            {friends.map((friend) => {
              const online = openFriends.has(friend.uid)
              return (
                <button
                  key={friend.uid}
                  type="button"
                  className={`sounds-page__target${targetUid === friend.uid ? ' is-active' : ''}`}
                  disabled={!online}
                  title={online ? `Play on @${friend.handle || friend.name}` : `@${friend.handle || friend.name} does not have Plutonium open`}
                  onClick={() => {
                    setTargetUid(friend.uid)
                    setSendError('')
                  }}
                >
                  <span className="sounds-page__target-name">{friend.name || friend.handle}</span>
                  <span className={`sounds-page__dot${online ? ' is-online' : ''}`} aria-hidden="true" />
                </button>
              )
            })}
          </div>
          {!signedIn && (
            <p className="sounds-page__hint">Sign in to play sounds on an open friend&apos;s client.</p>
          )}
          {signedIn && friends.length === 0 && (
            <p className="sounds-page__hint">Add friends in Social to play sounds on their client.</p>
          )}
          {targetFriend ? (
            <p className="sounds-page__hint">
              Tap a pad to play it on @{targetFriend.handle || targetFriend.name}&apos;s open client.
            </p>
          ) : (
            <p className="sounds-page__hint">Tap a pad to play it here. Pads layer, so a few can run at once.</p>
          )}
          {sendingName && <p className="sounds-page__hint">Sending “{sendingName}”…</p>}
          {sendError && <p className="sounds-page__error-note">{sendError}</p>}
        </aside>

        <main className="sounds-page__main" ref={scrollRef}>
          <div className="sounds-page__section-head">
            <h2>{needle ? `results for “${needle}”` : 'sounds'}</h2>
            <span className="sounds-page__count">{meta}</span>
          </div>

          {status === 'error' && (
            <div className="sounds-page__error">
              <p>The soundboard service did not answer. Try again in a moment.</p>
              <button type="button" onClick={() => setAttempt((value) => value + 1)}>
                retry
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
                    pad={pad}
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
                      <img className="sounds-page__more-spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                      <span className="sounds-page__more-note">Loading more sounds…</span>
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {status === 'empty' && <p className="sounds-page__note">Nothing matches “{needle}”.</p>}
        </main>
      </div>

      {playing.length > 0 && (
        <div className="sounds-page__bar">
          <span className="sounds-page__bar-label">playing</span>
          <div className="sounds-page__chips">
            {playing.map((sound) => (
              <button
                key={sound.id}
                type="button"
                className="sounds-page__chip"
                onClick={() => stopClip(sound.id)}
                aria-label={`Stop ${sound.name}`}
              >
                <span className="sounds-page__chip-icon" aria-hidden="true">
                  <StopIcon />
                </span>
                <span className="sounds-page__chip-name">{sound.name}</span>
              </button>
            ))}
          </div>
          <button type="button" className="sounds-page__stop-all" onClick={stopAll}>
            stop all
          </button>
        </div>
      )}
    </div>
  )
}
