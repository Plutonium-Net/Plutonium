/* Client for the Check URL feature. Calls the Plutonium API Worker, which
   proxies the TGLSC LTSLink API and keeps the TGLSC token on the server. */

export type FilterInfo = { key: string; name: string; emoji: string }

export type BlockerResult = {
  filter: string
  name: string
  emoji: string
  category: string
  blocked: boolean
  responseTime: number | null
  error: string
}

export type CheckUsage = { weeklyUsed: number | null; weeklyLimit: number | null }

export type CheckResult = {
  url: string
  results: BlockerResult[]
  usage: CheckUsage | null
}

const API_BASE = (
  (import.meta.env.VITE_CHECK_URL_API as string | undefined)?.trim() || 'https://api.plutoniumnet.work/checkurl'
).replace(/\/+$/, '')

const ERROR_TEXT: Record<string, string> = {
  NO_TOKEN_CONFIGURED: 'The Check URL service has no TGLSC API token yet. Set TGLSC_TOKEN on the API server.',
  MISSING_TOKEN: 'The Check URL service has no TGLSC API token yet.',
  INVALID_TOKEN: 'The TGLSC API token is not valid.',
  TOKEN_DISABLED: 'The TGLSC API token is disabled.',
  NO_ACCOUNT: 'The TGLSC API token is not linked to an account.',
  WEEKLY_LIMIT: 'The weekly scan limit is used up. It resets on Monday at 00:00 UTC.',
  UNKNOWN_FILTER: 'That filter is not known.',
  MISSING_URL: 'Enter a URL to check.',
  URL_TOO_LONG: 'That URL is too long.',
  INVALID_TLD: 'That address does not use a known domain ending.',
  CHECK_FAILED: 'A scanner failed to check this URL. Try again.',
  UPSTREAM_TIMEOUT: 'The scanner did not answer in time. Try again.',
  UPSTREAM_ERROR: 'The scanner cannot be reached right now.',
  BAD_UPSTREAM: 'The scanner sent an answer this page cannot read.',
  NETWORK: 'Cannot reach the Check URL service. Check your connection.',
}

export class CheckUrlError extends Error {
  code: string
  constructor(message: string, code = '') {
    super(message)
    this.name = 'CheckUrlError'
    this.code = code
  }
}

function errorText(code: string, serverMessage: string, status: number) {
  if (ERROR_TEXT[code]) return ERROR_TEXT[code]
  if (status === 429) return 'Too many checks at once. Wait a few seconds and try again.'
  if (serverMessage) return serverMessage
  return `The check failed (${status}).`
}

/* Names and icons for every TGLSC filter, including the ones the public
   /filters endpoint leaves out. The API list, when it has an entry, wins. */
const FALLBACK_FILTERS: [string, string, string][] = [
  ['fortiguard', 'FortiGuard', '🛡️'],
  ['lightspeed', 'Lightspeed', '🚦'],
  ['paloalto', 'Palo Alto', '🪵'],
  ['blocksiweb', 'Blocksi Web', '🧱'],
  ['blocksiai', 'Blocksi AI', '🤖'],
  ['linewize', 'Linewize', '🍋‍🟩'],
  ['cisco', 'Cisco Umbrella', '☂️'],
  ['securly', 'Securly', '⚛️'],
  ['goguardian', 'GoGuardian', '🔒'],
  ['lanschool', 'LanSchool', '🏫'],
  ['contentkeeper', 'ContentKeeper', '🧹'],
  ['studentkeeper', 'StudentKeeper', '🎓'],
  ['aristotle', 'AristotleK12', '🥏'],
  ['senso', 'Senso Cloud', '🌳'],
  ['deledao', 'Deledao', '😈'],
  ['iboss', 'iBoss', '💼'],
  ['barracuda', 'Barracuda', '🦞'],
  ['dnsfilter', 'DNSFilter', '📡'],
  ['qustodio', 'Qustodio', '🪼'],
  ['sophos', 'Sophos', '🐳'],
  ['zscaler', 'Zscaler', '☁️'],
  ['gaggle', 'Gaggle', '🦆'],
  ['smoothwall', 'Smoothwall', '💤'],
  ['hapara', 'Hapara', '🧩'],
  ['cloudflarefamily', 'Cloudflare (Family)', '🏡'],
  ['cloudflaresecurity', 'Cloudflare (Security)', '🔑'],
  ['quad9', 'Quad9', '🔷'],
  ['trellix', 'Trellix', '🛸'],
  ['controld', 'Control D', '🔌'],
  ['drewcotechhorizon', 'DrewcoTech Horizon', '🛰️'],
  ['symantec', 'Symantec', '🌀'],
  ['ciracs', 'CIRA CS', '🍁'],
  ['safesurfer', 'SafeSurfer', '🏄'],
  ['stevenblack', 'StevenBlack', '🖥️'],
  ['1hosts', '1Hosts', '📂'],
  ['mvps', 'MVPS', '🎯'],
  ['adaway', 'AdAway', '🚫'],
  ['notracking', 'NoTracking', '🔍'],
  ['goodbyeads', 'GoodbyeAds', '💣'],
  ['abusech', 'Abuse.ch', '⚠️'],
  ['phishingarmy', 'Phishing Army', '🎖️'],
  ['sucuri', 'Sucuri', '🔬'],
  ['eset', 'ESET', '🪸'],
]

