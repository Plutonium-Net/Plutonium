import type { PlutoRoute } from './pluto-routes'
import { surfaceFor } from './launcher'
import { pushToast } from './toast'
import { UPDATES } from './updates'

const UPDATE_VERSIONS = UPDATES.map((update) => update.version)

export type ContextItem = {
  id: string
  label: string
  icon: string
  run: () => void
  danger?: boolean
}

export type ContextGroup = {
  title?: string
  items: ContextItem[]
}

export type PageMenuContext = {
  page: PlutoRoute | null
  url: string
  isWeb: boolean
  canBack: boolean
  canForward: boolean
  go: (input: string) => void
  newTab: () => void
  back: () => void
  forward: () => void
  reload: () => void
  close: () => void
}

/* Let pages react to their own right-click actions. A page calls onPageAction
   and matches the id it cares about, like 'clear' or 'new'. */
export function pageAction(id: string) {
  window.dispatchEvent(new CustomEvent('plu:page-action', { detail: id }))
}

export function onPageAction(handler: (id: string) => void) {
  const listener = (event: Event) => handler((event as CustomEvent<string>).detail)
  window.addEventListener('plu:page-action', listener)
  return () => window.removeEventListener('plu:page-action', listener)
}

async function copyText(text: string, toast: string) {
  try {
    await navigator.clipboard.writeText(text)
    pushToast(toast, 'content_copy')
  } catch {
    pushToast('Could not copy. Copy it by hand.', 'content_copy')
  }
}

function openExternal(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer')
}

/* Jumps to related sections inside the big app pages. */
const APP_JUMPS: Record<string, { label: string; target: string; href: string }[]> = {
  games: [
    { label: 'Open Playables', target: 'playables', href: 'pluto://playables' },
    { label: 'Open Specialty Games', target: 'specialty', href: 'pluto://specialty' },
  ],
  playables: [{ label: 'Open Games hub', target: 'games', href: 'pluto://games' }],
  specialty: [{ label: 'Open Games hub', target: 'games', href: 'pluto://games' }],
  'cloud-gaming': [{ label: 'Open Games hub', target: 'games', href: 'pluto://games' }],
  music: [
    { label: 'Open Radio', target: 'radio', href: 'pluto://radio' },
    { label: 'Open Media', target: 'media', href: 'pluto://media' },
  ],
  radio: [{ label: 'Open Music', target: 'music', href: 'pluto://music' }],
  media: [{ label: 'Open Literature', target: 'literature', href: 'pluto://literature' }],
  literature: [{ label: 'Open Media', target: 'media', href: 'pluto://media' }],
  chat: [
    { label: 'Open Members', target: 'members', href: 'pluto://members' },
    { label: 'Open Calls', target: 'phone', href: 'pluto://phone' },
  ],
  social: [
    { label: 'Open Members', target: 'members', href: 'pluto://members' },
    { label: 'Open Calls', target: 'phone', href: 'pluto://phone' },
  ],
  friends: [
    { label: 'Open Chats', target: 'chat', href: 'pluto://chat' },
    { label: 'Open Calls', target: 'phone', href: 'pluto://phone' },
  ],
  members: [
    { label: 'Open Chats', target: 'chat', href: 'pluto://chat' },
    { label: 'Open Calls', target: 'phone', href: 'pluto://phone' },
  ],
  phone: [
    { label: 'Open Chats', target: 'chat', href: 'pluto://chat' },
    { label: 'Open Members', target: 'members', href: 'pluto://members' },
  ],
  drive: [{ label: 'Open Drive root', target: 'drive', href: 'pluto://drive' }],
  clips: [{ label: 'Open Drive', target: 'drive', href: 'pluto://drive' }],
  sounds: [{ label: 'Open Music', target: 'music', href: 'pluto://music' }],
}

/* Build the right-click menu for the page in the window. The first groups
   are page-specific; the Window group is always last. */
