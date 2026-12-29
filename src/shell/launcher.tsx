import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { motion } from 'motion/react'
import Icon from '@/ui/icon'
import Join from './join'
import { useHistory } from '@/hooks/use-history'
import { buildGroups, recordLaunch, SURFACES, type LauncherRow } from '@/lib/launcher'
import { matchSpans } from '@/lib/search/smart-score'
import { SCHEMES, setScheme } from '@/lib/scheme'
import { pushToast } from '@/lib/toast'
import { getUiPrefs, setUiPref } from '@/lib/ui-prefs'
import { popProps } from './pop-motion'

const LAUNCHER_ORDER = [
  'games',
  'ai',
  'music',
  'media',
  'literature',
  'chat',
  'members',
  'playables',
  'radio',
  'sounds',
  'vms',
  'cloud-gaming',
  'drive',
  'clips',
  'ptransfer',
  'partners',
  'specialty',
  'mc',
  'check-url',
  'links',
  'paste',
  'updates',
  'settings',
]

const SHORT_SUB: Record<string, string> = {
  games: 'Play browser games',
  ai: 'Ask Stelena AI anything',
  music: 'Stream and queue songs',
  media: 'Watch movies and shows',
  literature: 'Read books and manga',
  chat: 'Talk with your members',
  members: 'Friends, requests and profiles',
  playables: 'Chess, checkers and more',
  radio: 'Live radio stations',
  sounds: 'Play instant sounds',
  vms: 'Streamed browser desktops',
  'cloud-gaming': 'Stream games over WebRTC',
  drive: 'Files, clips and media',
  clips: 'Recorded gameplay clips',
  ptransfer: 'Send a file to someone',
  partners: 'People who back Plutonium',
  specialty: 'ROUNDS, Subnautica and more',
  mc: 'Pluto Minecraft client',
  'check-url': 'See if a link is blocked',
  links: 'Short links on plul.ink',
  paste: 'Share text and code',
  updates: 'Every version and what changed',
  settings: 'Account, servers and appearance',
}

/* Bento sizes for the home tiles. The rest stay as small square tiles. */
const BENTO_SIZE: Record<string, 'wide' | 'tall' | 'large'> = {
  web: 'wide',
  'surface-games': 'large',
  'surface-ai': 'wide',
  'surface-music': 'tall',
  'surface-media': 'wide',
  'surface-playables': 'tall',
  'surface-vms': 'wide',
  'surface-drive': 'tall',
  'surface-specialty': 'wide',
  'surface-settings': 'wide',
}

function homeRows(): LauncherRow[] {
  const byId = new Map(SURFACES.map((surface) => [surface.id, surface]))
  const rows: LauncherRow[] = [
    {
      id: 'web',
      label: 'Web',
      sub: 'Search the web or open an address',
      icon: 'travel_explore',
      navigate: 'pluto://web',
    },
  ]
  for (const id of LAUNCHER_ORDER) {
    const surface = byId.get(id)
    if (!surface) continue
    rows.push({
      id: `surface-${surface.id}`,
      label: surface.title,
      sub: SHORT_SUB[surface.id] ?? surface.sub,
      icon: surface.icon,
      navigate: `pluto://${surface.id}`,
    })
  }
  return rows
}

const EMPTY_GROUPS = [{ title: '', rows: homeRows() }]

/* Paints the parts of a label that match the query. */
function Highlight({ text, query }: { text: string; query: string }) {
  const spans = matchSpans(text, query)
  if (!spans.length) return <>{text}</>
  const parts: ReactNode[] = []
  let at = 0
  spans.forEach(([start, end], index) => {
    if (start > at) parts.push(text.slice(at, start))
    parts.push(
      <mark key={index} className="launcher__hit">
        {text.slice(start, end)}
      </mark>,
    )
    at = end
  })
  if (at < text.length) parts.push(text.slice(at))
  return <>{parts}</>
}

