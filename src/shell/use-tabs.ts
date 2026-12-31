import { useCallback, useEffect, useRef, useState } from 'react'
import { isSignedIn } from '@/lib/cloud-store'
import { recordVisit } from '@/lib/history'
import { engineLabel } from '@/lib/net/engines'
import { getNet } from '@/lib/net/net-store'
import { isWebUrl, normalizeInput, titleFor } from '@/lib/net/url'
import { resolveUrl } from '@/lib/pluto-routes'
import { fetchPageTitle } from '@/lib/title'
import { getUiPrefs } from '@/lib/ui-prefs'
import { WIN_MAX } from '@/app/win-geom'

/* One browser tab inside a web window. Each tab has its own history. */
export type WebTab = {
  id: string
  title: string
  url: string
  entries: string[]
  index: number
}

export type Tab = {
  id: string
  title: string
  url: string
  entries: string[]
  index: number
  /* Browser tabs, only on web windows. The window mirrors the active one. */
  webTabs?: WebTab[]
  webActiveId?: string
}

/* A home tab is not a window: it is the bare desktop. Other tabs are open
   windows. The list can be empty (no windows) or hold only home tabs. */
export type TabsState = { tabs: Tab[]; activeId: string | null }

const STORAGE_KEY = 'plu_v4_tabs'
const ACCOUNT_PAGES = new Set(['friends', 'members', 'phone'])
const WEB_START = 'pluto://web'

let nextTabId = 1
/* Pages whose real title has been asked for this session. */
const titleAsked = new Set<string>()

function isSearchUrl(url: string) {
  return /^pluto:\/\/search(\?|$)/i.test(url)
}

function searchQueryOf(url: string) {
  try {
    return new URL(url).searchParams.get('q')?.trim() ?? ''
  } catch {
    return ''
  }
}

function titleForTab(url: string, fallback?: string) {
  if (url === 'newtab' || url === WEB_START) return 'New Tab'
  if (isSearchUrl(url)) {
    const query = searchQueryOf(url)
    if (query) return query
    return fallback && fallback !== 'Search' ? fallback : 'Search'
  }
  return resolveUrl(url)?.title ?? fallback ?? titleFor(url)
}

function isHomeUrl(url: string) {
  return url === 'newtab' || url.trim() === ''
}

function isBrowserUrl(url: string) {
  return isWebUrl(url) || url === WEB_START || isSearchUrl(url)
}

function createWebTab(url = WEB_START, fallbackTitle?: string): WebTab {
  return {
    id: `v4-web-${nextTabId++}`,
    title: titleForTab(url, fallbackTitle),
    url,
    entries: [url],
    index: 0,
  }
}

function createTab(url = 'newtab', fallbackTitle?: string): Tab {
  return {
    id: `v4-tab-${nextTabId++}`,
    title: titleForTab(url, fallbackTitle),
    url,
    entries: [url],
    index: 0,
  }
}

/* Copies a browser tab onto its window, so the address bar, history and
   sidebar title follow the active browser tab. */
function syncActive(tab: Tab, webTabs: WebTab[], active: WebTab): Tab {
  return {
    ...tab,
    webTabs,
    webActiveId: active.id,
    url: active.url,
    title: active.title,
    entries: active.entries,
    index: active.index,
  }
}

function attachWebTabs(tab: Tab, webTabs: WebTab[], activeIndex = 0): Tab {
  const active = webTabs[Math.min(Math.max(0, Math.floor(activeIndex) || 0), webTabs.length - 1)]
  return syncActive(tab, webTabs, active)
}

function windowTabFor(url: string, fallbackTitle?: string): Tab {
  const base = createTab(url, fallbackTitle)
  if (!isBrowserUrl(url)) return base
  return attachWebTabs(base, [createWebTab(url, fallbackTitle)], 0)
}

