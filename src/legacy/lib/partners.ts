/* Partners come from one markdown file each in public/data/partners/. Vite
   reads every file at build time, so a new .md shows up with no list to edit. */

const FILES = import.meta.glob('../../../public/data/partners/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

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

function idFromPath(path: string) {
  const file = path.split('/').pop() ?? path
  return file.replace(/\.md$/i, '')
}

function hostOf(href: string) {
  try {
    return new URL(href).hostname.replace(/^www\./, '')
  } catch {
    return href
  }
}

/* A pasted Discord message: `# name` is the title, `## heading` starts a
   group, `- ` lines are the items in it, and the other lines are the blurb.
   Links anywhere are lifted out of the text. */
function parsePartner(path: string, text: string): Partner {
  const id = idFromPath(path)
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
  let discord: string | null = null

  for (const match of all.matchAll(URL_RE)) {
    const href = match[0].replace(/[.,;:!?]+$/, '')
    if (BARE_DISCORD_RE.test(href)) {
      if (!discord) discord = href
    } else if (!links.includes(href)) {
      links.push(href)
    }
  }

  if (!discord) {
    const bare = all.match(BARE_DISCORD_RE)
    if (bare) discord = `https://${bare[0]}`
  }

  return {
    id,
    name: name.join(' ') || id,
    blurb: prose.filter((line) => !isOnlyLink(line)).join(' '),
    sections: sections.filter((entry) => entry.items.length > 0),
    markdown: text,
    discord,
    links,
  }
}

function isOnlyLink(line: string) {
  const rest = line.replace(URL_RE, '').replace(BARE_DISCORD_RE, '').trim()
  return rest.length === 0
}

export function loadPartners(): Partner[] {
  return Object.entries(FILES)
    .map(([path, text]) => parsePartner(path, text))
    .filter((partner) => partner.name.length > 0)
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
