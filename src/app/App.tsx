import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import Wallpaper from '@/shell/wallpaper'
import Visualizer from '@/shell/visualizer'
import BackgroundLyrics from '@/shell/background-lyrics'
import { initWallpaperEngine } from '@/lib/wallpaper-engine'
import Sidebar from '@/shell/sidebar'
import SideMenu from '@/shell/side-menu'
import ContextMenu from '@/shell/context-menu'
import WebTabBar from '@/shell/web-tab-bar'
import DeskFrame from '@/shell/desk-frame'
import Dashboard, { type DashTab } from '@/shell/dashboard'
import Sliders from '@/shell/sliders'
import Launcher from '@/shell/launcher'
import AccountDialog from '@/shell/account-dialog'
import Tutorial from '@/ui/tutorial'
import {
  markTutorialSeen,
  TUTORIAL_REQUEST_EVENT,
  TUTORIAL_SIDEBAR_EVENT,
  type TutorialExpand,
  type TutorialRequest,
} from '@/lib/tutorial'
import AddressBar from '@/shell/address-bar'
import PageFrame from '@/shell/page-frame'
import { useTabs } from '@/shell/use-tabs'
import { usePresence } from '@/shell/use-presence'
import HomePage from '@/pages/home-page'
import SettingsPage from '@/pages/settings-page'
import FeaturePage from '@/pages/feature-page'
import CheckUrlPage from '@/pages/check-url-page'
import LinksPage from '@/pages/links-page'
import UpdatesPage from '@/pages/updates-page'
import StatusPage from '@/pages/status-page'
import SearchPage from '@/pages/search-page'

/* The paste page carries the code highlighter, so it loads on its own chunk. */
const PastePage = lazy(() => import('@/pages/paste-page'))
import WebPage from '@/pages/web-page'
import AppView, { hasAppPage } from '@/pages/app-view'
import ToastHost from '@/ui/toasts'
import LockScreen from '@/ui/lock-screen'
import WindowFrame from '@/app/window-frame'
import { motion } from 'motion/react'
import { windowMotion } from '@/shell/pop-motion'
import { WIN_MIN_H, WIN_MIN_W, WIN_PAD, snapRect, windowRects, type Slot, type SnapPosition, type ThreeLayout } from '@/app/win-geom'
import { useNet } from '@/hooks/use-net'
import { resolveUrl } from '@/lib/pluto-routes'
import { isWebUrl } from '@/lib/net/url'
import { useScheme } from '@/lib/scheme'
import { useUiPrefs } from '@/lib/ui-prefs'
import '@/lib/custom-cursor'
import { saveDesk, useDeskSync } from '@/lib/window-sync'
import TransferOverlay from '@/features/components/transfer-overlay/transfer-overlay'
import ClipToaster from '@/features/components/clip-button/clip-toaster'
import PchatToast from '@/features/components/pchat-toast/pchat-toast'
import VoiceCall from '@/features/components/voice-call/voice-call'
import ScreenOverlay from '@/features/components/screen-overlay/screen-overlay'
import { startPresenceTracker } from '@/features/lib/presence/tracker'
import { startSoundboardListener } from '@/features/lib/sounds/remote'
import { startScreenListener } from '@/features/lib/screens/remote'
import { startReloadListener } from '@/features/lib/remote-reload'
import { useCloak } from '@/features/hooks/use-cloak'
import { applyCloak } from '@/features/lib/cloak-disguise'
import { initExtensions, setExtensionHost } from '@/features/lib/extensions/sapphire'
import '@/features/lib/radio/sync'
import '@/features/lib/music/sync'

initWallpaperEngine()

/* Shared paste links use /paste/<id> on the site. */
const partyGamesPath = () => /^\/party-games\/?$/.test(window.location.pathname)

function pasteIdFromPath() {
  const match = /^\/paste\/([a-z0-9_-]{3,6})\/?$/i.exec(window.location.pathname)
  return match ? match[1].toLowerCase() : ''
}

