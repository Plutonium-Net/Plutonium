import type { HistoryEntry } from './history'
import { matchScore } from './search/smart-score'

/* Surfaces, URL detection and result building for the launcher and home. */

export type Surface = {
  id: string
  title: string
  sub: string
  icon: string
  aliases: string[]
  /** Planned or live feature lines, shown on the surface page. */
  bullets: string[]
}

export const SURFACES: Surface[] = [
  {
    id: 'games',
    title: 'Games',
    sub: 'The GCDN catalogue plus Plutonium playables',
    icon: 'sports_esports',
    aliases: ['game', 'arcade', 'browser games', 'gcdn', 'multiplayer', 'party', 'parties'],
    bullets: ['GCDN catalogue search and launch', 'Game artwork, categories and pins', 'Game saves and fullscreen play', 'Live multiplayer parties with invite codes'],
  },
  {
    id: 'playables',
    title: 'Playables',
    sub: 'Chess, checkers, connect four and battleship',
    icon: 'casino',
    aliases: ['play', 'chess', 'checkers', 'battleship', 'mini games'],
    bullets: ['3D tables for all four games', 'Online rooms through the API', 'Invites sent to members'],
  },
  {
    id: 'specialty',
    title: 'Specialty Games',
    sub: 'ROUNDS, Subnautica, Geometry Dash and more',
    icon: 'auto_awesome',
    aliases: ['special', 'rounds', 'subnautica', 'geometry dash'],
    bullets: ['Specialty catalogue and launcher', 'Plutonium Client, Madalin Cars and Scrap Metal', 'Dedicated frame for each game'],
  },
  {
    id: 'ai',
    title: 'AI',
    sub: 'Stelena chat and voice mode',
    icon: 'smart_toy',
    aliases: ['stelena', 'assistant', 'chatbot', 'ask'],
    bullets: ['Streamed chat replies from the API', 'Voice mode', 'Image and file tools'],
  },
  {
    id: 'media',
    title: 'Media',
    sub: 'Films, series and anime',
    icon: 'movie',
    aliases: ['movies', 'tv', 'anime', 'watch', 'films'],
    bullets: ['Film, series and anime catalogue', 'Search and categories', 'Streaming and continue watching'],
  },
  {
    id: 'literature',
    title: 'Literature',
    sub: 'Books and manga from BAPI',
    icon: 'menu_book',
    aliases: ['books', 'manga', 'reading', 'novels', 'library'],
    bullets: ['Trending manga and search across sources', 'Covers, details and chapter lists', 'Five BAPI servers with auto selection'],
  },
  {
    id: 'vms',
    title: 'VMs',
    sub: 'Streamed browser desktops',
    icon: 'computer',
    aliases: ['vm', 'virtual machine', 'remote desktop'],
    bullets: ['Start and stop remote desktops', 'Streamed display in a tab', 'Region choice'],
  },
  {
    id: 'cloud-gaming',
    title: 'Cloud Gaming',
    sub: 'Session based game streaming over WebRTC',
    icon: 'cloud',
    aliases: ['cloud', 'cg', 'cgapi', 'stream games'],
    bullets: ['CGAPI regions and sessions', 'WebRTC stream player', 'Queue and latency read-outs'],
  },
  {
    id: 'radio',
    title: 'Radio',
    sub: 'Live stations and now-playing metadata',
    icon: 'radio',
    aliases: ['stations', 'fm', 'live radio'],
    bullets: ['Station catalogue and search', 'Mini player and now-playing', 'Listen parties'],
  },
  {
    id: 'music',
    title: 'Music',
    sub: 'Search, queue and word-synced lyrics',
    icon: 'music_note',
    aliases: ['songs', 'tracks', 'albums', 'artists', 'lyrics', 'karaoke'],
    bullets: ['Search, queue and playback through the API', 'Word-synced karaoke lyrics', 'Playlists and listen parties'],
  },
  {
    id: 'sounds',
    title: 'Sounds',
    sub: 'A soundboard of instant one-shots',
    icon: 'graphic_eq',
    aliases: ['soundboard', 'sfx', 'sound effects'],
    bullets: ['myinstants catalogue', 'Layering playback', 'Endless grid and search'],
  },
  {
    id: 'screens',
    title: 'Admin screens',
    sub: 'Show one image on a friend’s open client',
    icon: 'slideshow',
    aliases: ['admin screens', 'screen', 'show image', 'display image'],
    bullets: ['Full screen image on a friend’s client', 'Verified admin password only', 'The friend can disable it'],
  },
  {
    id: 'chat',
    title: 'Chat',
    sub: 'Encrypted one-to-one messages',
    icon: 'chat',
    aliases: ['messages', 'dm', 'dms', 'pchat'],
    bullets: ['Client-side encrypted direct messages', 'Encrypted files up to 10 MB', 'Invites and push notifications'],
  },
  {
    id: 'members',
    title: 'Social',
    sub: 'Friends, requests and profiles',
    icon: 'group',
    aliases: ['friends', 'people', 'profiles', 'social'],
    bullets: ['Friends, requests and people list', 'Profiles with bios and rich presence', 'Privacy switches'],
  },
  {
    id: 'phone',
    title: 'Phone',
    sub: 'One-to-one voice calls',
    icon: 'call',
    aliases: ['calls', 'voice', 'dial'],
    bullets: ['Voice relay selection', 'Call invites and ringtone', 'Mute, speaker and hang up'],
  },
  {
    id: 'drive',
    title: 'Drive',
    sub: 'Drive, clips, AI media and chat files in one place',
    icon: 'folder',
    aliases: ['files', 'storage', 'folders', 'upload'],
    bullets: ['Folders and uploads', 'Encrypted share links', 'Clips, AI media and chat files together'],
  },
  {
    id: 'clips',
    title: 'Clips',
    sub: 'Recorded gameplay, ready to edit',
    icon: 'movie_filter',
    aliases: ['clip', 'recordings', 'editor'],
    bullets: ['Capture with the Plutonium Clip extension', 'Trim and edit recordings', 'Save to Drive'],
  },
  {
    id: 'ptransfer',
    title: 'pTransfer',
    sub: 'Live handoff of one file between two people',
    icon: 'swap_horiz',
    aliases: ['transfer', 'send file', 'quick send'],
    bullets: ['Peer-to-peer file handoff', 'Nothing stored on a server', 'Quick send to a member'],
  },
  {
    id: 'partners',
    title: 'Partners',
    sub: 'People and projects that back Plutonium',
    icon: 'handshake',
    aliases: ['sponsors', 'affiliates'],
    bullets: ['Partner cards from markdown', 'Discord invite counts', 'Links out'],
  },
  {
    id: 'mc',
    title: 'Plutonium Client',
    sub: 'The Pluto Minecraft client in a frame',
    icon: 'view_in_ar',
    aliases: ['minecraft', 'pluto client'],
    bullets: ['Pluto Minecraft client in a tab', 'Full viewport mode', 'Close-tab message from the frame'],
  },
  {
    id: 'check-url',
    title: 'Check URL',
    sub: 'See if a link is blocked on school and work filters',
    icon: 'travel_explore',
    aliases: ['check url', 'checkurl', 'blocked', 'blockers', 'filters', 'tglsc', 'scan link', 'url checker'],
    bullets: ['Scan a link against 45+ content filters', 'Block status and category for each filter', 'Scans use the TGLSC LTSLink API'],
  },
  {
    id: 'links',
    title: 'Links',
    sub: 'Short links on plul.ink',
    icon: 'link',
    aliases: ['links', 'short link', 'shorten', 'short url', 'surl', 'plul', 'plul.ink'],
    bullets: ['Make short links on plul.ink', 'Custom codes of 3 to 6 characters', 'Expiry, warning pages and reports'],
  },
  {
    id: 'paste',
    title: 'Paste',
    sub: 'Share text and code with a short link',
    icon: 'content_paste',
    aliases: ['paste', 'pastebin', 'pastebin', 'snippet', 'code share', 'text share', 'bin'],
    bullets: ['Pastes with code colors and rendered Markdown', 'Unlisted, private, expiry and burn after read', 'Version history with view and restore'],
  },
  {
    id: 'updates',
    title: 'Updates',
    sub: 'Every version of Plutonium and what changed',
    icon: 'new_releases',
    aliases: ['updates', 'changelog', 'versions', 'changes', 'release notes', 'whats new'],
    bullets: ['Every Plutonium version in one list', 'Newest version first', 'What changed in each version'],
  },
  {
    id: 'settings',
    title: 'Settings',
    sub: 'Account, appearance, servers, proxy and more',
    icon: 'settings',
    aliases: ['preferences', 'options', 'config', 'scheme', 'theme', 'schemes'],
    bullets: ['Account and sync', 'Appearance and preset schemes', 'Global servers, proxy engine, eco and cloaking'],
  },
]