const BUILTIN_FILTERS: Record<string, FilterInfo> = Object.fromEntries(
  FALLBACK_FILTERS.map(([key, name, emoji]) => [key, { key, name, emoji }]),
)

let filterCache: Record<string, FilterInfo> | null = null

export async function loadFilters(): Promise<Record<string, FilterInfo>> {
  if (filterCache) return filterCache
  const map: Record<string, FilterInfo> = { ...BUILTIN_FILTERS }
  try {
    const res = await fetch(`${API_BASE}/filters`, { headers: { Accept: 'application/json' } })
    if (!res.ok) return map
    const data = (await res.json()) as { filters?: unknown }
    const list = Array.isArray(data?.filters) ? data.filters : []
    for (const entry of list) {
      const item = entry as Record<string, unknown>
      const key = textOf(item?.key)
      if (!key) continue
      const fallback = BUILTIN_FILTERS[key]
      map[key] = {
        key,
        name: textOf(item?.name) || fallback?.name || key,
        emoji: textOf(item?.emoji) || fallback?.emoji || '',
      }
    }
    filterCache = map
    return map
  } catch {
    return map
  }
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join(', ')
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    return textOf(obj.name ?? obj.category ?? obj.label ?? '')
  }
  return ''
}

function numberOrNull(value: unknown): number | null {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? number : null
}

function isBlocked(src: Record<string, unknown>) {
  const blocked = src.blocked
  if (typeof blocked === 'boolean') return blocked
  if (typeof blocked === 'number') return blocked !== 0
  if (typeof blocked === 'string') {
    const text = blocked.trim().toLowerCase()
    if (['true', 'blocked', 'yes', '1', 'deny', 'denied'].includes(text)) return true
    if (['false', 'allowed', 'ok', 'no', '0', 'allow'].includes(text)) return false
  }
  if (typeof src.allowed === 'boolean') return !src.allowed
  if (typeof src.status === 'string') {
    const text = src.status.trim().toLowerCase()
    return text === 'blocked' || text === 'denied'
  }
  return false
}

function normalizeItem(key: string, raw: unknown, filters: Record<string, FilterInfo>): BlockerResult {
  const outer = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const inner =
    outer.result && typeof outer.result === 'object' ? (outer.result as Record<string, unknown>) : {}
  const src: Record<string, unknown> = { ...outer, ...inner }

  const filter = textOf(outer.filter ?? outer.key ?? inner.filter ?? key)
  const meta = filters[filter] ?? BUILTIN_FILTERS[filter]
  const name = textOf(outer.name ?? src.name)
  const emoji = textOf(outer.emoji ?? src.emoji)
  const failed = typeof src.error === 'string' ? src.error : ''
  const timeRaw = src.responseTime ?? src.response_time ?? src.latency ?? src.timeMs ?? src.ms

  return {
    filter,
    name: name || meta?.name || filter,
    emoji: emoji || meta?.emoji || '',
    category: textOf(src.category ?? src.categories ?? src.group) || 'Unknown',
    blocked: !failed && isBlocked(src),
    responseTime: numberOrNull(timeRaw),
    error: failed,
  }
}

export async function checkUrl(input: string, filters: Record<string, FilterInfo> = {}): Promise<CheckResult> {
  const target = input.trim()
  if (!target) throw new CheckUrlError(ERROR_TEXT.MISSING_URL, 'MISSING_URL')

  let res: Response
  try {
    res = await fetch(`${API_BASE}/check?url=${encodeURIComponent(target)}`, {
      headers: { Accept: 'application/json' },
    })
  } catch {
    throw new CheckUrlError(ERROR_TEXT.NETWORK, 'NETWORK')
  }

  let data: Record<string, unknown> | null = null
  try {
    data = (await res.json()) as Record<string, unknown>
  } catch {
    data = null
  }

  if (!res.ok || data?.success === false) {
    const code = typeof data?.code === 'string' ? data.code : ''
    const serverMessage = typeof data?.error === 'string' ? data.error : ''
    throw new CheckUrlError(errorText(code, serverMessage, res.status), code || `HTTP_${res.status}`)
  }

  const raw = data?.results
  let entries: [string, unknown][] = []
  if (Array.isArray(raw)) {
    entries = raw.map((item, index) => {
      const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
      return [textOf(record.filter ?? record.key ?? index), item]
    })
  } else if (raw && typeof raw === 'object') {
    entries = Object.entries(raw as Record<string, unknown>)
  }

  const results = entries
    .map(([key, item]) => normalizeItem(key, item, filters))
    .sort((a, b) => Number(a.blocked) - Number(b.blocked) || a.name.localeCompare(b.name))

  const usageRaw = data?.usage
  const usage =
    usageRaw && typeof usageRaw === 'object'
      ? {
          weeklyUsed: numberOrNull((usageRaw as Record<string, unknown>).weeklyUsed ?? (usageRaw as Record<string, unknown>).weekly_used),
          weeklyLimit: numberOrNull((usageRaw as Record<string, unknown>).weeklyLimit ?? (usageRaw as Record<string, unknown>).weekly_limit),
        }
      : null

  return { url: textOf(data?.url) || target, results, usage }
}
