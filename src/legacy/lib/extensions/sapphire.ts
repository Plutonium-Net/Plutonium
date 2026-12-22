/*
 * Chrome extensions in our own Scramjet frames.
 *
 * Sapphire fakes the chrome.* APIs on the proxied page, so an installed
 * extension can run its content scripts against sites we load. This module
 * owns the one Sapphire instance, tells it about our tabs, and hands Scramjet
 * the plugin it needs when it builds the page frame.
 *
 * Sapphire is loaded only after the Scramjet controller script has published
 * itself, because it reads that global as it loads. The import is dynamic for
 * that reason, and so the other engines never pay for it.
 *
 * Extensions live in the browser (IndexedDB), and their files are served by
 * the small worker in public/~/sx/sw.js. Nothing here talks to a server.
 */
import type { Sapphire, SapphireHostBindings, TabInfo } from '@x8r/sapphire'
import { seedDefaults } from './defaults'
import { deleteStored, listStored, readStored, saveStored } from './store'

type TabGlance = { id: string; title: string; url: string }

type TabMirror = {
  tabs: TabGlance[]
  activeId: string | null
}

type HostActions = {
  navigate: (input: string) => void
  addTab: () => void
  closeTab: (id: string) => void
  selectTab: (id: string) => void
}

type Runtime = {
  PluRuntimeV2?: { ensure: (url?: string) => Promise<boolean>; controller?: unknown }
}

/* Sapphire counts tabs with numbers; our app names them "tab-7". The mirror
 * keeps the order, so a tab id is its position plus one. */
const WINDOW_ID = 1

let mirror: TabMirror = { tabs: [], activeId: null }
let actions: HostActions | null = null
let sapphire: Sapphire | null = null
let preparing: Promise<Sapphire | null> | null = null
let framePlugin: ReturnType<Sapphire['createPlugin']> | null = null
let started = false

const idFor = (index: number) => index + 1

function activeTabNumber(): number | null {
  const index = mirror.tabs.findIndex((tab) => tab.id === mirror.activeId)
  return index === -1 ? null : idFor(index)
}

function idOf(index: number) {
  return idFor(index)
}

function indexOfTab(tabId: number) {
  return mirror.tabs.findIndex((_, position) => idOf(position) === tabId)
}

function infoFor(tabId: number): TabInfo | null {
  const index = indexOfTab(tabId)
  const tab = mirror.tabs[index]
  if (!tab) return null
  return {
    id: tabId,
    windowId: WINDOW_ID,
    url: tab.url === 'newtab' ? '' : tab.url,
    title: tab.title,
    active: tab.id === mirror.activeId,
    index,
    status: 'complete',
  }
}

function allInfos(): TabInfo[] {
  return mirror.tabs
    .map((_, index) => infoFor(idOf(index)))
    .filter((info): info is TabInfo => info !== null)
}

function pageWindow(): Window | null {
  const frame = document.getElementById('page-frame') as HTMLIFrameElement | null
  return frame?.contentWindow ?? null
}

const host: SapphireHostBindings = {
  getTabId: () => activeTabNumber(),
  getTab: (tabId) => infoFor(tabId),
  getAllTabs: () => allInfos(),
  getActiveTabId: () => activeTabNumber(),
  getTabWindow: () => pageWindow(),
  navigateTab: (_tabId, url) => actions?.navigate(url),
  createTab: (url) => {
    actions?.addTab()
    if (url) window.setTimeout(() => actions?.navigate(url), 80)
    return activeTabNumber()
  },
  closeTab: (tabId) => {
    const tab = mirror.tabs[indexOfTab(tabId)]
    if (tab) actions?.closeTab(tab.id)
  },
  activateTab: (tabId) => {
    const tab = mirror.tabs[indexOfTab(tabId)]
    if (tab) actions?.selectTab(tab.id)
  },
  ensureController: () => {
    void (window as unknown as Runtime).PluRuntimeV2?.ensure()
  },
}

/**
 * The app calls this whenever its tabs or the active tab change, so Sapphire
 * sees the same tab list the browser chrome shows.
 */
export function setExtensionHost(next: TabMirror, nextActions: HostActions) {
  mirror = next
  actions = nextActions
}

/* The settings list listens here, so it updates after an install or a remove
 * even when the change came from the console or from cloud sync. */
const extensionListeners = new Set<() => void>()

function notifyExtensions() {
  for (const listener of extensionListeners) {
    try {
      listener()
    } catch {
    }
  }
}

/** Fires after any change to the installed set. Returns an unsubscribe. */
export function onExtensionsChange(listener: () => void) {
  extensionListeners.add(listener)
  return () => {
    extensionListeners.delete(listener)
  }
}