function parseWebTabs(raw: unknown): WebTab[] | null {
  if (!Array.isArray(raw)) return null
  const list = raw
    .filter((item): item is { url?: unknown; title?: unknown } => !!item && typeof item === 'object')
    .slice(0, 20)
    .map((item) =>
      createWebTab(
        typeof item.url === 'string' && item.url ? item.url : WEB_START,
        typeof item.title === 'string' && item.title ? item.title : undefined,
      ),
    )
  return list.length ? list : null
}

function loadState(): TabsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as {
        tabs?: { url?: unknown; title?: unknown; webTabs?: unknown; webActiveIndex?: unknown }[]
        activeIndex?: unknown
      }
      const records = Array.isArray(parsed.tabs)
        ? parsed.tabs.filter((tab) => tab && typeof tab.url === 'string').slice(0, WIN_MAX)
        : []
      const tabs = records.map((tab) => {
        const url = tab.url as string
        const base = createTab(url, typeof tab.title === 'string' ? tab.title : undefined)
        const webTabs = parseWebTabs(tab.webTabs)
        if (webTabs) return attachWebTabs(base, webTabs, typeof tab.webActiveIndex === 'number' ? tab.webActiveIndex : 0)
        /* Old saves have no browser tabs. Give a web window one. */
        if (isBrowserUrl(url)) return attachWebTabs(base, [createWebTab(url, base.title)], 0)
        return base
      })
      if (tabs.length) {
        const index = typeof parsed.activeIndex === 'number' ? parsed.activeIndex : 0
        const active = tabs[Math.min(Math.max(0, index), tabs.length - 1)]
        return { tabs, activeId: active ? active.id : null }
      }
    }
  } catch {
  }
  return { tabs: [], activeId: null }
}

/* Closing the last window shows the bare desktop. A home tab left behind is
   not a window, so it does not count. */
function removeWindow(prev: TabsState, id: string): TabsState {
  const index = prev.tabs.findIndex((tab) => tab.id === id)
  if (index === -1) return prev
  const remaining = prev.tabs.filter((tab) => tab.id !== id)
  if (!remaining.some((tab) => !isHomeUrl(tab.url))) return { tabs: [], activeId: null }
  if (prev.activeId !== id) return { ...prev, tabs: remaining }
  const neighbour = remaining[Math.min(index, remaining.length - 1)]
  return { tabs: remaining, activeId: neighbour ? neighbour.id : null }
}

