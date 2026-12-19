import type { HistoryEntry } from '@/lib/history'
import { resolveUrl } from '@/lib/pluto-routes'
import { buildCommandGroups, commandListRows } from './smart-commands'
import { matchScore, normalize } from './smart-score'

export type RowIcon =
  | 'app'
  | 'clock'
  | 'command'
  | 'game'
  | 'link'
  | 'music'
  | 'play'
  | 'radio'
  | 'search'
  | 'sound'
  | 'trend'

export type SmartRow = {
  id: string
  label: string
  sub?: string
  icon: RowIcon
  image?: string
  imageFit?: 'cover' | 'contain'
  navigate?: string
  complete?: string
  run?: () => boolean | void | Promise<boolean | void>
}

export type SmartGroup = { title: string; rows: SmartRow[] }

type PlutoApp = {
  id: string
  title: string
  sub: string
  aliases: string[]
}

const PLUTO_APPS: PlutoApp[] = [
  {
    id: 'games',
    title: 'Games',
    sub: 'Play hundreds of browser games instantly',
    aliases: ['game', 'browser games', 'arcade', 'games'],
  },
  {
    id: 'specialty',
    title: 'Specialty Games',
    sub: 'Games that do not belong in the main catalog',
    aliases: ['specialty', 'special games', 'extra games', 'specialty games'],
  },
  {
    id: 'playables',
    title: 'Playables',
    sub: 'Small, instant things to play',
    aliases: ['playable', 'mini games', 'instant games', 'party games'],
  },
  {
    id: 'ai',
    title: 'AI',
    sub: 'Chat with Stelena AI',
    aliases: ['artificial intelligence', 'stelena', 'chatbot', 'assistant', 'ask ai'],
  },
  {
    id: 'media',
    title: 'Media',
    sub: 'Movies, TV and anime',
    aliases: ['movies', 'movie', 'tv', 'tv shows', 'television', 'anime', 'films', 'film', 'watch'],
  },
  {
    id: 'vms',
    title: 'VMs',
    sub: 'Remote virtual machines',
    aliases: ['vm', 'virtual machine', 'virtual machines', 'remote desktop'],
  },
  {
    id: 'cloud-gaming',
    title: 'Cloud Gaming',
    sub: 'Stream games from the CGAPI regions',
    aliases: ['cloud', 'cloud games', 'stream games', 'cg', 'cgapi'],
  },
  {
    id: 'radio',
    title: 'Radio',
    sub: 'Always-on music stations',
    aliases: ['stations', 'radio stations', 'live radio', 'fm'],
  },
  {
    id: 'music',
    title: 'Music',
    sub: 'The shelf for everything that plays',
    aliases: ['songs', 'song', 'tracks', 'playlists', 'playlist', 'albums', 'artists', 'listen'],
  },
  {
    id: 'sounds',
    title: 'Sounds',
    sub: 'A soundboard of instant one-shots',
    aliases: ['soundboard', 'sound', 'sound effects', 'sfx', 'instant sounds'],
  },
  {
    id: 'chat',
    title: 'Chat',
    sub: 'Encrypted one-to-one messages',
    aliases: ['messages', 'message', 'dm', 'dms', 'pchat', 'encrypted chat', 'direct messages', 'inbox'],
  },
  {
    id: 'members',
    title: 'Members',
    sub: 'Friends, requests and profiles',
    aliases: ['friends', 'friend', 'people', 'profiles', 'contacts'],
  },
  {
    id: 'phone',
    title: 'Phone',
    sub: 'Make and manage voice calls',
    aliases: ['call', 'calls', 'voice', 'voice call', 'voice calls', 'dial'],
  },
  {
    id: 'clips',
    title: 'Clips',
    sub: 'View and manage your saved clips',
    aliases: ['clip', 'saved clips', 'recordings'],
  },
  {
    id: 'drive',
    title: 'Drive',
    sub: 'Drive, clips, AI media and chat files in one place',
    aliases: ['files', 'file storage', 'cloud storage', 'folders', 'upload files'],
  },
  {
    id: 'ptransfer',
    title: 'pTransfer',
    sub: 'Send files to devices and members',
    aliases: ['transfer', 'file transfer', 'send file', 'share file', 'pt'],
  },
  {
    id: 'partners',
    title: 'Partners',
    sub: 'People and projects that back Plutonium',
    aliases: ['partner', 'sponsors', 'affiliates'],
  },
  {
    id: 'settings',
    title: 'Settings',
    sub: 'Account, servers, privacy and more',
    aliases: ['preferences', 'options', 'config', 'account', 'proxy', 'extensions', 'eco', 'cloaking'],
  },
]