async function installInto(instance: Sapphire, bytes: ArrayBuffer, filename: string) {
  const id = await instance.installExtension(bytes, filename)
  const meta = instance.registry.get(id)?.meta.manifest
  await saveStored({
    id,
    name: meta?.name || filename.replace(/\.(crx|zip)$/i, ''),
    version: meta?.version || '',
    filename,
    bytes,
    installedAt: Date.now(),
    enabled: true,
  })
  return id
}

/* Packages installed before the proxy booted, or pulled from the account while
 * another engine was running, are unpacked into Sapphire here. */
async function restoreStored(instance: Sapphire) {
  const stored = await listStored()
  for (const entry of stored) {
    // Sapphire keeps its own enabled flag, so ours is applied again on boot.
    if (entry.enabled === false) {
      if (instance.registry.get(entry.id)) await instance.setExtensionEnabled(entry.id, false)
      continue
    }
    if (instance.registry.get(entry.id)) continue
    try {
      await installInto(instance, entry.bytes, entry.filename)
    } catch (error) {
      console.warn(`[extensions] could not restore ${entry.name}:`, error)
    }
  }
  if (stored.length) notifyExtensions()
}

function attachController(instance: Sapphire) {
  const started = Date.now()
  const timer = window.setInterval(() => {
    const controller = (window as unknown as Runtime).PluRuntimeV2?.controller
    if (controller) {
      window.clearInterval(timer)
      instance.attachController(controller as never)
      return
    }
    if (Date.now() - started > 60000) window.clearInterval(timer)
  }, 250)
}

/**
 * Loads Sapphire once. Scramjet calls this after the controller script is on
 * the page and before it builds a frame.
 */
export function prepareExtensions(): Promise<Sapphire | null> {
  if (sapphire) return Promise.resolve(sapphire)
  if (preparing) return preparing

  preparing = (async () => {
    if (!(window as unknown as { $scramjetController?: unknown }).$scramjetController) {
      throw new Error('Scramjet controller is not on the page')
    }
    const { Sapphire: SapphireClass } = await import('@x8r/sapphire')
    const instance = new SapphireClass({ host })
    sapphire = instance
    attachController(instance)

    const count = await instance.init()
    if (count) console.info(`[extensions] ${count} extension(s) loaded`)
    await restoreStored(instance)
    await seedDefaults((bytes, filename) => installInto(instance, bytes, filename))
    ;(window as unknown as { PluSapphire?: unknown }).PluSapphire = instance
    return instance
  })()
    .catch((error) => {
      console.warn('[extensions] could not start:', error)
      preparing = null
      return null
    })
    .finally(() => {
      started = true
    })

  return preparing
}

/** One plugin per page frame, as Scramjet expects. */
function plugins() {
  if (!sapphire) return []
  if (!framePlugin) framePlugin = sapphire.createPlugin(activeTabNumber())
  return [framePlugin]
}

/** Installs a .crx or an unpacked .zip. Returns the extension id. */
export async function installExtensionFile(file: File): Promise<string> {
  return installExtensionBytes(await file.arrayBuffer(), file.name)
}

export async function installExtensionBytes(bytes: ArrayBuffer, filename: string): Promise<string> {
  const instance = await prepareExtensions()
  if (!instance) throw new Error('Extensions need the Scramjet V2 engine. Start a page with it first.')
  const id = await installInto(instance, bytes, filename)
  notifyExtensions()
  return id
}

/**
 * Turns one extension on or off. Off extensions keep their files and stay in
 * the list, but do not load into Sapphire until switched on again.
 */
export async function setExtensionOn(id: string, on: boolean): Promise<void> {
  const stored = await readStored(id)
  if (stored) await saveStored({ ...stored, enabled: on })

  if (sapphire) {
    try {
      if (sapphire.registry.get(id)) await sapphire.setExtensionEnabled(id, on)
      else if (on && stored) await installInto(sapphire, stored.bytes, stored.filename)
    } catch (error) {
      console.warn('[extensions] could not change the state:', error)
    }
  }

  notifyExtensions()
}

/** Removes an extension from Sapphire and from our own package store. */
export async function removeExtension(id: string): Promise<void> {
  try {
    if (sapphire?.registry.get(id)) await sapphire.uninstallExtension(id)
  } catch (error) {
    console.warn('[extensions] uninstall failed:', error)
  }
  await deleteStored(id)
  notifyExtensions()
}

/** True once Sapphire is loaded, which needs the Scramjet V2 engine. */
export function extensionsAvailable() {
  return sapphire !== null
}

export function listExtensions() {
  return sapphire?.registry.list() ?? []
}

/** Hands the runtime the two hooks it needs. Safe to call before a page loads. */
export function initExtensions() {
  if (started && sapphire) return
  ;(window as unknown as { PluSapphireHost?: unknown }).PluSapphireHost = {
    prepare: prepareExtensions,
    plugins,
  }
}
