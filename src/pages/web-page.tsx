import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react'
import Icon from '@/ui/icon'
import { useHistory } from '@/hooks/use-history'
import { useNet } from '@/hooks/use-net'
import { loadApps, type AppEntry } from '@/lib/apps'
import { faviconUrl } from '@/lib/favicon'
import { ENGINES, familyFor, type EngineId } from '@/lib/net/engines'
import { setEngine, setRegion } from '@/lib/net/net-store'
import { serversFor, type RegionFamily } from '@/lib/net/regions'
import { engineById, SEARCH_ENGINES } from '@/lib/net/url'
import { addQuickLink, removeQuickLink, useQuickLinks, type QuickLink } from '@/lib/quick-links'
import { setUiPref, useUiPrefs } from '@/lib/ui-prefs'

/* Search prompt picked fresh on each visit, with lines for each time of day. */
function greeting() {
  const hour = new Date().getHours()
  let messages = [
    'What can I help you find?',
    'What do you want to look up?',
    'What are you curious about?',
    'What can I find for you?',
  ]
  if (hour < 5) {
    messages = ['What are we looking up?', 'What can I find for you?', 'Where to tonight?', 'What are you curious about?']
  } else if (hour < 12) {
    messages = ['What can I find for you?', 'What are we looking up today?', 'What do you want to find?', 'Where should we start?']
  } else if (hour < 18) {
    messages = ['What can I help you figure out?', 'What can I find for you?', 'What are you looking for?', 'What do you want to know?']
  }
  return messages[Math.floor(Math.random() * messages.length)]
}


type Suggestion =
  | { kind: 'search'; id: string; label: string; sub: string; icon: string; value: string }
  | { kind: 'history'; id: string; label: string; sub: string; icon: string; href: string }
  | { kind: 'app'; id: string; label: string; sub: string; icon: string; href: string }

/* Real site icon for a quick link tile. Falls back to the brand font icon
   until the favicon service answers or when the site has no icon. */
function TileIcon({ link }: { link: QuickLink }) {
  const src = faviconUrl(link.url)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [src])

  if (src && !failed) {
    return (
      <img
        className="webstart__tile-favicon"
        src={src}
        alt=""
        width={26}
        height={26}
        draggable={false}
        onError={() => setFailed(true)}
      />
    )
  }
  if (link.icon) return <i className={link.icon} aria-hidden="true" />
  return <Icon name="public" />
}