export function useTabs() {
  const [state, setState] = useState<TabsState>(loadState)
  const stateRef = useRef(state)
  stateRef.current = state
  const { tabs, activeId } = state

  useEffect(() => {
    try {
      const activeIndex = Math.max(
        0,
        state.tabs.findIndex((tab) => tab.id === state.activeId),
      )
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          tabs: state.tabs.map((tab) => ({
            url: tab.url,
            title: tab.title,
            webTabs: tab.webTabs?.map((web) => ({ url: web.url, title: web.title })),
            webActiveIndex:
              tab.webTabs && tab.webActiveId
                ? Math.max(
                    0,
                    tab.webTabs.findIndex((web) => web.id === tab.webActiveId),
                  )
                : 0,
          })),
          activeIndex,
        }),
      )
    } catch {
    }
  }, [state])

  const addTab = useCallback(() => {
    const tab = createTab()
    setState((prev) => {
      const active = prev.tabs.find((item) => item.id === prev.activeId)
      /* Already on the bare desktop: it is the blank new tab. */
      if (active && isHomeUrl(active.url)) return prev
      const open = prev.tabs.filter((item) => !isHomeUrl(item.url)).length
      if (open >= WIN_MAX) return prev
      /* Drop any stale home tabs, then add the new one. */
      const kept = prev.tabs.filter((item) => item.id === prev.activeId || !isHomeUrl(item.url))
      return { tabs: [...kept, tab], activeId: tab.id }
    })
  }, [])

  const selectTab = useCallback((id: string) => {
    setState((prev) => (prev.activeId === id ? prev : { ...prev, activeId: id }))
  }, [])

  const newTabPage = useCallback(() => {
    const id = stateRef.current.activeId
    if (!id) return
    setState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) =>
        tab.id === id
          ? { ...tab, url: 'newtab', title: 'New Tab', entries: ['newtab'], index: 0, webTabs: undefined, webActiveId: undefined }
          : tab,
      ),
    }))
  }, [])

  const closeTab = useCallback((id: string) => {
    setState((prev) => removeWindow(prev, id))
  }, [])

  /* Browser tabs inside one web window. */
  const addWebTab = useCallback((tabId: string) => {
    setState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) => {
        if (tab.id !== tabId) return tab
        const current = tab.webTabs ?? []
        const next = createWebTab()
        return syncActive(tab, [...current, next], next)
      }),
    }))
  }, [])

  const selectWebTab = useCallback((tabId: string, webId: string) => {
    setState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) => {
        if (tab.id !== tabId || !tab.webTabs || tab.webActiveId === webId) return tab
        const active = tab.webTabs.find((web) => web.id === webId)
        return active ? syncActive(tab, tab.webTabs, active) : tab
      }),
    }))
  }, [])

  const moveWebTab = useCallback((tabId: string, from: number, to: number) => {
    setState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) => {
        if (tab.id !== tabId || !tab.webTabs) return tab
        if (from === to || from < 0 || from >= tab.webTabs.length || to < 0) return tab
        const next = [...tab.webTabs]
        const [moved] = next.splice(from, 1)
        next.splice(Math.max(0, Math.min(next.length, to)), 0, moved)
        return { ...tab, webTabs: next }
      }),
    }))
  }, [])

  const closeWebTab = useCallback((tabId: string, webId: string) => {
    setState((prev) => {
      const tab = prev.tabs.find((item) => item.id === tabId)
      if (!tab || !tab.webTabs?.length) return prev
      /* Closing the last browser tab closes the window. */
      if (tab.webTabs.length <= 1) return removeWindow(prev, tabId)
      const index = tab.webTabs.findIndex((web) => web.id === webId)
      if (index === -1) return prev
      const remaining = tab.webTabs.filter((web) => web.id !== webId)
      if (tab.webActiveId !== webId) {
        return {
          ...prev,
          tabs: prev.tabs.map((item) => (item.id === tabId ? { ...item, webTabs: remaining } : item)),
        }
      }
      const next = remaining[Math.min(index, remaining.length - 1)]
      return {
        ...prev,
        tabs: prev.tabs.map((item) => (item.id === tabId ? syncActive(item, remaining, next) : item)),
      }
    })
  }, [])

  const applyUrl = useCallback((tabId: string, url: string, title: string) => {
    setState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) => {
        if (tab.id !== tabId) return tab
        if (tab.webTabs?.length && tab.webActiveId) {
          const activeIdNow = tab.webActiveId
          const webTabs = tab.webTabs.map((web) => {
            if (web.id !== activeIdNow) return web
            const entries = [...web.entries.slice(0, web.index + 1), url]
            return { ...web, url, title, entries, index: entries.length - 1 }
          })
          const active = webTabs.find((web) => web.id === activeIdNow)
          return active ? syncActive(tab, webTabs, active) : tab
        }
        /* A search page opened from a non-browser window becomes a browser
           tab, so the web window chrome stays around it. */
        if (isSearchUrl(url)) return attachWebTabs(tab, [createWebTab(url, title)], 0)
        const entries = [...tab.entries.slice(0, tab.index + 1), url]
        return { ...tab, url, title, entries, index: entries.length - 1 }
      }),
    }))
  }, [])

  /* Ask the title service for the page title and put it on every browser
     tab that shows that address. */
  const refineTitle = useCallback((url: string) => {
    if (!/^https?:\/\//i.test(url) || titleAsked.has(url)) return
    titleAsked.add(url)
    void fetchPageTitle(url).then((title) => {
      if (!title) return
      const next = title.slice(0, 300)
      setState((prev) => ({
        ...prev,
        tabs: prev.tabs.map((tab) => {
          if (!tab.webTabs?.length) return tab
          let changed = false
          const webTabs = tab.webTabs.map((web) => {
            if (web.url === url && web.title !== next) {
              changed = true
              return { ...web, title: next }
            }
            return web
          })
          if (!changed) return tab
          const active = webTabs.find((web) => web.id === tab.webActiveId)
          return active ? syncActive(tab, webTabs, active) : { ...tab, webTabs }
        }),
      }))
    })
  }, [])

  const navigate = useCallback(
    async (input: string) => {
      const current = stateRef.current
      const tab = current.tabs.find((item) => item.id === current.activeId)
      if (!tab) return false

      if (input.trim() === 'newtab') {
        applyUrl(tab.id, 'newtab', 'New Tab')
        return true
      }

      const page = resolveUrl(input)
      if (page) {
        if (ACCOUNT_PAGES.has(page.id) && !isSignedIn()) {
          window.dispatchEvent(new Event('plu:open-account'))
          return false
        }
        const pageTitle = page.id === 'search' ? page.params.get('q')?.trim() || 'Search' : page.title
        applyUrl(tab.id, page.url, pageTitle)
        return true
      }

      const normalized = normalizeInput(input)
      if (!normalized) return false

      const engine = getNet().engine
      /* With the Plutonium search page picked, searches open there. */
      if (normalized.type === 'search' && getUiPrefs().searchEngine === 'plutonium') {
        const query = input.trim()
        const url = `pluto://search?q=${encodeURIComponent(query)}`
        applyUrl(tab.id, url, query)
        recordVisit({ type: 'search', title: query, sub: '', href: url, engine: engineLabel(engine) })
        return true
      }
      const title = titleFor(normalized.url)
      applyUrl(tab.id, normalized.url, title)
      if (normalized.type === 'web') refineTitle(normalized.url)
      recordVisit({
        type: normalized.type,
        title,
        sub: '',
        href: normalized.url,
        engine: engineLabel(engine),
      })
      return true
    },
    [applyUrl, refineTitle],
  )

  /* Open a launcher item in its own window. A blank desktop tab is used as
     the new window, so the item does not replace an open window. */
  const openWindow = useCallback(async (input: string) => {
    const current = stateRef.current
    const tab = current.tabs.find((item) => item.id === current.activeId)
    const trimmed = input.trim()
    if (!trimmed) return false

    if (trimmed === 'newtab') {
      addTab()
      return true
    }

    const page = resolveUrl(trimmed)
    const normalized = page ? null : normalizeInput(trimmed)
    if (!page && !normalized) return false

    if (page && ACCOUNT_PAGES.has(page.id) && !isSignedIn()) {
      window.dispatchEvent(new Event('plu:open-account'))
      return false
    }

    const customSearch = !!normalized && normalized.type === 'search' && getUiPrefs().searchEngine === 'plutonium'
    const url = page
      ? page.url
      : customSearch
        ? `pluto://search?q=${encodeURIComponent(trimmed)}`
        : normalized!.url
    const title = page ? page.title : customSearch ? trimmed : titleFor(normalized!.url)
    const activeBlank = !!tab && isHomeUrl(tab.url)
    const open = current.tabs.filter((item) => !isHomeUrl(item.url)).length
    if (!activeBlank && open >= WIN_MAX) return false

    setState((prev) => {
      const currentActive = prev.tabs.find((item) => item.id === prev.activeId)
      if (currentActive && isHomeUrl(currentActive.url)) {
        return {
          ...prev,
          tabs: prev.tabs.map((item) =>
            item.id === currentActive.id ? { ...windowTabFor(url, title), id: item.id } : item,
          ),
        }
      }
      const nextTab = windowTabFor(url, title)
      const kept = prev.tabs.filter((item) => item.id === prev.activeId || !isHomeUrl(item.url))
      return { tabs: [...kept, nextTab], activeId: nextTab.id }
    })

    if (normalized) {
      if (normalized.type === 'web') refineTitle(normalized.url)
      const engine = getNet().engine
      recordVisit({
        type: normalized.type,
        title,
        sub: '',
        href: normalized.url,
        engine: engineLabel(engine),
      })
    }
    return true
  }, [addTab, refineTitle])

  const goTo = useCallback(async (tabId: string, index: number) => {
    const tab = stateRef.current.tabs.find((item) => item.id === tabId)
    if (!tab || index < 0 || index >= tab.entries.length) return
    const url = tab.entries[index]
    const pageId = resolveUrl(url)?.id
    if (pageId && ACCOUNT_PAGES.has(pageId) && !isSignedIn()) {
      window.dispatchEvent(new Event('plu:open-account'))
      return
    }
    if (isWebUrl(url)) refineTitle(url)
    setState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((item) => {
        if (item.id !== tabId) return item
        if (item.webTabs?.length && item.webActiveId) {
          const activeIdNow = item.webActiveId
          const webTabs = item.webTabs.map((web) =>
            web.id === activeIdNow ? { ...web, url, title: titleForTab(url, web.title), index } : web,
          )
          const active = webTabs.find((web) => web.id === activeIdNow)
          return active ? syncActive(item, webTabs, active) : item
        }
        return { ...item, url, title: titleForTab(url, item.title), index }
      }),
    }))
  }, [refineTitle])

  const back = useCallback(
    (tabId: string) => {
      const tab = stateRef.current.tabs.find((item) => item.id === tabId)
      if (!tab || tab.index <= 0) return
      void goTo(tabId, tab.index - 1)
    },
    [goTo],
  )

  const forward = useCallback(
    (tabId: string) => {
      const tab = stateRef.current.tabs.find((item) => item.id === tabId)
      if (!tab || tab.index >= tab.entries.length - 1) return
      void goTo(tabId, tab.index + 1)
    },
    [goTo],
  )

  /* Replace the open windows from a saved desktop (cloud sync). Home tabs are
     not windows, so they are skipped. Returns the new tabs in order. */
  const restoreTabs = useCallback((records: { url: string; title?: string }[], activeIndex: number) => {
    const tabs = records
      .filter((rec) => rec && typeof rec.url === 'string' && !isHomeUrl(rec.url))
      .slice(0, WIN_MAX)
      .map((rec) => {
        const url = rec.url
        const title = typeof rec.title === 'string' && rec.title ? rec.title : undefined
        if (isBrowserUrl(url)) {
          const base = createTab(url, title)
          return attachWebTabs(base, [createWebTab(url, base.title)], 0)
        }
        return createTab(url, title)
      })
    const active = tabs[Math.min(Math.max(0, Math.floor(activeIndex) || 0), tabs.length - 1)]
    setState({ tabs, activeId: active ? active.id : null })
    return tabs
  }, [])

  const moveTab = useCallback((from: number, to: number) => {
    setState((prev) => {
      if (from === to || from < 0 || from >= prev.tabs.length) return prev
      const next = [...prev.tabs]
      const [moved] = next.splice(from, 1)
      next.splice(Math.max(0, Math.min(next.length, to)), 0, moved)
      return { ...prev, tabs: next }
    })
  }, [])

  /* Hide every open window while the guided tour runs, then put the exact
     windows back when the tour ends. */
  const hiddenState = useRef<TabsState | null>(null)
  const hideTabs = useCallback(() => {
    hiddenState.current = stateRef.current.tabs.length ? stateRef.current : null
    setState({ tabs: [], activeId: null })
  }, [])
  const restoreHiddenTabs = useCallback(() => {
    const saved = hiddenState.current
    hiddenState.current = null
    if (saved) setState(saved)
  }, [])

  return {
    tabs,
    activeId,
    addTab,
    openWindow,
    selectTab,
    closeTab,
    moveTab,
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
  }
}