export function buildPageGroups(ctx: PageMenuContext): ContextGroup[] {
  const { page, url, isWeb, canBack, canForward, go, newTab, back, forward, reload, close } = ctx
  const groups: ContextGroup[] = []

  function jump(target: string, label: string, href: string): ContextItem {
    return {
      id: `jump-${href}`,
      label,
      icon: surfaceFor(target)?.icon ?? 'link',
      run: () => go(href),
    }
  }

  if (!isWeb && page) {
    if (page.id === 'web') {
      groups.push({
        title: 'Web',
        items: [{ id: 'new-tab', label: 'New tab', icon: 'add', run: newTab }],
      })
    } else if (page.id === 'settings') {
      groups.push({
        title: 'Settings',
        items: [
          { id: 'sec-appearance', label: 'Appearance', icon: 'palette', run: () => go('pluto://settings?section=appearance') },
          { id: 'sec-account', label: 'Account', icon: 'person', run: () => go('pluto://settings?section=account') },
          { id: 'sec-proxy', label: 'Proxy engine', icon: 'travel_explore', run: () => go('pluto://settings?section=proxy') },
          { id: 'sec-server', label: 'Global servers', icon: 'public', run: () => go('pluto://settings?section=server') },
          { id: 'sec-extensions', label: 'Extensions', icon: 'extension', run: () => go('pluto://settings?section=extensions') },
          { id: 'sec-eco', label: 'Eco mode', icon: 'eco', run: () => go('pluto://settings?section=eco') },
        ],
      })
    } else if (page.id === 'check-url') {
      groups.push({
        title: 'Check URL',
        items: [{ id: 'clear', label: 'Clear result', icon: 'clear_all', run: () => pageAction('clear') }],
      })
    } else if (page.id === 'links') {
      groups.push({
        title: 'Links',
        items: [
          { id: 'new', label: 'New short link', icon: 'add_link', run: () => pageAction('new') },
          { id: 'open', label: 'Open plul.ink', icon: 'open_in_new', run: () => openExternal('https://plul.ink') },
        ],
      })
    } else if (page.id === 'paste') {
      const id = page.params.get('id') ?? ''
      if (id) {
        groups.push({
          title: 'Paste',
          items: [
            {
              id: 'copy-link',
              label: 'Copy paste link',
              icon: 'link',
              run: () => void copyText(`https://plul.ink/p/${id}`, 'Copied link'),
            },
            {
              id: 'open',
              label: 'Open on plul.ink',
              icon: 'open_in_new',
              run: () => openExternal(`https://plul.ink/p/${id}`),
            },
          ],
        })
      } else {
        groups.push({
          title: 'Paste',
          items: [{ id: 'new', label: 'New paste', icon: 'add', run: () => pageAction('new') }],
        })
      }
    } else if (page.id === 'updates') {
      groups.push({
        title: 'Updates',
        items: [
          { id: 'top', label: 'Back to top', icon: 'vertical_align_top', run: () => pageAction('top') },
          ...UPDATE_VERSIONS.map(
            (version): ContextItem => ({
              id: `jump-${version}`,
              label: `Jump to ${version}`,
              icon: 'flag',
              run: () => pageAction(`jump:${version}`),
            }),
          ),
        ],
      })
    } else {
      const jumps = APP_JUMPS[page.id]
      if (jumps?.length) {
        groups.push({
          title: 'Open',
          items: jumps.map((item) => jump(item.target, item.label, item.href)),
        })
      }
    }
  }

  const windowItems: ContextItem[] = []
  if (canBack) windowItems.push({ id: 'back', label: 'Back', icon: 'arrow_back', run: back })
  if (canForward) windowItems.push({ id: 'forward', label: 'Forward', icon: 'arrow_forward', run: forward })
  windowItems.push({ id: 'reload', label: 'Reload', icon: 'refresh', run: reload })
  windowItems.push({
    id: 'copy-address',
    label: 'Copy address',
    icon: 'content_copy',
    run: () => void copyText(url, 'Copied address'),
  })
  windowItems.push({ id: 'close', label: 'Close window', icon: 'close', run: close, danger: true })
  groups.push({ title: 'Window', items: windowItems })

  return groups
}
