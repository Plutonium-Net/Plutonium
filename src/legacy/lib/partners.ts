/* Partners on the website come from Stelena: the bot reads the forum channel
   named by PARTNERS_FORUM_CHANNEL_ID and serves one entry per forum post at
   GET /partners. Point this at a local bot with VITE_STELENA_API, for example
   VITE_STELENA_API=http://127.0.0.1:3000. */

export type PartnerSection = {
  title: string
  items: string[]
}

export type Partner = {
  id: string
  name: string
  blurb: string
  sections: PartnerSection[]
  /** The full Markdown source, rendered on the page as is. */
  markdown: string
  discord: string | null
  links: string[]
}

const URL_RE = /https?:\/\/[^\s<>()]+/gi
const BARE_DISCORD_RE = /(?:discord\.gg|discord(?:app)?\.com\/invite)\/[A-Za-z0-9-]+/i

function hostOf(href: string) {
  try {
    return new URL(href).hostname.replace(/^www\./, '')
  } catch {
    return href
  }
}

/* `# name` is the title, `## heading` starts a group, `- ` lines are the items
   in it, and the other lines are the blurb. Links anywhere are lifted out of
   the text. */
function parseAd(text: string) {
  const name: string[] = []
  const prose: string[] = []
  const sections: PartnerSection[] = []
  let section: PartnerSection | null = null

  const openSection = (title: string) => {
    if (section && section.items.length === 0 && !section.title) {
      section.title = title
      return
    }
    section = { title, items: [] }
    sections.push(section)
  }

  for (const rawLine of text.replace(/\r/g, '').split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    if (!name.length && /^#\s+/.test(line)) {
      name.push(line.replace(/^#\s+/, '').trim())
      continue
    }
    if (/^#{2,6}\s+/.test(line)) {
      openSection(line.replace(/^#{2,6}\s+/, '').trim())
      continue
    }
    if (/^[-*]\s+/.test(line)) {
      if (!section) openSection('')
      section!.items.push(line.replace(/^[-*]\s+/, '').trim())
      continue
    }
    prose.push(line)
  }

  const all = [name.join(' '), ...prose, ...sections.flatMap((entry) => [entry.title, ...entry.items])].join('\n')
  const links: string[] = []
  const seen = new Set<string>()
  let discord: string | null = null

  for (const match of all.matchAll(URL_RE)) {
    const href = match[0].replace(/[.,;:!?*_~`]+$/, '')
    if (BARE_DISCORD_RE.test(href)) {
      if (!discord) discord = href
    } else {
      const key = href.replace(/\/+$/, '')
      if (!seen.has(key)) {
        seen.add(key)
        links.push(href)
      }
    }
  }

  if (!discord) {
    const bare = all.match(BARE_DISCORD_RE)
    if (bare) discord = `https://${bare[0]}`
  }

  return {
    name: name.join(' '),
    blurb: prose.filter((line) => !isOnlyLink(line)).join(' '),
    sections: sections.filter((entry) => entry.items.length > 0),
    links,
    discord,
  }
}

function isOnlyLink(line: string) {
  const rest = line.replace(URL_RE, '').replace(BARE_DISCORD_RE, '').trim()
  return rest.length === 0
}

/* Discord thread titles are plain text, but people type Markdown in them.
   Drop the markers so a title like `**S.V YARD**` shows as `S.V YARD`. */
export function partnerName(raw: string): string {
  return raw
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim()
}

/* Discord Markdown on top of what marked supports: `-#` is subtext, and an
   @everyone ping means nothing on a web page. */
export function partnerMarkdown(source: string): string {
  return source
    .replace(/\r/g, '')
    .replace(/^[ \t]*@(everyone|here)[ \t]*$/gim, '')
    .replace(/@(everyone|here)\b/gi, '')
    .replace(/^[ \t]*-#[ \t]+(.+)$/gm, '<small>$1</small>')
    .trim()
}

const STELENA_API = ((import.meta.env.VITE_STELENA_API as string | undefined)?.trim() || 'https://stelena.plutoniumnet.work').replace(/\/+$/, '')
const PARTNERS_URL = `${STELENA_API}/partners`

type RemotePartner = {
  id?: string
  name?: string
  markdown?: string
  discord?: string | null
  links?: string[]
}

function fromRemote(entry: RemotePartner, index: number): Partner | null {
  const markdown = typeof entry.markdown === 'string' ? entry.markdown : ''
  const id = typeof entry.id === 'string' && entry.id ? entry.id : `partner-${index + 1}`
  const parsed = parseAd(markdown)
  const rawName = typeof entry.name === 'string' ? partnerName(entry.name) : ''
  const name = rawName || partnerName(parsed.name) || id
  if (!markdown && !name) return null
  const remoteLinks = Array.isArray(entry.links)
    ? entry.links
        .filter((href): href is string => typeof href === 'string' && href.length > 0)
        .map((href) => href.replace(/[.,;:!?*_~`]+$/, ''))
        .filter((href) => !BARE_DISCORD_RE.test(href))
    : []
  const links: string[] = []
  const seen = new Set<string>()
  for (const href of remoteLinks.length > 0 ? remoteLinks : parsed.links) {
    const key = href.replace(/\/+$/, '')
    if (seen.has(key)) continue
    seen.add(key)
    links.push(href)
  }
  return {
    id,
    name,
    blurb: parsed.blurb,
    sections: parsed.sections,
    markdown,
    discord: (typeof entry.discord === 'string' && entry.discord) || parsed.discord,
    links,
  }
}

/* The live partner list from Stelena. There is no local copy: if the bot does
   not answer, the page shows an error. */
export async function fetchPartners(): Promise<Partner[]> {
  const response = await fetch(PARTNERS_URL, { headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(`Stelena answered HTTP ${response.status}`)
  const data = (await response.json()) as { ok?: boolean; partners?: RemotePartner[] }
  if (!data?.ok || !Array.isArray(data.partners)) throw new Error('Stelena sent a bad partner list')
  return data.partners
    .map((entry, index) => fromRemote(entry, index))
    .filter((partner): partner is Partner => partner !== null)
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function linkLabel(href: string) {
  return hostOf(href)
}

/* The live invite details: server name, picture, and member counts. */
export type DiscordInvite = {
  code: string
  name: string | null
  icon: string | null
  members: number | null
  online: number | null
}

type InviteJson = {
  guild?: { id?: string; name?: string; icon?: string | null }
  approximate_member_count?: number
  approximate_presence_count?: number
}

const INVITE_CODE_RE = /(?:discord\.gg|discord(?:app)?\.com\/invite)\/([A-Za-z0-9-]+)/i
const INVITE_API = 'https://discord.com/api/v10/invites'

const inviteCache = new Map<string, Promise<DiscordInvite | null>>()

function inviteCode(href: string) {
  return href.match(INVITE_CODE_RE)?.[1] ?? null
}

function toInvite(data: InviteJson, code: string): DiscordInvite {
  const guild = data.guild
  const icon =
    guild?.id && guild.icon
      ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${guild.icon.startsWith('a_') ? 'gif' : 'png'}?size=160`
      : null

  return {
    code,
    name: guild?.name ?? null,
    icon,
    members: typeof data.approximate_member_count === 'number' ? data.approximate_member_count : null,
    online: typeof data.approximate_presence_count === 'number' ? data.approximate_presence_count : null,
  }
}

export function loadInvite(href: string | null): Promise<DiscordInvite | null> {
  const code = href ? inviteCode(href) : null
  if (!code) return Promise.resolve(null)

  const cached = inviteCache.get(code)
  if (cached) return cached

  const job = fetch(`${INVITE_API}/${code}?with_counts=true&with_expiration=true`, {
    headers: { Accept: 'application/json' },
  })
    .then((response) => (response.ok ? (response.json() as Promise<InviteJson>) : null))
    .then((data) => (data ? toInvite(data, code) : null))
    .catch(() => null)

  inviteCache.set(code, job)
  return job
}
