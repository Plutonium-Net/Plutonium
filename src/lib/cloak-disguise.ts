import type { CloakState } from './cloak'
import { presetFor } from './cloak-presets'

type IconSnapshot = { rel: string; type: string | null; href: string }

const baseTitle = document.title
const baseIcon: IconSnapshot = {
  rel: 'icon',
  type: 'image/png',
  href: '/icon-white.png',
}

let savedIcons: IconSnapshot[] = []
let cloaked = false

function readIcons(): IconSnapshot[] {
  const icons = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')).map((link) => ({
    rel: link.rel,
    type: link.getAttribute('type'),
    href: link.getAttribute('href') ?? '',
  }))
  return icons.length ? icons : [baseIcon]
}

function clearIcons() {
  document.querySelectorAll('link[rel~="icon"]').forEach((link) => link.remove())
}

function paintIcon(href: string) {
  const link = document.createElement('link')
  link.rel = 'icon'
  link.type = 'image/x-icon'
  link.href = href
  link.dataset.cloakIcon = ''
  document.head.appendChild(link)
}

function restoreIcons() {
  clearIcons()
  savedIcons.forEach((icon) => {
    const link = document.createElement('link')
    link.rel = icon.rel
    if (icon.type) link.type = icon.type
    link.href = icon.href
    document.head.appendChild(link)
  })
}

/** Swap the page title and favicon for the chosen tab cloak, or put them back. */
export function applyCloak(state: CloakState) {
  const preset = presetFor(state.target)
  const active = preset && preset.id !== 'none' && (state.tab || state.global) ? preset : null

  if (active) {
    if (!cloaked) savedIcons = readIcons()
    if (document.title !== active.title) document.title = active.title
    clearIcons()
    paintIcon(active.icon)
    cloaked = true
    return
  }

  if (document.title !== baseTitle) document.title = baseTitle
  if (!cloaked) return
  cloaked = false
  restoreIcons()
}