/* Small dropdown for the search bar: proxy engine or proxy server. */
function BarMenu({
  label,
  title,
  items,
  activeId,
  onPick,
}: {
  label: string
  title: string
  items: { id: string; label: string }[]
  activeId: string | undefined
  onPick: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onDown(event: MouseEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [open])

  const active = items.find((item) => item.id === activeId)

  return (
    <div className="webstart__menu-picker" ref={ref}>
      <button
        type="button"
        className="webstart__menu-trigger"
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="webstart__menu-label">{active?.label ?? label}</span>
        <Icon name="expand_more" className="webstart__engine-caret" />
      </button>
      {open && (
        <div className="webstart__engine-menu" role="listbox" aria-label={title}>
          {items.map((item) => {
            const on = item.id === activeId
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={on}
                className={`webstart__engine-option${on ? ' is-active' : ''}`}
                onClick={() => {
                  onPick(item.id)
                  setOpen(false)
                }}
              >
                <span>{item.label}</span>
                {on && <Icon name="check" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* Browser start page: a search and address bar with engine choice and quick
   links. A query goes to the web, an address opens the site. */
export default function WebPage({ onNavigate }: { onNavigate: (value: string) => void }) {
  const history = useHistory()
  const prefs = useUiPrefs()
  const engine = engineById(prefs.searchEngine)
  const links = useQuickLinks()
  const net = useNet()
  const proxyFamily = familyFor(net.engine)
  const proxyServers = proxyFamily ? serversFor(proxyFamily) : []
  const [message] = useState(greeting)
  const [value, setValue] = useState('')
  const [apps, setApps] = useState<AppEntry[]>([])
  const [activeIndex, setActiveIndex] = useState(0)
  const [open, setOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [linkName, setLinkName] = useState('')
  const [linkUrl, setLinkUrl] = useState('')
  const [addError, setAddError] = useState('')
  const [engineOpen, setEngineOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const engineRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    let live = true
    loadApps()
      .then((list) => {
        if (live) setApps(list)
      })
      .catch(() => {
      })
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    function onPointer(event: MouseEvent) {
      if (!formRef.current?.contains(event.target as Node)) setOpen(false)
      if (!engineRef.current?.contains(event.target as Node)) setEngineOpen(false)
    }
    window.addEventListener('mousedown', onPointer)
    return () => window.removeEventListener('mousedown', onPointer)
  }, [])

  const trimmed = value.trim()

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!trimmed) return []
    const needle = trimmed.toLowerCase()
    const list: Suggestion[] = [
      {
        kind: 'search',
        id: 'search-web',
        label: `Search ${engine.name} for “${trimmed}”`,
        sub: 'The web',
        icon: 'search',
        value: trimmed,
      },
    ]

    const seen = new Set<string>()
    for (const entry of history) {
      if (list.length >= 5) break
      if (!entry.href || seen.has(entry.href)) continue
      if (!entry.title.toLowerCase().includes(needle) && !entry.href.toLowerCase().includes(needle)) continue
      seen.add(entry.href)
      list.push({
        kind: 'history',
        id: `h-${entry.id}`,
        label: entry.title,
        sub: entry.sub || entry.href,
        icon: 'history',
        href: entry.href,
      })
    }

    for (const app of apps) {
      if (list.length >= 7) break
      if (!app.name.toLowerCase().includes(needle) && !app.description.toLowerCase().includes(needle)) continue
      list.push({
        kind: 'app',
        id: `a-${app.id}`,
        label: app.name,
        sub: app.description,
        icon: app.icon,
        href: app.url,
      })
    }

    return list
  }, [trimmed, engine.name, history, apps])

  useEffect(() => {
    setActiveIndex(0)
  }, [trimmed])

  function go(next: string) {
    const target = next.trim()
    if (!target) return
    setOpen(false)
    onNavigate(target)
  }

  function submitLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!addQuickLink({ url: linkUrl, name: linkName })) {
      setAddError('Enter a web address that is not on the list yet.')
      return
    }
    setAddOpen(false)
    setLinkName('')
    setLinkUrl('')
    setAddError('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (open && suggestions[activeIndex]) {
      const pick = suggestions[activeIndex]
      if (pick.kind === 'search') go(pick.value)
      else go(pick.href)
      return
    }
    go(trimmed)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!open || !suggestions.length) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => (index + 1) % suggestions.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => (index - 1 + suggestions.length) % suggestions.length)
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div className="webstart">
      <div className="webstart__head">
        <h1>{message}</h1>
      </div>

      <form className="webstart__form" ref={formRef} onSubmit={submit}>
        <div
          className="webstart__box"
          onMouseDown={(event) => {
            /* A click on the empty part of the box puts the caret in the field. */
            const target = event.target as HTMLElement
            if (target.closest('button, input, textarea, a')) return
            event.preventDefault()
            inputRef.current?.focus()
            setOpen(true)
          }}
        >
          <input
            ref={inputRef}
            className="webstart__input"
            type="text"
            value={value}
            onChange={(event) => {
              setValue(event.target.value)
              setOpen(true)
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder={`Search with ${engine.name} or type an address`}
            aria-label="Search the web or type an address"
            spellCheck={false}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
          />
          <div className="webstart__row">
            <div className="webstart__side webstart__engine-picker" ref={engineRef}>
              <button
                type="button"
                className="webstart__engine-trigger"
                aria-haspopup="listbox"
                aria-expanded={engineOpen}
                title="Choose search engine"
                onClick={() => {
                  setEngineOpen((current) => !current)
                  setOpen(false)
                }}
              >
                <span className="webstart__engine-mark">
                  <Icon name="search" />
                </span>
                <span className="webstart__engine-name">{engine.name}</span>
                <Icon name="expand_more" className="webstart__engine-caret" />
              </button>
              {engineOpen && (
                <div className="webstart__engine-menu" role="listbox" aria-label="Search engine">
                  {SEARCH_ENGINES.map((item) => {
                    const active = item.id === engine.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={`webstart__engine-option${active ? ' is-active' : ''}`}
                        onClick={() => {
                          setUiPref('searchEngine', item.id)
                          setEngineOpen(false)
                        }}
                      >
                        <span>{item.name}</span>
                        {active && <Icon name="check" />}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
            <div className="webstart__side">
              <BarMenu
                label="Proxy"
                title="Proxy engine"
                items={ENGINES.map((option) => ({ id: option.id, label: option.label }))}
                activeId={net.engine}
                onPick={(id) => void setEngine(id as EngineId)}
              />
              {proxyFamily && (
                <BarMenu
                  label="Server"
                  title="Proxy server"
                  items={proxyServers.map((server) => ({ id: server.id, label: server.label }))}
                  activeId={net.regions[proxyFamily]}
                  onPick={(id) => void setRegion(proxyFamily as RegionFamily, id)}
                />
              )}
              <button
                type="submit"
                className="webstart__send"
                aria-label="Search"
                title="Search"
                disabled={!trimmed && !(open && suggestions[activeIndex])}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 19V5M6 11l6-6 6 6" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        {open && suggestions.length > 0 && (
          <div className="webstart__suggest" role="listbox" aria-label="Suggestions">
            {suggestions.map((item, index) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                className={`webstart__suggest-row${index === activeIndex ? ' is-active' : ''}`}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => go(item.kind === 'search' ? item.value : item.href)}
              >
                <span className="webstart__suggest-icon">
                  {item.kind === 'app' ? <i className={item.icon} aria-hidden="true" /> : <Icon name={item.icon} />}
                </span>
                <span className="webstart__suggest-text">
                  <span className="webstart__suggest-label">{item.label}</span>
                  <span className="webstart__suggest-sub">{item.sub}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </form>

      <section className="webstart__section">
        <div className="webstart__tiles">
          {links.map((link) => (
            <div key={link.id} className="webstart__tile">
              <button
                type="button"
                className="webstart__tile-btn"
                title={link.url}
                style={link.color ? ({ '--app-color': link.color } as CSSProperties) : undefined}
                onClick={() => go(link.url)}
              >
                <span className="webstart__tile-icon">
                  <TileIcon link={link} />
                </span>
              </button>
              <span className="webstart__tile-name">{link.name}</span>
              <button
                type="button"
                className="webstart__tile-remove"
                aria-label={`Remove ${link.name}`}
                title={`Remove ${link.name}`}
                onClick={() => removeQuickLink(link.id)}
              >
                <Icon name="close" />
              </button>
            </div>
          ))}
          <div className="webstart__tile">
            <button
              type="button"
              className="webstart__tile-btn webstart__tile-btn--add"
              title="Add a link"
              aria-label="Add a link"
              onClick={() => {
                setAddOpen(true)
                setAddError('')
              }}
            >
              <span className="webstart__tile-icon">
                <Icon name="add" />
              </span>
            </button>
            <span className="webstart__tile-name">Add</span>
          </div>
        </div>
        {addOpen && (
          <form className="webstart__add" onSubmit={submitLink}>
            <input
              className="webstart__add-input"
              type="text"
              placeholder="Name (optional)"
              value={linkName}
              onChange={(event) => setLinkName(event.target.value)}
              aria-label="Link name"
              maxLength={40}
            />
            <input
              className="webstart__add-input"
              type="text"
              placeholder="example.com"
              value={linkUrl}
              onChange={(event) => setLinkUrl(event.target.value)}
              aria-label="Link address"
              autoFocus
              spellCheck={false}
              autoComplete="off"
            />
            <button type="submit" className="webstart__add-save">
              Add
            </button>
            <button
              type="button"
              className="webstart__add-cancel"
              onClick={() => {
                setAddOpen(false)
                setAddError('')
              }}
            >
              Cancel
            </button>
            {addError && <span className="webstart__add-error">{addError}</span>}
          </form>
        )}
      </section>

    </div>
  )
}