export default function Launcher({
  closing = false,
  onClose,
  onNavigate,
  onNewTab,
  onReload,
}: {
  closing?: boolean
  onClose: () => void
  onNavigate: (input: string) => void
  onNewTab: () => void
  onReload: () => void
}) {
  const history = useHistory()
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const actions = useMemo<LauncherRow[]>(() => {
    const rows: LauncherRow[] = [
      {
        id: 'action-appearance',
        label: 'Open appearance settings',
        sub: 'Schemes, blur, motion and eco mode',
        icon: 'palette',
        navigate: 'pluto://settings?section=appearance',
      },
      {
        id: 'action-settings',
        label: 'Open settings',
        sub: 'Account, servers, proxy engine and more',
        icon: 'settings',
        navigate: 'pluto://settings',
      },
      {
        id: 'action-account',
        label: 'Open account settings',
        sub: 'Sign in, profile and sync',
        icon: 'account_circle',
        navigate: 'pluto://settings?section=account',
      },
      {
        id: 'action-tab',
        label: 'New tab',
        sub: 'Open a fresh new tab page',
        icon: 'add',
        run: () => {
          onNewTab()
          onClose()
        },
      },
      {
        id: 'action-reload',
        label: 'Reload page',
        sub: 'Reload the current tab',
        icon: 'refresh',
        run: () => {
          onReload()
          onClose()
        },
      },
      {
        id: 'action-blur',
        label: 'Toggle blur and transparency',
        sub: 'Soft glass over solid cards',
        icon: 'blur_on',
        run: () => {
          const next = !getUiPrefs().blur
          setUiPref('blur', next)
          pushToast(next ? 'Blur on' : 'Blur off', 'blur_on')
          onClose()
        },
      },
      {
        id: 'action-motion',
        label: 'Toggle UI animations',
        sub: 'Morphing panels and page motion',
        icon: 'animation',
        run: () => {
          const next = !getUiPrefs().motion
          setUiPref('motion', next)
          pushToast(next ? 'Animations on' : 'Animations off', 'animation')
          onClose()
        },
      },
      {
        id: 'action-eco',
        label: 'Toggle eco mode',
        sub: 'Quiet the effects that cost power',
        icon: 'eco',
        run: () => {
          const next = !getUiPrefs().eco
          setUiPref('eco', next)
          pushToast(next ? 'Eco mode on' : 'Eco mode off', 'eco')
          onClose()
        },
      },
    ]

    for (const scheme of SCHEMES) {
      rows.push({
        id: `scheme-${scheme.id}`,
        label: `Set scheme: ${scheme.name}`,
        sub: scheme.sub,
        icon: 'colors',
        run: () => {
          setScheme(scheme.id)
          pushToast(`Scheme set to ${scheme.name}`, 'palette')
          onClose()
        },
      })
    }
    return rows
  }, [onClose, onNewTab, onReload])

  const trimmed = query.trim()
  const groups = useMemo(
    () => (trimmed ? buildGroups(query, history, actions) : EMPTY_GROUPS),
    [query, trimmed, history, actions],
  )
  const rows = useMemo(() => groups.flatMap((group) => group.rows), [groups])
  const isActionMode = trimmed.startsWith('/')

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('.launcher__tile.is-active')?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, rows])

  function finish(row: LauncherRow) {
    recordLaunch(row.id)
    if (row.complete !== undefined) {
      setQuery(row.complete)
      inputRef.current?.focus()
      return
    }
    if (row.run) {
      void Promise.resolve(row.run()).catch(() => {
      })
      return
    }
    if (!row.navigate) return
    onClose()
    onNavigate(row.navigate)
  }

  function submitFreeform() {
    if (!trimmed) return
    onClose()
    onNavigate(trimmed)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (rows.length) setActiveIndex((index) => (index + 1) % rows.length)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (rows.length) setActiveIndex((index) => (index - 1 + rows.length) % rows.length)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const row = rows[activeIndex]
      if (row) finish(row)
      else if (trimmed) submitFreeform()
    }
  }

  const placeholder = !trimmed
    ? 'Type "/" for commands'
    : isActionMode
      ? 'Type a command…'
      : 'Search apps or type a web address…'

  let cursor = -1

  return (
    <>
      <motion.section
        className={`launcher${closing ? ' is-closing' : ''}`}
        role="dialog"
        aria-label="Launcher"
        {...popProps(
          closing,
          { opacity: 0, x: '-50%', y: '85%', scale: 0.8 },
          { opacity: 1, x: '-50%', y: '0%', scale: 1 },
        )}
      >
        <Join corner="tr" className="join--shoulder-bl" />
        <Join corner="tl" className="join--shoulder-br" />
        <div className="launcher__body" ref={listRef}>
          {trimmed && rows.length === 0 && (
            <div className="launcher__empty">
              <Icon name="search_off" />
              No results. Press Enter to search the web.
            </div>
          )}

          {groups.map((group, groupIndex) => (
            <div key={`${group.title}-${groupIndex}`} className="launcher__group">
              {group.title && <div className="launcher__group-title">{group.title}</div>}
              {group.rows.map((row) => {
                cursor += 1
                const index = cursor
                const size = BENTO_SIZE[row.id]
                return (
                  <button
                    key={row.id}
                    type="button"
                    className={`launcher__tile${size ? ` is-${size}` : ''}${index === activeIndex ? ' is-active' : ''}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => finish(row)}
                  >
                    <span className="launcher__tile-icon">
                      <Icon name={row.icon} />
                    </span>
                    <span className="launcher__tile-text">
                      <span className="launcher__tile-label">
                        <Highlight text={row.label} query={trimmed} />
                      </span>
                      {row.sub && (
                        <span className="launcher__tile-sub">
                          <Highlight text={row.sub} query={trimmed} />
                        </span>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>

        <div className="launcher__field">
          <Icon name="search" />
          <input
            ref={inputRef}
            className="launcher__input"
            type="text"
            placeholder={placeholder}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-label="Search or run an action"
          />
          {trimmed && (
            <button type="button" className="icon-btn" onClick={() => setQuery('')} aria-label="Clear">
              <Icon name="close" />
            </button>
          )}
        </div>
      </motion.section>
    </>
  )
}
