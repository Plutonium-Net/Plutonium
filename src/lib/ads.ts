import { isSignedIn, onAuthChange } from './cloud-store'
import { getPref, loadPrefs, setPref } from './prefs'

// The ad loader is one third-party script. It stays out of index.html so a
// signed-in account can stop it from loading at all, and every boot decides
// from the account copy.
const SCRIPT_SRC = 'https://api.plutoniumnet.work/revenue'
const SCRIPT_ID = 'plu-ads'

const STORE_KEY = 'plu_ads_disabled'
const PREF_KEY = 'adsDisabled'

// A slow account read must not leave the script in limbo: the cached value is
// the last copy this browser saw and takes over after this long.
const PREF_WAIT_MS = 5000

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

function attach() {
  if (document.getElementById(SCRIPT_ID)) return
  const script = document.createElement('script')
  script.id = SCRIPT_ID
  script.src = SCRIPT_SRC
  script.setAttribute('data-cfasync', 'false')
  document.head.appendChild(script)
}

function detach() {
  document.getElementById(SCRIPT_ID)?.remove()
}

/** Adopt the account value, and keep the session cache in step with it. */
function adopt(saved: unknown) {
  if (typeof saved === 'boolean') {
    disabled = saved
    cache()
  }
  if (disabled) detach()
  else attach()
}

function waitForPrefs() {
  return Promise.race([
    loadPrefs().catch(() => {}),
    new Promise<void>((resolve) => window.setTimeout(resolve, PREF_WAIT_MS)),
  ])
}

async function sync(signedIn: boolean) {
  if (!signedIn) {
    // Nothing to turn off without an account, so the loader goes straight in.
    disabled = false
    ready = true
    cache()
    attach()
    emit()
    return
  }

  ready = false
  emit()
  // Hold the script back while the account copy is on its way, so a saved "off"
  // never loses the race to the loader.
  if (disabled) detach()

  await waitForPrefs()
  adopt(getPref<unknown>(PREF_KEY))

  ready = true
  if (disabled) detach()
  else attach()
  emit()
}

/** Only a signed-in account can switch ads off, so the choice can follow them. */
export function setAdsDisabled(next: boolean) {
  if (!isSignedIn()) return
  if (next === disabled) return
  disabled = next
  cache()
  if (disabled) detach()
  else attach()
  // Synced to the account through the preferences document.
  setPref(PREF_KEY, next)
  emit()
}

onAuthChange((user) => {
  void sync(user !== null)
})
