import { useEffect, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react'
import Icon from '@/ui/icon'
import { iconForUrl } from '@/lib/launcher'
import { faviconUrl } from '@/lib/favicon'
import { useAccount } from '@/hooks/use-account'
import ProfileAvatar from '@/legacy/components/profile-avatar/profile-avatar'
import { loadAccount } from '@/legacy/lib/pchat/api'
import { getMusicPlayer, subscribeMusicPlayer, trackOf } from '@/legacy/lib/music/player'
import type { Tab } from './use-tabs'
import { usePresence } from './use-presence'
import Join from './join'
import WidgetManager from '@/widgets/widget-manager'

type PageItem = { id: string; label: string; icon: string; url?: string }

const PAGES: PageItem[] = [
  { id: 'games', label: 'Games', icon: 'sports_esports' },
  { id: 'search', label: 'Search', icon: 'search', url: 'pluto://web' },
  { id: 'ai', label: 'AI', icon: 'smart_toy' },
  { id: 'vms', label: 'VMs', icon: 'computer' },
  { id: 'music', label: 'Music', icon: 'music_note' },
  { id: 'media', label: 'Media', icon: 'movie' },
  { id: 'literature', label: 'Literature', icon: 'menu_book' },
  { id: 'members', label: 'Social', icon: 'group' },
]

/* Clips through Partners live in the hamburger menu below the page icons. */
const MENU_PAGES: PageItem[] = [
  { id: 'clips', label: 'Clips', icon: 'movie_filter' },
  { id: 'drive', label: 'Drive', icon: 'folder' },
  { id: 'sounds', label: 'Soundboard', icon: 'graphic_eq' },
  { id: 'ptransfer', label: 'pTransfer', icon: 'swap_horiz' },
  { id: 'check-url', label: 'Check URL', icon: 'travel_explore' },
  { id: 'links', label: 'Links', icon: 'link' },
  { id: 'paste', label: 'Paste', icon: 'content_paste' },
  { id: 'partners', label: 'Partners', icon: 'handshake' },
]

/* The hover label that pops out of the sidebar beside the hovered item. It
   stays mounted so it slides to the next item and swaps the name. */
type SideLabel = { label: string; top: number; open: boolean }

/* Real site icon for web tabs. Falls back to the page icon until the
   favicon service answers or when the site has no icon. */
function TabFavicon({ url }: { url: string }) {
  const src = faviconUrl(url)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [src])
  if (url === 'pluto://web') return <Icon name="search" />
  if (!src || failed) return <Icon name={iconForUrl(url)} />
  return (
    <img
      className="side-tab__favicon"
      src={src}
      alt=""
      width={18}
      height={18}
      draggable={false}
      onError={() => setFailed(true)}
    />
  )
}

