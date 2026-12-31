import { useSyncExternalStore } from 'react'
import { onAuthChange } from './cloud-store'
import { getPref, loadPrefs, setPref, subscribePrefs } from './prefs'
import { clearCurrentWallpaper, clearWallpaperThemeOverride, getWallpaperEngineState } from './wallpaper-engine'

/* Preset colour schemes, like `caelestia scheme set`. Each id matches a
   [data-scheme] block in styles/tokens.css. */

export type SchemeId =
  | 'caelestia'
  | 'catppuccin-mocha'
  | 'orange-grey'
  | 'black'
  | 'crimson-blood'
  | 'cunning-beauty'
  | 'verdant-eclipse'
  | 'sapphire-void'
  | 'rose-quartz-noir'
  | 'amber-nocturne'
  | 'argent-teal'

export type Scheme = {
  id: SchemeId
  name: string
  sub: string
  /* Optional credit line shown under the scheme in the picker. */
  note?: string
  swatches: [string, string, string, string, string]
}

export const SCHEMES: Scheme[] = [
  {
    id: 'caelestia',
    name: 'Celestial Verdigris',
    sub: 'sky blue on deep slate',
    swatches: ['#080f14', '#182126', '#232b31', '#88d1fb', '#c9bfec'],
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    sub: 'lavender on deep navy',
    swatches: ['#11111b', '#1e1e2e', '#313244', '#b4befe', '#cba6f7'],
  },
  {
    id: 'orange-grey',
    name: 'Smoked Apricot',
    sub: 'orange on warm grey',
    swatches: ['#1c2023', '#2c3135', '#42474c', '#ff9a4d', '#c7b299'],
  },
  {
    id: 'black',
    name: 'Dusk Periwinkle',
    sub: 'sky blue on pure black',
    swatches: ['#000000', '#121212', '#2e2e2e', '#7cc4ff', '#d0bcff'],
  },
  {
    id: 'verdant-eclipse',
    name: 'Verdant Eclipse',
    sub: 'emerald on black-green',
    swatches: ['#040904', '#101f18', '#162a20', '#4fbd97', '#a9f2d8'],
  },
  {
    id: 'sapphire-void',
    name: 'Sapphire Void',
    sub: 'cobalt on midnight',
    swatches: ['#03060e', '#0f2044', '#172d59', '#7aa7e8', '#93b3df'],
  },
  {
    id: 'rose-quartz-noir',
    name: 'Rose Quartz Noir',
    sub: 'pink on black',
    swatches: ['#080004', '#290112', '#360117', '#e56fa3', '#f0a8c4'],
  },
  {
    id: 'amber-nocturne',
    name: 'Amber Nocturne',
    sub: 'gold on charcoal',
    swatches: ['#060504', '#232120', '#2f2c29', '#dcc48e', '#e8d5a8'],
  },
  {
    id: 'argent-teal',
    name: 'Argent Teal',
    sub: 'teal on cool grey',
    swatches: ['#0b0e10', '#1e282a', '#273335', '#62c8d8', '#99e2ee'],
  },
  {
    id: 'crimson-blood',
    name: 'Sanguine Obsidian',
    sub: 'blood red on obsidian',
    note: "Handmade theme by mizzery",
    swatches: ['#04010A', '#3E0205', '#A60101', '#6F0203', '#BC0304'],
  },
  {
    id: 'cunning-beauty',
    name: 'Ube Noir',
    sub: 'vibrant purple on black',
    note: "Handmade theme by Crafted",
    swatches: ['#000000', '#12081e', '#2a1245', '#c77dff', '#e0aaff'],
  },
]

const STORAGE_KEY = 'plu_v4_scheme'
const PREF = 'v4Scheme'

export function isSchemeId(value: unknown): value is SchemeId {
  return typeof value === 'string' && SCHEMES.some((scheme) => scheme.id === value)
}

export function schemeById(id: SchemeId): Scheme {
  return SCHEMES.find((scheme) => scheme.id === id) ?? SCHEMES[0]
}

function apply(id: SchemeId) {
  // A preset scheme replaces wallpaper-made theme variables, except while a
  // Wallpaper Engine wallpaper is the active scheme (it owns the colours).
  if (!getWallpaperEngineState().current) clearWallpaperThemeOverride()
  const root = document.documentElement
  root.dataset.scheme = id
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', schemeById(id).swatches[0])
}

function readLocal(): SchemeId {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (isSchemeId(raw)) return raw
  } catch {
  }
  const fromAttr = document.documentElement.dataset.scheme
  return isSchemeId(fromAttr) ? fromAttr : 'caelestia'
}

let current: SchemeId = typeof document === 'undefined' ? 'caelestia' : readLocal()
if (typeof document !== 'undefined') apply(current)

const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

export function getScheme() {
  return current
}

export function subscribeScheme(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setScheme(id: SchemeId) {
  if (!isSchemeId(id)) return
  // Picking a preset scheme goes back to the scheme's own wallpaper.
  void clearCurrentWallpaper()
  if (id === current) {
    apply(id)
    return
  }
  current = id
  apply(id)
  try {
    localStorage.setItem(STORAGE_KEY, id)
  } catch {
  }
  setPref(PREF, id)
  emit()
}

export function useScheme() {
  return useSyncExternalStore(subscribeScheme, getScheme, getScheme)
}

function adopt(value: unknown) {
  if (isSchemeId(value) && value !== current) {
    current = value
    apply(value)
    try {
      localStorage.setItem(STORAGE_KEY, value)
    } catch {
    }
    emit()
  }
}

void loadPrefs().then(() => adopt(getPref<unknown>(PREF)))
onAuthChange((user) => {
  if (!user) return
  void loadPrefs().then(() => adopt(getPref<unknown>(PREF)))
})
subscribePrefs(() => adopt(getPref<unknown>(PREF)))
