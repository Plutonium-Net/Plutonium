import { currentSession, getAuthHeader, getPathDoc, isSignedIn, onAuthChange, setPathDoc } from '@/lib/cloud-store'
import { getPref, loadPrefs, setPref } from '@/lib/prefs'
import { markAdminVerified } from '@/features/lib/admin'

// Every ad script is proxied by the API, and the API says which slots exist and
// how long the play screen lasts. Nothing here touches the ad network directly,
// and nothing loads until a play screen asks for it.
const API = 'https://api.plutoniumnet.work'

const PREF_KEY = 'adsDisabled'
const STORE_KEY = 'plu_ads_disabled'

function prefsPath(uid: string) {
  return `users/${uid}/preferences`
}

// A slow account read must not leave the switch in limbo: the cached value is
// the last copy this browser saw and takes over after this long.
const PREF_WAIT_MS = 5000

export type AdKind = 'game' | 'cloud' | 'vm'

export type AdSlot = {
  configured: boolean
  src: string
  container?: string
  error?: string | null
}

export type AdConfig = {
  enabled: boolean
  seconds: Record<AdKind, number>
  slots: { banner: AdSlot; social: AdSlot; popunder: AdSlot }
  unlock: { password: boolean; stripe: boolean }
}

/** Matches the API, so a failed config read still holds the screen long enough. */
const FALLBACK_SECONDS: Record<AdKind, number> = { game: 5, cloud: 5, vm: 10 }

const SCRIPT_IDS = {
  banner: 'plu-ad-banner',
  social: 'plu-ad-social',
  popunder: 'plu-ad-popunder',
} as const

// The social bar script inserts its bar a moment after it runs, so keep
// sweeping for a few seconds after a launch to catch a late insert.
const SOCIAL_SWEEP_MS = 4000

const socialNodes = new Set<Element>()
let socialWatch: MutationObserver | null = null
let socialSweep: number | null = null

function readCached() {
  try {
    return sessionStorage.getItem(STORE_KEY) === '1'
  } catch {
    return false
  }
}

let disabled = readCached()
let ready = false
const listeners = new Set<() => void>()

function cache() {
  try {
    if (disabled) sessionStorage.setItem(STORE_KEY, '1')
    else sessionStorage.removeItem(STORE_KEY)
  } catch {
  }
}

function emit() {
  listeners.forEach((listener) => listener())
}

/** True when ads are off. A signed-out browser always keeps them on. */
export function getAdsDisabled() {
  return disabled
}

/** False until the account copy, or the signed-out default, has been applied. */
export function isAdsReady() {
  return ready
}

export function subscribeAds(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

let config: AdConfig | null = null
let configPending: Promise<AdConfig | null> | null = null

/** Read the ad configuration once per page load. */
export function loadAdConfig(): Promise<AdConfig | null> {
  if (config) return Promise.resolve(config)
  if (configPending) return configPending

  configPending = fetch(`${API}/ads/config`, { cache: 'no-store' })
    .then((res) => (res.ok ? (res.json() as Promise<AdConfig>) : null))
    .then((next) => {
      if (next && next.slots && next.seconds) config = next
      return config
    })
    .catch(() => null)
    .then((next) => {
      configPending = null
      return next
    })

  return configPending
}

/** How long the play screen holds for a launch kind. */
export function adSeconds(kind: AdKind) {
  return config?.seconds?.[kind] ?? FALLBACK_SECONDS[kind]
}

function addScript(id: string, src: string, highPriority: boolean) {
  if (document.getElementById(id) || !src) return
  const script = document.createElement('script')
  script.id = id
  script.src = src
  script.async = true
  script.setAttribute('data-cfasync', 'false')
  if (highPriority) script.setAttribute('fetchpriority', 'high')
  document.head.appendChild(script)
}

/**
 * Load the banner, popunder and social bar into a play screen. Returns a
 * cleanup that removes the banner slot; the popunder and social bar stay in the
 * page, because they run once and keep serving.
 */
export async function mountAds(host: HTMLElement): Promise<() => void> {
  if (disabled) return () => {}

  const next = await loadAdConfig()
  if (!next || next.enabled === false || disabled) return () => {}

  const { banner, social, popunder } = next.slots
  let slot: HTMLDivElement | null = null

  if (banner.configured) {
    slot = document.createElement('div')
    slot.id = banner.container || 'plu-ad-banner-slot'
    slot.className = 'ad-gate__slot'
    host.appendChild(slot)
  }

  if (banner.configured) addScript(SCRIPT_IDS.banner, banner.src, true)
  if (social.configured) {
    watchSocialBar()
    addScript(SCRIPT_IDS.social, social.src, false)
  }
  if (popunder.configured) addScript(SCRIPT_IDS.popunder, popunder.src, false)

  return () => {
    slot?.remove()
    // The bar must not float over a running game, cloud session or VM.
    banishSocialBar()
  }
}

function isSocialNode(node: Element) {
  if (node.closest('.ad-gate')) return false

  const name = `${node.id} ${typeof node.className === 'string' ? node.className : ''}`.toLowerCase()
  if (/social/.test(name)) return true
  if (node instanceof HTMLIFrameElement) return true

  // The bar is a fixed element on the body. Nothing else of ours is fixed
  // between the play screen and the player.
  try {
    return getComputedStyle(node).position === 'fixed'
  } catch {
    return false
  }
}

function watchSocialBar() {
  if (socialWatch) return
  socialWatch = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (node instanceof Element && isSocialNode(node)) socialNodes.add(node)
      }
    }
  })
  socialWatch.observe(document.body, { childList: true })
}