export default function Sidebar({
  tabs,
  activeId,
  accountMenuOpen,
  onSelectTab,
  onAddTab,
  onCloseTab,
  onHome,
  onAccountMenu,
  onSettings,
  onNavigate,
}: {
  tabs: Tab[]
  activeId: string | null
  accountMenuOpen: boolean
  onSelectTab: (id: string) => void
  onAddTab: () => void
  onCloseTab: (id: string) => void
  onHome: () => void
  onAccountMenu: (anchorTop: number) => void
  onSettings: () => void
  onNavigate: (input: string) => void
}) {
  const [tip, setTip] = useState<SideLabel | null>(null)
  const [moreTop, setMoreTop] = useState<number | null>(null)
  const [wallpaperOpen, setWallpaperOpen] = useState(false)
  const [widgetsOpen, setWidgetsOpen] = useState(false)
  const moreMenu = usePresence(moreTop, 240)
  const wallpaperMenu = usePresence(wallpaperOpen ? true : null, 240)
  const widgetsMenu = usePresence(widgetsOpen ? true : null, 240)
  const popupOpen = moreMenu.shown !== null || wallpaperMenu.shown !== null || widgetsMenu.shown !== null
  function closePopups() {
    setMoreTop(null)
    setWallpaperOpen(false)
    setWidgetsOpen(false)
  }

  useEffect(() => {
    function onOpenWidgets() {
      hideTip()
      setMoreTop(null)
      setWallpaperOpen(false)
      setWidgetsOpen(true)
    }
    function onOpenWallpaper() {
      hideTip()
      setMoreTop(null)
      setWidgetsOpen(false)
      setWallpaperOpen(true)
    }
    window.addEventListener('plu:open-widgets', onOpenWidgets)
    window.addEventListener('plu:open-wallpaper', onOpenWallpaper)
    return () => {
      window.removeEventListener('plu:open-widgets', onOpenWidgets)
      window.removeEventListener('plu:open-wallpaper', onOpenWallpaper)
    }
  }, [])
  const music = useSyncExternalStore(subscribeMusicPlayer, getMusicPlayer, getMusicPlayer)
  const track = trackOf(music)
  const { user } = useAccount()
  const [accountPhoto, setAccountPhoto] = useState('')

  useEffect(() => {
    if (!user) {
      setAccountPhoto('')
      return
    }
    let alive = true
    void loadAccount(user.uid)
      .then((account) => {
        if (alive) setAccountPhoto(account?.photoUrl ?? '')
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [user])

  function hideTip() {
    setTip((current) => (current ? { ...current, open: false } : current))
  }

  function labelProps(label: string) {
    return { 'data-side-label': label } as Record<string, string>
  }

  /* The label follows the pointer height anywhere on the sidebar: whichever
     labelled item sits at that height gets the label. */
  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    /* The page menu and the Wallpaper Engine panel cover the sidebar edge,
       so no hover label shows while either is open. */
    if (popupOpen) {
      hideTip()
      return
    }
    const items = event.currentTarget.querySelectorAll<HTMLElement>('[data-side-label]')
    let hit: HTMLElement | null = null
    for (const item of items) {
      const rect = item.getBoundingClientRect()
      if (event.clientY >= rect.top && event.clientY <= rect.bottom) {
        hit = item
        break
      }
    }
    if (!hit) {
      hideTip()
      return
    }
    const label = hit.dataset.sideLabel ?? ''
    const rect = hit.getBoundingClientRect()
    const top = rect.top + rect.height / 2
    setTip((current) =>
      current && current.open && current.label === label && current.top === top
        ? current
        : { label, top, open: true },
    )
  }

  return (
    <nav
      className="sidebar"
      aria-label="Desktop sidebar"
      onPointerMove={onPointerMove}
      onPointerLeave={hideTip}
    >
      <button type="button" className="sidebar__logo" onClick={onHome} aria-label="Plutonium home" title="Plutonium">
        <img src="/icon-white.png" alt="" width={26} height={26} draggable={false} />
      </button>

      <div className="sidebar__tabs" role="tablist" aria-label="Open tabs">
        {tabs.map((tab) => (
          <div key={tab.id} className={`side-tab${tab.id === activeId ? ' is-active' : ''}`}>
            <button
              type="button"
              role="tab"
              aria-selected={tab.id === activeId}
              className="side-tab__tab"
              onClick={() => onSelectTab(tab.id)}
              aria-label={tab.title}
              title={tab.title}
            >
              <TabFavicon url={tab.url} />
            </button>
            <button
              type="button"
              className="side-tab__close"
              onClick={() => onCloseTab(tab.id)}
              aria-label={`Close ${tab.title}`}
              title={`Close ${tab.title}`}
            >
              <Icon name="close" />
            </button>
          </div>
        ))}
        {tabs.length < 4 && (
          <button type="button" className="side-tab-add" onClick={onAddTab} aria-label="New tab" title="New tab">
            <Icon name="add" />
          </button>
        )}
      </div>

      <span className="sidebar__rule" aria-hidden="true" />

      <nav className="sidebar__pages" aria-label="Pages">
        {PAGES.map((page) => (
          <button
            key={page.id}
            type="button"
            className="side-page"
            onClick={() => onNavigate(page.url ?? `pluto://${page.id}`)}
            aria-label={page.label}
            {...labelProps(page.label)}
          >
            <Icon name={page.icon} />
          </button>
        ))}
        <button
          type="button"
          className={`side-page${moreTop !== null ? ' is-active' : ''}`}
          onClick={(event) => {
            const top = event.currentTarget.getBoundingClientRect().top
            hideTip()
            setWallpaperOpen(false)
            setWidgetsOpen(false)
            setMoreTop((current) => (current === null ? top : null))
          }}
          aria-label="More pages"
          aria-expanded={moreTop !== null}
          {...labelProps('More')}
        >
          <Icon name="menu" />
        </button>
      </nav>

      <span className="sidebar__spacer" />

      {track && (
        <button
          type="button"
          className={`side-now${music.state === 'playing' ? ' is-playing' : ''}`}
          onClick={() => onNavigate('pluto://music')}
          aria-label={`Now playing: ${track.title} by ${track.artist}`}
          {...labelProps(`Now playing · ${track.title}`)}
        >
          {track.artwork ? (
            <img src={track.artwork} alt="" draggable={false} />
          ) : (
            <Icon name="music_note" />
          )}
          <span className="side-now__bars" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </button>
      )}

      {popupOpen && (
        <button
          type="button"
          className="popup-scrim"
          aria-label="Close menu"
          onClick={closePopups}
        />
      )}

      {wallpaperMenu.shown !== null && (
        <div
          className={`side-menu side-menu--wallpaper${wallpaperMenu.closing ? ' is-closing' : ''}`}
          role="dialog"
          aria-label="Wallpaper Engine"
        >
          <Join corner="tl" />
          <Join corner="bl" />
          <iframe
            className="side-wallpaper__frame"
            src="/wallpaper-engine/index.html"
            title="Wallpaper Engine"
          />
        </div>
      )}

      {widgetsMenu.shown !== null && (
        <div
          className={`side-menu side-menu--widgets${widgetsMenu.closing ? ' is-closing' : ''}`}
          role="dialog"
          aria-label="Widget manager"
        >
          <Join corner="tl" />
          <Join corner="bl" />
          <WidgetManager onClose={() => setWidgetsOpen(false)} />
        </div>
      )}

      {moreMenu.shown !== null && (
        <>
          <div
            className={`side-menu side-menu--pages${moreMenu.closing ? ' is-closing' : ''}`}
            style={{ top: Math.max(64, Math.min(moreMenu.shown - 72, window.innerHeight - 300)) }}
            role="menu"
            aria-label="More pages"
          >
            <Join corner="tl" />
            <Join corner="bl" />
            {MENU_PAGES.map((page) => (
              <button
                key={page.id}
                type="button"
                className="side-menu__item"
                role="menuitem"
                onClick={() => {
                  setMoreTop(null)
                  onNavigate(page.url ?? `pluto://${page.id}`)
                }}
              >
                <Icon name={page.icon} />
                {page.label}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="sidebar__actions">
        <button
          type="button"
          className={`side-btn side-account${accountMenuOpen ? ' is-active' : ''}`}
          onClick={(event) => onAccountMenu(event.currentTarget.getBoundingClientRect().top)}
          aria-label="Account menu"
          aria-expanded={accountMenuOpen}
          {...labelProps('Account')}
        >
          {user ? (
            <ProfileAvatar
              photoUrl={accountPhoto || user.photoUrl || ''}
              name={user.displayName || ''}
              handle={user.email || ''}
              size={26}
            />
          ) : (
            <Icon name="person" />
          )}
        </button>
        <button
          type="button"
          className={`side-btn${wallpaperOpen ? ' is-active' : ''}`}
          onClick={() => {
            hideTip()
            setMoreTop(null)
            setWidgetsOpen(false)
            setWallpaperOpen((current) => !current)
          }}
          aria-label="Wallpaper"
          aria-expanded={wallpaperOpen}
          {...labelProps('Wallpaper')}
        >
          <Icon name="wallpaper" />
        </button>
        <button
          type="button"
          className={`side-btn${widgetsOpen ? ' is-active' : ''}`}
          onClick={() => {
            hideTip()
            setMoreTop(null)
            setWallpaperOpen(false)
            setWidgetsOpen((current) => !current)
          }}
          aria-label="Widgets"
          aria-expanded={widgetsOpen}
          {...labelProps('Widgets')}
        >
          <Icon name="widgets" />
        </button>
        <a
          className="side-btn"
          href="https://discord.gg/R3dJ7hpUXX"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Join Discord"
          {...labelProps('Discord')}
        >
          <i className="fa-brands fa-discord" aria-hidden="true" />
        </a>
        <button
          type="button"
          className="side-btn"
          onClick={() => onNavigate('pluto://updates')}
          aria-label="Updates"
          {...labelProps('Updates')}
        >
          <Icon name="new_releases" />
        </button>
        <button type="button" className="side-btn" onClick={onSettings} aria-label="Settings" {...labelProps('Settings')}>
          <Icon name="settings" />
        </button>
      </div>

      <div
        className={`side-label${tip?.open ? ' is-open' : ''}`}
        style={{ top: tip ? tip.top : 0 }}
        aria-hidden="true"
      >
        <Join corner="tl" className="side-label__join" />
        <Join corner="bl" className="side-label__join" />
        {tip && (
          <span key={tip.label} className="side-label__text">
            {tip.label}
          </span>
        )}
      </div>
    </nav>
  )
}