export const SURFACE_BY_ID = new Map(SURFACES.map((surface) => [surface.id, surface]))

/* What the user opened most and last, so common apps float up in search. */
const RECENT_KEY = 'plu_launcher_recent'
type RecentEntry = { id: string; count: number }
let recentCache: RecentEntry[] | null = null

function loadRecent(): RecentEntry[] {
  if (recentCache) return recentCache
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    recentCache = Array.isArray(parsed)
      ? parsed
          .filter((item): item is RecentEntry => !!item && typeof item.id === 'string')
          .map((item) => ({ id: item.id, count: typeof item.count === 'number' ? item.count : 1 }))
      : []
  } catch {
    recentCache = []
  }
  return recentCache
}

export function recordLaunch(id: string) {
  const list = loadRecent()
  const found = list.find((entry) => entry.id === id)
  if (found) {
    found.count += 1
    list.splice(list.indexOf(found), 1)
    list.unshift(found)
  } else {
    list.unshift({ id, count: 1 })
  }
  if (list.length > 24) list.length = 24
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list))
  } catch {
  }
}

function recentBoost(id: string) {
  const list = loadRecent()
  const index = list.findIndex((entry) => entry.id === id)
  if (index < 0 || index >= 12) return 0
  return 16 - index * 1.3 + Math.min(list[index].count - 1, 5) * 1.2
}