export default function App() {
  const {
    tabs,
    activeId,
    addTab,
    openWindow,
    selectTab,
    closeTab,
    restoreTabs,
    hideTabs,
    restoreHiddenTabs,
    navigate,
    back,
    forward,
    newTabPage,
    addWebTab,
    selectWebTab,
    closeWebTab,
    moveWebTab,
  } = useTabs()
  const deskSync = useDeskSync()
  const net = useNet()
  useScheme()
  const prefs = useUiPrefs()
  const cloak = useCloak()

  const [launcherOpen, setLauncherOpen] = useState(false)
  const [customRects, setCustomRects] = useState<Record<string, Slot>>({})
  const [threeLayout, setThreeLayout] = useState<ThreeLayout>('left')
  const [gesture, setGesture] = useState<{ id: string; mode: 'move' | 'resize' } | null>(null)
  const [dashboardTab, setDashboardTab] = useState<DashTab | null>(null)
  const [slidersOpen, setSlidersOpen] = useState(false)
  const [accountMenuTop, setAccountMenuTop] = useState<number | null>(null)
  const [accountOpen, setAccountOpen] = useState(false)
  const [tutorialOpen, setTutorialOpen] = useState(false)
  const [tutorialRequest, setTutorialRequest] = useState<TutorialRequest | null>(null)
  const tutorialOpenRef = useRef(false)
  tutorialOpenRef.current = tutorialOpen
  const [reloadToken, setReloadToken] = useState(0)
  /* Per-window reload counter for the app pages. */
  const [pageKeys, setPageKeys] = useState<Record<string, number>>({})
  const [fullscreenId, setFullscreenId] = useState<string | null>(null)
  /* Windows that are playing their close animation before they really close. */
  const [closingIds, setClosingIds] = useState<string[]>([])
  const closeTimers = useRef<Map<string, number>>(new Map())
  /* The desktop starts locked on every fresh load. */
  const [locked, setLocked] = useState(true)
  /* Set while the desktop plays its zoom-in as the lock screen leaves. */
  const [entering, setEntering] = useState(false)
  const enterTimer = useRef(0)

  const startEnter = useCallback(() => {
    setEntering(true)
    window.clearTimeout(enterTimer.current)
    enterTimer.current = window.setTimeout(() => setEntering(false), 620)
  }, [])
  useEffect(() => () => window.clearTimeout(enterTimer.current), [])

  const dashboard = usePresence(dashboardTab, 480)
  const accountMenu = usePresence(accountMenuTop, 480)
  const launcher = usePresence(launcherOpen ? true : null, 480)
  const sliders = usePresence(slidersOpen ? true : null, 480)

  const activeTab = tabs.find((tab) => tab.id === activeId)
  const page = activeTab ? resolveUrl(activeTab.url) : null
  const isHomeTab = !!activeTab && !isWebUrl(activeTab.url) && !page
  const home = isHomeTab
  /* Each open tab is a window. A home tab shows the bare desktop, and the
     desktop shows only the active window. */
  const windows = tabs.filter((tab) => !(tab.id === activeId && isHomeTab))

  const stageRef = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState<Slot>({ x: 0, y: 0, w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = () => {
      const rect = el.getBoundingClientRect()
      setArea(
        rect.width > 0 && rect.height > 0
          ? { x: WIN_PAD, y: WIN_PAD, w: rect.width - WIN_PAD * 2, h: rect.height - WIN_PAD * 2 }
          : area,
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
    // `area` is only read when the stage has no size yet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const rects = windowRects(windows, area, threeLayout)
  const windowKey = windows.map((tab) => tab.id).join(',')
  /* Rects waiting to be applied by a cloud restore; they survive the reset. */
  const pendingRects = useRef<Record<string, Slot> | null>(null)
  /* A new window set or a different 3-window side returns to the layout slots. */
  useEffect(() => {
    if (pendingRects.current) {
      const next = pendingRects.current
      pendingRects.current = null
      setCustomRects(next)
      return
    }
    setCustomRects({})
  }, [windowKey, threeLayout])

  /* Restore the cloud copy of open windows and their positions once, each time
     the saved desktop arrives (on load and on sign in). */
  const appliedDeskVersion = useRef(0)
  const skipDeskSave = useRef(false)
  useEffect(() => {
    if (deskSync.version === appliedDeskVersion.current) return
    appliedDeskVersion.current = deskSync.version
    /* A shared paste link owns the first window; do not replace it. */
    if (pasteIdFromPath()) return
    const saved = deskSync.cloud
    if (!saved) return
    skipDeskSave.current = true
    const restored = restoreTabs(saved.tabs, saved.activeIndex)
    setThreeLayout(saved.threeLayout)
    const rects: Record<string, Slot> = {}
    restored.forEach((tab, index) => {
      const slot = saved.rects[index]
      if (slot) rects[tab.id] = slot
    })
    pendingRects.current = rects
    setCustomRects(rects)
  }, [deskSync, restoreTabs])

  /* Keep the cloud copy in step with the open windows and their positions. */
  useEffect(() => {
    if (!deskSync.ready) return
    if (skipDeskSave.current) {
      skipDeskSave.current = false
      return
    }
    const activeIndex = Math.max(
      0,
      windows.findIndex((tab) => tab.id === activeId),
    )
    saveDesk({
      tabs: windows.map((tab) => ({ url: tab.url, title: tab.title })),
      activeIndex,
      threeLayout,
      rects: windows.map((tab) => customRects[tab.id] ?? null),
    })
  }, [deskSync.ready, windows, activeId, threeLayout, customRects])

  const closePopups = useCallback(() => {
    setDashboardTab(null)
    setSlidersOpen(false)
    setAccountMenuTop(null)
  }, [])

  /* Open the menu or panel that the current tour step talks about. */
  const expandTutorial = useCallback(
    (target: TutorialExpand) => {
      closePopups()
      setSlidersOpen(false)
      setLauncherOpen(target === 'launcher')
      if (target === 'dashboard') setDashboardTab('dashboard')
      if (target === 'account') {
        const anchor = document.querySelector<HTMLElement>('.side-account')
        setAccountMenuTop(anchor ? anchor.getBoundingClientRect().top : 64)
      }
      window.dispatchEvent(new CustomEvent<TutorialExpand>(TUTORIAL_SIDEBAR_EVENT, { detail: target }))
    },
    [closePopups],
  )

  const closeTutorial = useCallback(() => {
    setTutorialOpen(false)
    markTutorialSeen()
    restoreHiddenTabs()
  }, [restoreHiddenTabs])

  /* The tour starts for guests and new accounts after the lock screen leaves. */
  useEffect(() => {
    function onTutorialRequest(event: Event) {
      const detail = (event as CustomEvent<TutorialRequest>).detail
      if (detail) setTutorialRequest(detail)
    }
    window.addEventListener(TUTORIAL_REQUEST_EVENT, onTutorialRequest)
    return () => window.removeEventListener(TUTORIAL_REQUEST_EVENT, onTutorialRequest)
  }, [])

  useEffect(() => {
    if (!tutorialRequest || locked) return
    const kind = tutorialRequest
    closePopups()
    setSlidersOpen(false)
    setLauncherOpen(false)
    setAccountOpen(false)
    if (kind === 'restart') {
      if (!tutorialOpenRef.current) hideTabs()
      setTutorialOpen(false)
    }
    const timer = window.setTimeout(
      () => {
        setTutorialOpen(true)
        setTutorialRequest(null)
      },
      kind === 'restart' ? 40 : 480,
    )
    return () => window.clearTimeout(timer)
  }, [tutorialRequest, locked, closePopups, hideTabs])

  const go = useCallback(
    (input: string) => {
      closePopups()
      setLauncherOpen(false)
      /* With no open tab there is nothing to navigate. Ask for a new tab to
         open first; it then navigates to this input. */
      if (!activeId) {
        window.dispatchEvent(new CustomEvent('plu:navigate', { detail: input }))
        return
      }
      void navigate(input)
    },
    [activeId, closePopups, navigate],
  )

  const openFromLauncher = useCallback(
    (input: string) => {
      closePopups()
      setLauncherOpen(false)
      void openWindow(input)
    },
    [closePopups, openWindow],
  )

  const openLauncher = useCallback(() => {
    closePopups()
    setLauncherOpen(true)
  }, [closePopups])

  const toggleLauncher = useCallback(() => {
    setDashboardTab(null)
    setSlidersOpen(false)
    setAccountMenuTop(null)
    setLauncherOpen((open) => !open)
  }, [])

  const toggleDashboard = useCallback((next: DashTab = 'dashboard') => {
    setSlidersOpen(false)
    setAccountMenuTop(null)
    setLauncherOpen(false)
    setDashboardTab((current) => (current === next ? null : next))
  }, [])

  const toggleSliders = useCallback(() => {
    setDashboardTab(null)
    setAccountMenuTop(null)
    setLauncherOpen(false)
    setSlidersOpen((open) => !open)
  }, [])

  const toggleAccountMenu = useCallback((anchorTop: number) => {
    setDashboardTab(null)
    setSlidersOpen(false)
    setLauncherOpen(false)
    setAccountMenuTop((current) => (current === null ? anchorTop : null))
  }, [])

  const goHome = useCallback(() => {
    closePopups()
    setLauncherOpen(false)
    newTabPage()
  }, [closePopups, newTabPage])

  /* The close button on each window. It closes that tab: its window goes
     away, its neighbours take the space, and the last one leaves the desktop.
     The window shrinks and fades first, then the tab really closes. */
  const closeWindow = useCallback(
    (id: string) => {
      closePopups()
      setLauncherOpen(false)
      setFullscreenId((current) => (current === id ? null : current))
      const noMotion =
        document.documentElement.dataset.motion === 'off' ||
        document.documentElement.dataset.eco === 'on' ||
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      if (noMotion || closeTimers.current.has(id)) {
        if (noMotion) closeTab(id)
        return
      }
      setClosingIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
      const timer = window.setTimeout(() => {
        closeTimers.current.delete(id)
        setClosingIds((prev) => prev.filter((item) => item !== id))
        closeTab(id)
      }, 340)
      closeTimers.current.set(id, timer)
    },
    [closePopups, closeTab],
  )

  useEffect(() => {
    const timers = closeTimers.current
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer))
      timers.clear()
    }
  }, [])

  /* Fullscreen: the window fills the whole screen and the browser itself also
     goes fullscreen. Exit with the button, Escape, or by leaving fullscreen. */
  const toggleFullscreen = useCallback(
    (id: string) => {
      if (fullscreenId === id) {
        setFullscreenId(null)
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
        return
      }
      setFullscreenId(id)
      /* Call the browser API here, inside the click, so it counts as a user
         gesture. If the browser refuses, the window still fills the page. */
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.().catch(() => {})
      }
    },
    [fullscreenId],
  )

  useEffect(() => {
    function onFullscreenChange() {
      if (!document.fullscreenElement) setFullscreenId(null)
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [])

  useEffect(() => {
    if (fullscreenId && !windows.some((tab) => tab.id === fullscreenId)) {
      setFullscreenId(null)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    }
  }, [fullscreenId, windows])

  const focusWindow = useCallback((id: string) => {
    if (id !== activeId) selectTab(id)
  }, [activeId, selectTab])

  /* Move or resize a window from a pointer drag. The window stays inside the
     desktop area, and it keeps a minimum size. */
  const startGesture = useCallback(
    (id: string, start: Slot, event: ReactPointerEvent<HTMLElement>, mode: 'move' | 'resize') => {
      if (event.button !== 0) return
      event.preventDefault()
      const target = event.currentTarget
      const pointerId = event.pointerId
      const originX = event.clientX
      const originY = event.clientY
      const bounds = area
      const minW = Math.min(WIN_MIN_W, bounds.w)
      const minH = Math.min(WIN_MIN_H, bounds.h)
      try {
        target.setPointerCapture(pointerId)
      } catch {
      }
      document.body.style.userSelect = 'none'
      setGesture({ id, mode })

      function onMove(moveEvent: PointerEvent) {
        const dx = moveEvent.clientX - originX
        const dy = moveEvent.clientY - originY
        let next: Slot
        if (mode === 'move') {
          next = {
            ...start,
            x: Math.max(bounds.x, Math.min(start.x + dx, bounds.x + bounds.w - start.w)),
            y: Math.max(bounds.y, Math.min(start.y + dy, bounds.y + bounds.h - start.h)),
          }
        } else {
          next = {
            ...start,
            w: Math.max(minW, Math.min(start.w + dx, bounds.x + bounds.w - start.x)),
            h: Math.max(minH, Math.min(start.h + dy, bounds.y + bounds.h - start.y)),
          }
        }
        setCustomRects((prev) => ({ ...prev, [id]: next }))
      }

      function onUp() {
        document.body.style.userSelect = ''
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        try {
          target.releasePointerCapture(pointerId)
        } catch {
        }
        setGesture(null)
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    },
    [area],
  )

  const snapWindow = useCallback(
    (id: string, position: SnapPosition) => {
      if (area.w <= 0 || area.h <= 0) return
      setCustomRects((prev) => ({ ...prev, [id]: snapRect(area, position) }))
    },
    [area],
  )

  const pickTab = useCallback(
    (id: string) => {
      closePopups()
      setLauncherOpen(false)
      selectTab(id)
    },
    [closePopups, selectTab],
  )

  const addNewTab = useCallback(() => {
    /* The plus button asks for an app from the launcher. */
    openLauncher()
  }, [openLauncher])

  useEffect(() => {
    function onOpenAccount() {
      closePopups()
      setLauncherOpen(false)
      setAccountOpen(true)
    }
    function onNavigate(event: Event) {
      const detail = (event as CustomEvent<string>).detail
      if (typeof detail === 'string' && detail) {
        closePopups()
        setLauncherOpen(false)
        void navigate(detail)
      }
    }
    function onCloseTab() {
      if (activeId) closeTab(activeId)
    }
    window.addEventListener('plu:open-account', onOpenAccount)
    window.addEventListener('plu:navigate', onNavigate)
    window.addEventListener('plu:close-tab', onCloseTab)
    return () => {
      window.removeEventListener('plu:open-account', onOpenAccount)
      window.removeEventListener('plu:navigate', onNavigate)
      window.removeEventListener('plu:close-tab', onCloseTab)
    }
  }, [activeId, closePopups, closeTab, navigate])

  useEffect(() => startPresenceTracker(), [])

  useEffect(() => startSoundboardListener(), [])

  useEffect(() => startScreenListener(), [])

  useEffect(() => startReloadListener(), [])

  useEffect(() => {
    applyCloak(cloak)
  }, [cloak.tab, cloak.global, cloak.target])

  useEffect(() => {
    setExtensionHost(
      { tabs: tabs.map((tab) => ({ id: tab.id, title: tab.title, url: tab.url })), activeId },
      { navigate: (input) => void navigate(input), addTab, closeTab, selectTab },
    )
  }, [tabs, activeId, navigate, addTab, closeTab, selectTab])

  useEffect(() => {
    initExtensions()
  }, [])

  /* Shared paste links use /paste/<id> on the site. Open them in a tab. */
  useEffect(() => {
    const id = pasteIdFromPath()
    if (id) void openWindow(`pluto://paste?id=${id}`)
    if (partyGamesPath()) void openWindow('pluto://games?section=multiplayer')
  }, [openWindow])

  const altCombo = useRef(false)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (locked || tutorialOpen) return
      /* Alt opens the bottom launcher on a tap, not on a hold or in a combo.
         Track if another key was pressed while Alt is down. */
      if (event.key === 'Alt' && event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey) {
        if (!event.repeat) {
          altCombo.current = false
          /* Keep the Alt tap from focusing the browser menu bar. */
          event.preventDefault()
        }
        return
      }
      if (event.altKey) altCombo.current = true
      if (event.key === 'Escape') {
        if (fullscreenId) {
          toggleFullscreen(fullscreenId)
          return
        }
        closePopups()
        return
      }
      const key = event.key.toLowerCase()
      /* Alt shortcuts, like Hyprland but with Alt because the OS uses Super:
         E opens Drive, R toggles the bottom menu, C closes the active window. */
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        if (key === 'e') {
          event.preventDefault()
          openFromLauncher('pluto://drive')
          return
        }
        if (key === 'r') {
          event.preventDefault()
          toggleLauncher()
          return
        }
        if (key === 'c') {
          if (!activeId) return
          event.preventDefault()
          closeWindow(activeId)
          return
        }
      }
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      if (key === 'k' || key === 'l') {
        event.preventDefault()
        closePopups()
        setLauncherOpen((open) => (key === 'l' ? true : !open))
      } else if (key === 't') {
        event.preventDefault()
        addNewTab()
      }
    }
    function onKeyUp(event: KeyboardEvent) {
      if (locked || tutorialOpen || event.key !== 'Alt') return
      if (event.ctrlKey || event.shiftKey || event.metaKey) return
      const used = altCombo.current
      altCombo.current = false
      if (!used) toggleLauncher()
    }
    function onBlur() {
      altCombo.current = false
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [activeId, addNewTab, closePopups, closeWindow, fullscreenId, locked, openFromLauncher, toggleFullscreen, toggleLauncher, tutorialOpen])

  const activeIsWeb = !!activeTab && isWebUrl(activeTab.url)

  const reloadActivePage = useCallback(() => {
    if (!activeId) return
    if (activeIsWeb) {
      setReloadToken((token) => token + 1)
      return
    }
    setPageKeys((prev) => ({ ...prev, [activeId]: (prev[activeId] ?? 0) + 1 }))
  }, [activeId, activeIsWeb])

  /* Opening a page, a search or New Tab from the desktop (no active tab)
     opens the first window. */
  useEffect(() => {
    if (activeId || tabs.length > 0) return
    function onOpen(event: Event) {
      const detail = (event as CustomEvent<string | undefined>).detail
      addTab()
      if (typeof detail === 'string' && detail) {
        window.setTimeout(() => window.dispatchEvent(new CustomEvent('plu:navigate', { detail })), 0)
      }
    }
    window.addEventListener('plu:navigate', onOpen)
    window.addEventListener('plu:new-tab', onOpen)
    return () => {
      window.removeEventListener('plu:navigate', onOpen)
      window.removeEventListener('plu:new-tab', onOpen)
    }
  }, [activeId, tabs.length, addTab])

  useEffect(() => {
    if (!activeIsWeb) return
    void net.ensureConnected()
  }, [activeIsWeb, activeTab?.url, net.engine])

  useEffect(() => {
    closePopups()
    setLauncherOpen(false)
  }, [activeId, activeTab?.url, closePopups])

  const dim = prefs.brightness < 100 ? ((100 - prefs.brightness) / 100) * 0.58 : 0

  return (
    <>
      <Wallpaper />
      <Visualizer />
      <BackgroundLyrics />

      <DeskFrame
        dashboardOpen={dashboardTab !== null}
        slidersOpen={slidersOpen}
        launcherOpen={launcherOpen}
        onToggleDashboard={() => toggleDashboard('dashboard')}
        onToggleSliders={toggleSliders}
        onToggleLauncher={toggleLauncher}
      />

      <Sidebar
        tabs={windows}
        activeId={activeId}
        accountMenuOpen={accountMenuTop !== null}
        onSelectTab={pickTab}
        onAddTab={addNewTab}
        onCloseTab={closeWindow}
        onAccountMenu={toggleAccountMenu}
        onSettings={() => {
          closePopups()
          setLauncherOpen(false)
          void openWindow('pluto://settings')
        }}
        onNavigate={openFromLauncher}
      />

      {(dashboard.shown !== null || slidersOpen || launcher.shown !== null) && (
        <button
          type="button"
          className="popup-scrim"
          aria-label="Close popup"
          onClick={() => {
            closePopups()
            setLauncherOpen(false)
          }}
        />
      )}

      {dashboard.shown !== null && (
        <Dashboard
          tab={dashboard.shown}
          closing={dashboard.closing}
          onTab={(next) => setDashboardTab(next)}
          onClose={closePopups}
          onOpenSettings={(section) => go(section ? `pluto://settings?section=${section}` : 'pluto://settings')}
          onNavigate={go}
        />
      )}

      {sliders.shown !== null && <Sliders closing={sliders.closing} />}

      <ContextMenu
        disabled={locked}
        page={page}
        tabUrl={activeTab?.url ?? ''}
        isWeb={activeIsWeb}
        canBack={!!activeTab && activeTab.index > 0}
        canForward={!!activeTab && activeTab.index < activeTab.entries.length - 1}
        onDashboard={() => toggleDashboard('dashboard')}
        onLauncher={openLauncher}
        onNewTab={() => {
          if (activeIsWeb && activeId) addWebTab(activeId)
          else addNewTab()
        }}
        onBack={() => {
          if (activeId) back(activeId)
        }}
        onForward={() => {
          if (activeId) forward(activeId)
        }}
        onReload={reloadActivePage}
        onClose={() => {
          if (activeId) closeWindow(activeId)
        }}
        onNavigate={go}
      />

      {accountMenu.shown !== null && (
        <SideMenu
          anchorTop={accountMenu.shown}
          closing={accountMenu.closing}
          onClose={closePopups}
          onOpenSettings={(section) => go(`pluto://settings?section=${section}`)}
          onSignIn={() => setAccountOpen(true)}
        />
      )}

      <main className={`stage${fullscreenId ? ' is-fullscreen-stage' : ''}${entering ? ' is-entering' : ''}`} ref={stageRef}>
        {windows.length === 3 && (
          <div className="layout-switch" role="group" aria-label="Three window layout">
            <button
              type="button"
              className={threeLayout === 'left' ? 'is-active' : ''}
              aria-pressed={threeLayout === 'left'}
              onClick={() => setThreeLayout('left')}
              title="One tall window on the left"
            >
              <span className="layout-switch__glyph is-left" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              Tall left
            </button>
            <button
              type="button"
              className={threeLayout === 'right' ? 'is-active' : ''}
              aria-pressed={threeLayout === 'right'}
              onClick={() => setThreeLayout('right')}
              title="One tall window on the right"
            >
              <span className="layout-switch__glyph is-right" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              Tall right
            </button>
          </div>
        )}

        {windows.length === 0 && <HomePage onNavigate={go} onOpenLauncher={openLauncher} />}

        {windows.map((tab) => {
          const slot = customRects[tab.id] ?? rects.get(tab.id)
          if (!slot) return null
          const tabPage = resolveUrl(tab.url)
          const tabWebHome = tab.url === 'pluto://web'
          const tabApp = tabPage && hasAppPage(tabPage.id) ? tabPage : null
          const tabSearch = tabPage && tabPage.id === 'search' ? tabPage : null
          const tabOwn = tabPage && !tabApp && !tabWebHome && !tabSearch ? tabPage : null
          const focused = tab.id === activeId
          const moving = gesture?.id === tab.id
          const isFull = fullscreenId === tab.id
          const closing = closingIds.includes(tab.id)
          return (
            <motion.div
              key={tab.id}
              className={`win-slot${focused ? ' is-focused' : ''}${moving ? ' is-gesture' : ''}${isFull ? ' is-fullscreen' : ''}${closing ? ' is-closing' : ''}`}
              style={{ left: slot.x, top: slot.y, width: slot.w, height: slot.h }}
              {...windowMotion(closing)}
              onPointerDownCapture={(event) => {
                if (event.target instanceof Element && event.target.closest('.win__close')) return
                focusWindow(tab.id)
              }}
            >
              <WindowFrame
                title={tab.title}
                fullscreen={isFull}
                focused={focused}
                onClose={() => closeWindow(tab.id)}
                onSnap={(position) => snapWindow(tab.id, position)}
                onFullscreen={() => toggleFullscreen(tab.id)}
                onDragStart={(event) => startGesture(tab.id, slot, event, 'move')}
                onResizeStart={(event) => startGesture(tab.id, slot, event, 'resize')}
              >
                {(isWebUrl(tab.url) || tabWebHome || tabSearch) && (
                  <>
                    {tab.webTabs && tab.webTabs.length > 0 && (
                      <WebTabBar
                        tabs={tab.webTabs}
                        activeId={tab.webActiveId}
                        onSelect={(webId) => selectWebTab(tab.id, webId)}
                        onClose={(webId) => closeWebTab(tab.id, webId)}
                        onNew={() => addWebTab(tab.id)}
                        onReorder={(from, to) => moveWebTab(tab.id, from, to)}
                      />
                    )}
                    {!tabWebHome && !tabSearch && (
                      <AddressBar
                        url={tab.url}
                        canBack={tab.index > 0}
                        canForward={tab.index < tab.entries.length - 1}
                        onBack={() => back(tab.id)}
                        onForward={() => forward(tab.id)}
                        onReload={() => setReloadToken((token) => token + 1)}
                        onNavigate={go}
                      />
                    )}
                    {tabWebHome ? (
                      <div className="page page--webhome" key={`web-${pageKeys[tab.id] ?? 0}`}>
                        <WebPage onNavigate={go} />
                      </div>
                    ) : tabSearch ? (
                      <div className="page page--search" key={`search-${tab.url}`}>
                        <SearchPage query={tabSearch.params.get('q') ?? ''} onNavigate={go} />
                      </div>
                    ) : (
                      <PageFrame key={tab.url} url={tab.url} title={tab.title} reloadToken={reloadToken} />
                    )}
                  </>
                )}

                {tabApp && (
                  <div className="page page--app" key={`app-${pageKeys[tab.id] ?? 0}`}>
                    <div className="legacy-app">
                      <AppView page={tabApp} />
                    </div>
                  </div>
                )}

                {tabOwn && (
                  <div
                    className={`page${tabOwn.id === 'settings' ? ' page--settings' : ''}`}
                    key={`own-${pageKeys[tab.id] ?? 0}`}
                  >
                    <div className="page__inner">
                      {tabOwn.id === 'settings' ? (
                        <SettingsPage initialSection={tabOwn.params.get('section') ?? tabOwn.params.get('q') ?? ''} />
                      ) : tabOwn.id === 'check-url' ? (
                        <CheckUrlPage />
                      ) : tabOwn.id === 'links' ? (
                        <LinksPage />
                      ) : tabOwn.id === 'updates' ? (
                        <UpdatesPage />
                      ) : tabOwn.id === 'status' ? (
                        <StatusPage />
                      ) : tabOwn.id === 'paste' ? (
                        <Suspense
                          fallback={
                            <div className="app-loading">
                              <span className="spinner" />
                            </div>
                          }
                        >
                          <PastePage pasteId={tabOwn.params.get('id') ?? ''} />
                        </Suspense>
                      ) : (
                        <FeaturePage page={tabOwn} onHome={goHome} onOpenSettings={() => go('pluto://settings')} />
                      )}
                    </div>
                  </div>
                )}
              </WindowFrame>
            </motion.div>
          )
        })}
      </main>

      {launcher.shown !== null && (
        <Launcher
          closing={launcher.closing}
          onClose={() => setLauncherOpen(false)}
          onNavigate={openFromLauncher}
          onNewTab={addTab}
          onReload={() => setReloadToken((token) => token + 1)}
        />
      )}

      <AccountDialog open={accountOpen} onClose={() => setAccountOpen(false)} />
      {tutorialOpen && <Tutorial onClose={closeTutorial} onExpand={expandTutorial} />}
      <ToastHost />
      <TransferOverlay />
      <ClipToaster />
      <PchatToast hidden={page?.id === 'chat'} />
      <VoiceCall />
      <ScreenOverlay />

      {dim > 0 && <div className="brightness-dim" style={{ opacity: dim }} aria-hidden="true" />}
      {prefs.nightLight && <div className="night-light" aria-hidden="true" />}

      {locked && <LockScreen onUnlock={() => setLocked(false)} onLeaving={startEnter} />}
    </>
  )
}