const SUGGEST_FETCH = 8
const SUGGEST_SHOW = 5
const HISTORY_LIMIT = 5
const EMPTY_RECENT_LIMIT = 5
const APP_LIMIT = 5

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/* -------------------------------------------------------------- history */

type HistoryBucket = {
  href: string
  host: string
  title: string
  searchText: string
  count: number
  lastAt: number
}

function decodeHref(href: string) {
  try {
    return decodeURIComponent(href.replace(/\+/g, ' '))
  } catch {
    return href
  }
}

function collectHistory(history: HistoryEntry[]): HistoryBucket[] {
  const buckets = new Map<string, HistoryBucket>()
  for (const entry of history) {
    if (!entry?.href) continue
    const existing = buckets.get(entry.href)
    if (existing) {
      existing.count += 1
      if (entry.ts > existing.lastAt) {
        existing.lastAt = entry.ts
        if (entry.title) existing.title = entry.title
      }
      continue
    }
    const host = hostOf(entry.href)
    buckets.set(entry.href, {
      href: entry.href,
      host,
      title: entry.title || host,
      searchText: decodeHref(entry.href),
      count: 1,
      lastAt: entry.ts || 0,
    })
  }
  return [...buckets.values()]
}

function recencyBoost(ts: number) {
  const ageDays = Math.max(0, (Date.now() - ts) / 86_400_000)
  return 12 * Math.exp(-ageDays / 7)
}

function recentScore(bucket: HistoryBucket) {
  return recencyBoost(bucket.lastAt) + Math.log2(1 + bucket.count) * 3
}

function historyMatchScore(bucket: HistoryBucket, query: string) {
  const score = Math.max(
    matchScore(bucket.title, query, false),
    matchScore(bucket.searchText, query, false) * 0.8,
  )
  if (!score) return 0
  return score + recencyBoost(bucket.lastAt) + Math.log2(1 + bucket.count) * 3
}