function removeSocialNow() {
  document.getElementById(SCRIPT_IDS.social)?.remove()
  socialNodes.forEach((node) => node.remove())
  socialNodes.clear()
}

/** Remove the social bar and its script, so it cannot cover a running game. */
export function banishSocialBar() {
  removeSocialNow()
  if (socialSweep !== null) return

  const until = Date.now() + SOCIAL_SWEEP_MS
  socialSweep = window.setInterval(() => {
    removeSocialNow()
    if (Date.now() < until) return
    if (socialSweep !== null) window.clearInterval(socialSweep)
    socialSweep = null
    socialWatch?.disconnect()
    socialWatch = null
  }, 250)
}

function applyDisabled(next: boolean) {
  disabled = next
  cache()
  setPref(PREF_KEY, next)
  emit()
}

/** Ads come back on without a password. Only turning them off is gated. */
export function turnAdsOn() {
  if (!isSignedIn()) return
  if (!disabled) return
  applyDisabled(false)
  const user = currentSession()
  if (user) void setPathDoc(prefsPath(user.uid), { adsDisabled: false }).catch(() => {})
}

/** Turn ads off with the admin password. The API checks it and saves the flag. */
export async function turnAdsOff(password: string) {
  if (!isSignedIn()) throw new Error('Sign in first')

  const res = await fetch(`${API}/ads/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await getAuthHeader()) },
    body: JSON.stringify({ password }),
  })
  const data = (await res.json().catch(() => ({}))) as { error?: string; unlocked?: boolean; saved?: boolean }
  if (!res.ok || !data.unlocked) throw new Error(data.error || 'That admin password is not correct')

  const user = currentSession()
  if (data.saved === false) {
    if (user) await setPathDoc(prefsPath(user.uid), { adsDisabled: true }).catch(() => {})
  }
  // The API accepted the admin password, so this client is verified as admin.
  if (user) markAdminVerified(user.uid)
  applyDisabled(true)
}

/** Placeholder for the paid route that will replace the password. */
export async function startAdsCheckout() {
  if (!isSignedIn()) throw new Error('Sign in first')

  const res = await fetch(`${API}/ads/checkout`, { method: 'POST', headers: await getAuthHeader() })
  const data = (await res.json().catch(() => ({}))) as { error?: string }
  throw new Error(data.error || 'Stripe checkout is not available yet')
}

function waitForPrefs() {
  return Promise.race([
    loadPrefs().catch(() => {}),
    new Promise<void>((resolve) => window.setTimeout(resolve, PREF_WAIT_MS)),
  ])
}

async function sync(uid: string | null) {
  if (!uid) {
    disabled = false
    ready = true
    cache()
    emit()
    return
  }

  ready = false
  emit()

  const remote = await getPathDoc(prefsPath(uid)).catch(() => null)
  if (currentSession()?.uid !== uid) return

  let value: unknown = remote?.adsDisabled
  if (typeof value !== 'boolean') {
    await waitForPrefs()
    if (currentSession()?.uid !== uid) return
    value = getPref<unknown>(PREF_KEY)
  }
  if (typeof value === 'boolean') {
    disabled = value
    cache()
  }

  ready = true
  emit()
}

onAuthChange((user) => {
  void sync(user?.uid ?? null)
})