export function surfaceFor(id: string): Surface | undefined {
  if (id === 'friends') return SURFACE_BY_ID.get('members')
  if (id === 'social') return SURFACE_BY_ID.get('chat')
  return SURFACE_BY_ID.get(id)
}

export function iconForUrl(url: string): string {
  if (url === 'newtab' || url === '') return 'home'
  if (/^https?:\/\//i.test(url)) return 'public'
  const match = /^pluto:\/\/([^/?#]*)/i.exec(url)
  if (!match) return 'tab'
  return surfaceFor(match[1].toLowerCase())?.icon ?? 'widgets'
}

export type LauncherRow = {
  id: string
  label: string
  sub?: string
  icon: string
  navigate?: string
  complete?: string
  run?: () => void | Promise<void>
}

export type LauncherGroup = { title: string; rows: LauncherRow[] }

export function detectUrl(input: string): { url: string; host: string } | null {
  const raw = input.trim()
  if (!raw || /\s/.test(raw)) return null

  if (/^pluto:\/\//i.test(raw)) {
    const match = /^pluto:\/\/([^/?#]*)/i.exec(raw)
    const id = (match?.[1] || '').toLowerCase()
    if (!id) return null
    return { url: raw, host: surfaceFor(id)?.title ?? 'Plutonium' }
  }

  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw)
      if (!parsed.hostname) return null
      return { url: raw, host: parsed.hostname.replace(/^www\./, '') }
    } catch {
      return null
    }
  }

  if (!/^[a-z0-9]/i.test(raw)) return null
  const domain =
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?::\d{1,5})?(?:[/?#]\S*)?$/i
  if (!domain.test(raw)) return null
  const hostname = raw.split(/[/?#]/, 1)[0].split(':')[0]
  const tld = hostname.slice(hostname.lastIndexOf('.') + 1)
  if (!/^[a-z]{2,}$/i.test(tld)) return null
  try {
    const parsed = new URL(`https://${raw}`)
    return { url: `https://${raw}`, host: parsed.hostname.replace(/^www\./, '') }
  } catch {
    return null
  }
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function rankSurfaces(query: string) {
  return SURFACES.map((surface) => {
    let best = Math.max(matchScore(surface.title, query, true), matchScore(surface.id, query, true) * 0.96)
    for (const alias of surface.aliases) best = Math.max(best, matchScore(alias, query, true) * 0.9)
    // Text that describes the app counts too, but ranks below the name.
    best = Math.max(best, matchScore(surface.sub, query, false) * 0.58)
    for (const line of surface.bullets) best = Math.max(best, matchScore(line, query, false) * 0.46)
    if (best > 0) best += recentBoost(`surface-${surface.id}`)
    return { surface, score: best }
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.surface.title.localeCompare(b.surface.title))
}

function surfaceRow(surface: Surface): LauncherRow {
  return {
    id: `surface-${surface.id}`,
    label: surface.title,
    sub: surface.sub,
    icon: surface.icon,
    navigate: `pluto://${surface.id}`,
  }
}

function historyRows(query: string, history: HistoryEntry[], limit: number): LauncherRow[] {
  const seen = new Set<string>()
  const ranked = history
    .map((entry) => ({
      entry,
      score: Math.max(matchScore(entry.title, query, true), matchScore(entry.href, query, true) * 0.75),
    }))
    .filter((item) => item.score > 0 && item.entry.href)
    .sort((a, b) => b.score - a.score || b.entry.ts - a.entry.ts)
  const rows: LauncherRow[] = []
  for (const item of ranked) {
    if (seen.has(item.entry.href)) continue
    seen.add(item.entry.href)
    rows.push({
      id: `history-${item.entry.href}`,
      label: item.entry.title,
      sub: hostOf(item.entry.href),
      icon: 'history',
      navigate: item.entry.href,
    })
    if (rows.length >= limit) break
  }
  return rows
}

export function buildGroups(
  query: string,
  history: HistoryEntry[],
  actions: LauncherRow[],
): LauncherGroup[] {
  const trimmed = query.trim()

  if (trimmed.startsWith('/')) {
    const actionQuery = trimmed.slice(1).trim()
    const rows = actionQuery
                ? actions
              .map((action) => {
                const base = Math.max(
                  matchScore(action.label, actionQuery, true),
                  matchScore(action.sub ?? '', actionQuery, false) * 0.7,
                )
                return { action, score: base > 0 ? base + recentBoost(action.id) : 0 }
              })
              .filter((item) => item.score > 0)
          .sort((a, b) => b.score - a.score)
          .map((item) => item.action)
      : actions
    return rows.length ? [{ title: 'Commands', rows }] : []
  }

  if (!trimmed) return []

  const groups: LauncherGroup[] = []
  const url = detectUrl(trimmed)
  if (url) {
    groups.push({
      title: 'Open',
      rows: [
        {
          id: 'open-url',
          label: `Open ${trimmed}`,
          sub: /^pluto:\/\//i.test(trimmed) ? 'Plutonium page' : url.host,
          icon: /^pluto:\/\//i.test(trimmed) ? 'widgets' : 'public',
          navigate: url.url,
        },
      ],
    })
  }

  if (!url) {
    const surfaces = rankSurfaces(trimmed).slice(0, 6).map((entry) => surfaceRow(entry.surface))
    if (surfaces.length) groups.push({ title: 'Apps', rows: surfaces })
  }

  const recent = historyRows(trimmed, history, 4)
  if (recent.length) groups.push({ title: 'History', rows: recent })

  if (!url) {
    groups.push({
      title: '',
      rows: [
        {
          id: 'web-search',
          label: `Search the web for “${trimmed}”`,
          sub: 'DuckDuckGo',
          icon: 'search',
          navigate: trimmed,
        },
      ],
    })
  }

  return groups
}