function rankHistory(history: HistoryEntry[], query: string) {
  return collectHistory(history)
    .map((bucket) => ({ bucket, score: historyMatchScore(bucket, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.bucket.lastAt - a.bucket.lastAt)
}

function historyRow(bucket: HistoryBucket): SmartRow {
  return {
    id: `history-${bucket.href}`,
    label: bucket.title,
    sub: bucket.count > 1 ? `${bucket.host} · ${bucket.count} visits` : bucket.host,
    icon: 'clock',
    navigate: bucket.href,
  }
}

function recentHistory(history: HistoryEntry[]) {
  return collectHistory(history)
    .sort((a, b) => recentScore(b) - recentScore(a) || b.lastAt - a.lastAt)
    .slice(0, EMPTY_RECENT_LIMIT)
}

/* ----------------------------------------------------------------- apps */

function appMatchScore(app: PlutoApp, query: string) {
  let best = matchScore(app.title, query, true)
  for (const alias of app.aliases) {
    best = Math.max(best, matchScore(alias, query, true) * 0.93)
  }
  return best
}

function rankApps(query: string) {
  return PLUTO_APPS.map((app) => ({ app, score: appMatchScore(app, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.app.title.localeCompare(b.app.title))
}

function appRow(app: PlutoApp): SmartRow {
  return {
    id: `app-${app.id}`,
    label: app.title,
    sub: app.sub,
    icon: 'app',
    navigate: `pluto://${app.id}`,
  }
}

/* ------------------------------------------------------------------ URL */

export function detectUrl(input: string): { url: string; host: string } | null {
  const raw = input.trim()
  if (!raw || /\s/.test(raw)) return null

  if (/^pluto:\/\//i.test(raw)) {
    const route = resolveUrl(raw)
    return route ? { url: route.url, host: 'Plutonium' } : null
  }

  if (/^about:/i.test(raw)) return { url: raw, host: 'about' }

  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw)
      if (!parsed.hostname) return null
      return { url: raw, host: parsed.hostname.replace(/^www\./, '') }
    } catch {
      return null
    }
  }

  const local = /^(localhost|\[::1\]|(?:\d{1,3}\.){3}\d{1,3})(?::\d{1,5})?(?:[/?#].*)?$/i.exec(raw)
  if (local) {
    if (/^\d/.test(local[1])) {
      const octets = local[1].split('.').map(Number)
      if (octets.some((part) => part > 255)) return null
    }
    try {
      const parsed = new URL(`http://${raw}`)
      return { url: `http://${raw}`, host: parsed.host.replace(/^www\./, '') }
    } catch {
      return null
    }
  }

  if (!/^[a-z0-9]/i.test(raw)) return null
  const domain =
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?::\d{1,5})?(?:[/?#]\S*)?$/i
  if (!domain.test(raw)) return null

  const hostPart = raw.split(/[/?#]/, 1)[0]
  const hostname = hostPart.split(':')[0]
  const tld = hostname.slice(hostname.lastIndexOf('.') + 1)
  if (!/^[a-z]{2,}$/i.test(tld)) return null

  try {
    const parsed = new URL(`https://${raw}`)
    if (!parsed.hostname.includes('.')) return null
    return { url: `https://${raw}`, host: parsed.hostname.replace(/^www\./, '') }
  } catch {
    return null
  }
}

function urlRow(raw: string, url: { url: string; host: string }): SmartRow {
  const lower = raw.toLowerCase()
  const sameAsHost = lower === url.host.toLowerCase() || lower === `www.${url.host.toLowerCase()}`
  return {
    id: 'open-url',
    label: `Open ${raw}`,
    sub: /^pluto:\/\//i.test(raw) ? 'Plutonium link' : sameAsHost ? 'Web address' : url.host,
    icon: 'link',
    navigate: url.url,
  }
}

/* -------------------------------------------------------------- results */

function buildEmptyGroups(history: HistoryEntry[]): SmartGroup[] {
  const groups: SmartGroup[] = []
  const recent = recentHistory(history)
  if (recent.length) groups.push({ title: 'Recent', rows: recent.map(historyRow) })
  groups.push({ title: 'Commands', rows: commandListRows() })
  return groups
}

export type CommandResults = { query: string; groups: SmartGroup[] }

export function buildGroups(
  query: string,
  history: HistoryEntry[],
  commandResults?: CommandResults | null,
): SmartGroup[] {
  const trimmed = query.trim()

  if (!trimmed) return buildEmptyGroups(history)
  if (trimmed.startsWith('/')) {
    return buildCommandGroups(trimmed, commandResults?.query === trimmed ? commandResults.groups : undefined)
  }

  const url = detectUrl(trimmed)
  const appMatches = url ? [] : rankApps(trimmed)
  const historyMatches = rankHistory(history, trimmed)

  let topRow: SmartRow | null = null
  let topAppId = ''
  let topHistoryHref = ''

  if (url) {
    topRow = urlRow(trimmed, url)
  } else {
    const topApp = appMatches[0]
    const topHistory = historyMatches[0]
    if (topApp && (!topHistory || topApp.score >= topHistory.score)) {
      topRow = appRow(topApp.app)
      topAppId = topApp.app.id
    } else if (topHistory) {
      topRow = historyRow(topHistory.bucket)
      topHistoryHref = topHistory.bucket.href
    }
  }

  const groups: SmartGroup[] = []
  if (topRow) groups.push({ title: 'Top result', rows: [topRow] })

  const appRows = appMatches
    .filter((entry) => entry.app.id !== topAppId)
    .slice(0, APP_LIMIT)
    .map((entry) => appRow(entry.app))
  if (appRows.length) groups.push({ title: 'Apps', rows: appRows })

  const historyRows = historyMatches
    .filter((entry) => entry.bucket.href !== topHistoryHref)
    .slice(0, HISTORY_LIMIT)
    .map((entry) => historyRow(entry.bucket))
  if (historyRows.length) groups.push({ title: 'History', rows: historyRows })

  if (!url) {
    groups.push({
      title: '',
      rows: [
        {
          id: 'web-search',
          label: `Search the web for “${trimmed}”`,
          icon: 'search',
          navigate: trimmed,
        },
      ],
    })
  }

  return groups
}

/* ---------------------------------------------------------------- web */

export async function fetchSuggestions(query: string, signal: AbortSignal): Promise<string[]> {
  const url =
    'https://en.wikipedia.org/w/api.php?action=opensearch&format=json&origin=*&limit=' +
    SUGGEST_FETCH +
    '&search=' +
    encodeURIComponent(query)

  try {
    const response = await fetch(url, { signal })
    if (!response.ok) return []
    const data = (await response.json()) as [string, string[]]
    return Array.isArray(data?.[1]) ? data[1] : []
  } catch {
    return []
  }
}

export function suggestionRows(query: string, suggestions: string[]): SmartRow[] {
  const lower = normalize(query)
  const seen = new Set<string>()
  const rows: SmartRow[] = []

  for (const suggestion of suggestions) {
    if (!suggestion) continue
    const key = normalize(suggestion)
    if (!key || key === lower || seen.has(key)) continue
    seen.add(key)
    rows.push({
      id: `suggestion-${key}`,
      label: suggestion,
      sub: 'Web search',
      icon: 'trend',
      navigate: suggestion,
    })
    if (rows.length >= SUGGEST_SHOW) break
  }

  return rows
}
