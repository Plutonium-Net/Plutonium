import { useEffect, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react'
import { motion } from 'motion/react'
import Icon from '@/ui/icon'
import { iconForUrl } from '@/lib/launcher'
import { faviconUrl } from '@/lib/favicon'
import { useAccount } from '@/hooks/use-account'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'
import { loadAccount } from '@/features/lib/pchat/api'
import { getMusicPlayer, subscribeMusicPlayer, trackOf } from '@/features/lib/music/player'
import type { Tab } from './use-tabs'
import { usePresence } from './use-presence'
import Join from './join'
import WidgetManager from '@/widgets/widget-manager'
import { TUTORIAL_SIDEBAR_EVENT } from '@/lib/tutorial'
import { calmMotion, popItem, popProps } from './pop-motion'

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
  onAccountMenu: (anchorTop: number) => void
  onSettings: () => void
  onNavigate: (input: string) => void
}) {
  const [tip, setTip] = useState<SideLabel | null>(null)
  const [moreTop, setMoreTop] = useState<number | null>(null)
  const [wallpaperOpen, setWallpaperOpen] = useState(false)
  const [widgetsOpen, setWidgetsOpen] = useState(false)
  const [logoOpen, setLogoOpen] = useState(false)
  const moreMenu = usePresence(moreTop, 480)
  const wallpaperMenu = usePresence(wallpaperOpen ? true : null, 480)
  const widgetsMenu = usePresence(widgetsOpen ? true : null, 480)
  const logoMenu = usePresence(logoOpen ? true : null, 480)
  const popupOpen =
    moreMenu.shown !== null ||
    wallpaperMenu.shown !== null ||
    widgetsMenu.shown !== null ||
    logoMenu.shown !== null
  function closePopups() {
    setMoreTop(null)
    setWallpaperOpen(false)
    setWidgetsOpen(false)
    setLogoOpen(false)
  }

  useEffect(() => {
    function onOpenWidgets() {
      hideTip()
      setMoreTop(null)
      setWallpaperOpen(false)
      setLogoOpen(false)
      setWidgetsOpen(true)
    }
    function onOpenWallpaper() {
      hideTip()
      setMoreTop(null)
      setWidgetsOpen(false)
      setLogoOpen(false)
      setWallpaperOpen(true)
    }
    window.addEventListener('plu:open-widgets', onOpenWidgets)
    window.addEventListener('plu:open-wallpaper', onOpenWallpaper)
    return () => {
      window.removeEventListener('plu:open-widgets', onOpenWidgets)
      window.removeEventListener('plu:open-wallpaper', onOpenWallpaper)
    }
  }, [])

  /* The guided tour opens and closes the sidebar menus on its steps. */
  useEffect(() => {
    function onTutorialExpand(event: Event) {
      const target = (event as CustomEvent<string>).detail
      setTip((current) => (current ? { ...current, open: false } : current))
      setWallpaperOpen(false)
      setWidgetsOpen(false)
      if (target === 'more') {
        setLogoOpen(false)
        const button = document.querySelector<HTMLElement>('.sidebar__pages .side-page[aria-label="More pages"]')
        setMoreTop(button ? button.getBoundingClientRect().top : 220)
        return
      }
      setMoreTop(null)
      setLogoOpen(target === 'logo')
    }
    window.addEventListener(TUTORIAL_SIDEBAR_EVENT, onTutorialExpand)
    return () => window.removeEventListener(TUTORIAL_SIDEBAR_EVENT, onTutorialExpand)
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

  const activeTabUrl = tabs.find((tab) => tab.id === activeId)?.url ?? ''
  /* Pages squish a little on press and grow a little on hover. */
  const tapProps = calmMotion()
    ? {}
    : {
        whileTap: { scale: 0.84 },
        whileHover: { scale: 1.06 },
        transition: { type: 'spring' as const, stiffness: 520, damping: 18, mass: 0.5 },
      }

  return (
    <nav
      className="sidebar"
      aria-label="Desktop sidebar"
      onPointerMove={onPointerMove}
      onPointerLeave={hideTip}
    >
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
        {PAGES.map((page) => {
          const url = page.url ?? `pluto://${page.id}`
          const active = activeTabUrl === url || activeTabUrl.startsWith(`${url}?`)
          return (
            <motion.button
              key={page.id}
              type="button"
              className={`side-page${active ? ' is-active' : ''}`}
              onClick={() => onNavigate(url)}
              aria-label={page.label}
              aria-current={active ? 'page' : undefined}
              {...tapProps}
              {...labelProps(page.label)}
            >
              <Icon name={page.icon} />
            </motion.button>
          )
        })}
        <motion.button
          type="button"
          className={`side-page${moreTop !== null ? ' is-active' : ''}`}
          onClick={(event) => {
            const top = event.currentTarget.getBoundingClientRect().top
            hideTip()
            setWallpaperOpen(false)
            setWidgetsOpen(false)
            setLogoOpen(false)
            setMoreTop((current) => (current === null ? top : null))
          }}
          aria-label="More pages"
          aria-expanded={moreTop !== null}
          {...tapProps}
          {...labelProps('More')}
        >
          <Icon name="menu" />
        </motion.button>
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
        <motion.div
          className={`side-menu side-menu--wallpaper${wallpaperMenu.closing ? ' is-closing' : ''}`}
          role="dialog"
          aria-label="Wallpaper Engine"
          {...popProps(
            wallpaperMenu.closing,
            { opacity: 0, x: 0, y: '-50%', scale: 0.86 },
            { opacity: 1, x: 0, y: '-50%', scale: 1 },
          )}
        >
          <Join corner="tl" />
          <Join corner="bl" />
          <iframe
            className="side-wallpaper__frame"
            src="/wallpaper-engine/index.html"
            title="Wallpaper Engine"
          />
        </motion.div>
      )}

      {widgetsMenu.shown !== null && (
        <motion.div
          className={`side-menu side-menu--widgets${widgetsMenu.closing ? ' is-closing' : ''}`}
          role="dialog"
          aria-label="Widget manager"
          {...popProps(
            widgetsMenu.closing,
            { opacity: 0, x: 0, y: '-50%', scale: 0.86 },
            { opacity: 1, x: 0, y: '-50%', scale: 1 },
          )}
        >
          <Join corner="tl" />
          <Join corner="bl" />
          <WidgetManager onClose={() => setWidgetsOpen(false)} />
        </motion.div>
      )}

      {moreMenu.shown !== null && (
        <>
          <motion.div
            className={`side-menu side-menu--pages${moreMenu.closing ? ' is-closing' : ''}`}
            style={{ top: Math.max(64, Math.min(moreMenu.shown - 72, window.innerHeight - 300)) }}
            role="menu"
            aria-label="More pages"
            {...popProps(
              moreMenu.closing,
              { opacity: 0, x: 0, scale: 0.84 },
              { opacity: 1, x: 0, scale: 1 },
            )}
          >
            <Join corner="tl" />
            <Join corner="bl" />
            {MENU_PAGES.map((page, index) => (
              <motion.button
                key={page.id}
                type="button"
                className="side-menu__item"
                role="menuitem"
                {...popItem(index)}
                onClick={() => {
                  setMoreTop(null)
                  onNavigate(page.url ?? `pluto://${page.id}`)
                }}
              >
                <Icon name={page.icon} />
                {page.label}
              </motion.button>
            ))}
          </motion.div>
        </>
      )}

      {logoMenu.shown !== null && (
        <motion.div
          className={`side-menu side-menu--corner${logoMenu.closing ? ' is-closing' : ''}`}
          role="menu"
          aria-label="Secondary menu"
          {...popProps(
            logoMenu.closing,
            { opacity: 0, x: 0, y: 0, scale: 0.84 },
            { opacity: 1, x: 0, y: 0, scale: 1 },
          )}
        >
          <Join corner="tl" />
          <Join corner="tl" className="join--shoulder-br" />
          <motion.button
            type="button"
            className="side-menu__item"
            role="menuitem"
            {...popItem(0)}
            onClick={() => {
              hideTip()
              setLogoOpen(false)
              setMoreTop(null)
              setWidgetsOpen(false)
              setWallpaperOpen(true)
            }}
          >
            <Icon name="wallpaper" />
            Wallpaper
          </motion.button>
          <motion.button
            type="button"
            className="side-menu__item"
            role="menuitem"
            {...popItem(1)}
            onClick={() => {
              hideTip()
              setLogoOpen(false)
              setMoreTop(null)
              setWallpaperOpen(false)
              setWidgetsOpen(true)
            }}
          >
            <Icon name="widgets" />
            Widgets
          </motion.button>
          <motion.a
            className="side-menu__item"
            role="menuitem"
            href="https://discord.gg/R3dJ7hpUXX"
            target="_blank"
            rel="noopener noreferrer"
            {...popItem(2)}
            onClick={() => setLogoOpen(false)}
          >
            <i className="fa-brands fa-discord" aria-hidden="true" />
            Discord
          </motion.a>
          <motion.button
            type="button"
            className="side-menu__item"
            role="menuitem"
            {...popItem(3)}
            onClick={() => {
              setLogoOpen(false)
              onNavigate('pluto://updates')
            }}
          >
            <Icon name="new_releases" />
            Updates
          </motion.button>
          <motion.button
            type="button"
            className="side-menu__item"
            role="menuitem"
            {...popItem(4)}
            onClick={() => {
              setLogoOpen(false)
              onNavigate('pluto://status')
            }}
          >
            <Icon name="monitor_heart" />
            Status
          </motion.button>
          <motion.button
            type="button"
            className="side-menu__item"
            role="menuitem"
            {...popItem(5)}
            onClick={() => {
              setLogoOpen(false)
              onSettings()
            }}
          >
            <Icon name="settings" />
            Settings
          </motion.button>
        </motion.div>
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
          className={`side-btn side-logo${logoOpen ? ' is-active' : ''}`}
          onClick={() => {
            hideTip()
            setMoreTop(null)
            setWallpaperOpen(false)
            setWidgetsOpen(false)
            setLogoOpen((current) => !current)
          }}
          aria-label="Plutonium menu"
          aria-expanded={logoOpen}
        >
          <img src="/icon-white.png" alt="" width={26} height={26} draggable={false} />
        </button>
      </div>

      <motion.div
        className={`side-label${tip?.open ? ' is-open' : ''}`}
        aria-hidden="true"
        initial={false}
        animate={{
          top: tip ? tip.top : 0,
          opacity: tip?.open ? 1 : 0,
          x: 0,
          y: '-50%',
        }}
        transition={
          calmMotion()
            ? { duration: 0 }
            : {
                top: { type: 'spring', stiffness: 520, damping: 30, mass: 0.7 },
                opacity: { duration: 0.14 },
              }
        }
      >
        <Join corner="tl" className="side-label__join" />
        <Join corner="bl" className="side-label__join" />
        {tip && (
          <span key={tip.label} className="side-label__text">
            {tip.label}
          </span>
        )}
      </motion.div>
    </nav>
  )
}
