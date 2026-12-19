import type { InstantSound } from '@/lib/sounds/api'
import { loadInstants } from '@/lib/sounds/api'
import { imageUrl, loadGames, searchGames } from '@/lib/games'
import { artUrl, browseMusic, searchMusic, trackKey, type MusicTrack } from '@/lib/music/api'
import { playQueue } from '@/lib/music/player'
import { DEFAULT_SERVER_ID, RAPI_SERVERS, loadCatalogue, serverById, type RadioChannel } from '@/lib/radio/api'
import { playChannel } from '@/lib/radio/player'
import { PLAYABLES_META } from '@/lib/playables/catalog'
import { SPECIALTY_GAMES } from '@/lib/specialty-games'
import { matchScore, normalize } from './smart-score'
import type { RowIcon, SmartGroup, SmartRow } from './smart-search'

type CommandDef = {
  name: string
  usage: string
  sub: string
  aliases?: string[]
}

const COMMAND_DEFS: CommandDef[] = [
  {
    name: '/specialty',
    usage: '/specialty [game]',
    sub: 'Open Specialty Games or launch a game',
    aliases: ['/special'],
  },
  {
    name: '/playables',
    usage: '/playables [game]',
    sub: 'Play Chess, Checkers, Connect 4 and more',
    aliases: ['/play', '/playable'],
  },
  {
    name: '/games',
    usage: '/games <query>',
    sub: 'Search browser games and play one',
    aliases: ['/g', '/game'],
  },
  {
    name: '/music',
    usage: '/music [song or artist]',
    sub: 'Search music and play tracks',
    aliases: ['/song', '/songs'],
  },
  {
    name: '/radio',
    usage: '/radio [station or genre]',
    sub: 'Search radio stations and play one',
    aliases: ['/stations', '/station'],
  },
  {
    name: '/sounds',
    usage: '/sounds <name>',
    sub: 'Search sounds and play one',
    aliases: ['/sound', '/sfx'],
  },
  {
    name: '/watch',
    usage: '/watch [movies|tv|anime] <title>',
    sub: 'Find something to watch',
  },
  {
    name: '/vm',
    usage: '/vm start',
    sub: 'Start a virtual machine',
  },
  {
    name: '/ai',
    usage: '/ai <prompt>',
    sub: 'Start an AI chat with Stelena',
    aliases: ['/ask'],
  },
  {
    name: '/clips',
    usage: '/clips [query]',
    sub: 'Open your clips',
    aliases: ['/clip'],
  },
  {
    name: '/drive',
    usage: '/drive [query]',
    sub: 'Open Drive and search your files',
    aliases: ['/files', '/cloud-drive'],
  },
  {
    name: '/settings',
    usage: '/settings [section]',
    sub: 'Open a settings section',
    aliases: ['/set'],
  },
  {
    name: '/chat',
    usage: '/chat',
    sub: 'Open encrypted chat',
    aliases: ['/messages'],
  },
  {
    name: '/members',
    usage: '/members',
    sub: 'Open Members',
    aliases: ['/friends'],
  },
  {
    name: '/phone',
    usage: '/phone',
    sub: 'Open Phone',
    aliases: ['/calls'],
  },
  {
    name: '/transfer',
    usage: '/transfer',
    sub: 'Open pTransfer',
    aliases: ['/ptransfer'],
  },
  {
    name: '/cloud',
    usage: '/cloud [query]',
    sub: 'Search Cloud Gaming',
    aliases: ['/cloud-gaming'],
  },
  {
    name: '/partners',
    usage: '/partners',
    sub: 'Open Partners',
  },
]

const SETTINGS_SECTIONS = [
  { id: 'account', label: 'Account' },
  { id: 'server', label: 'Global server config' },
  { id: 'proxy', label: 'Proxy engine' },
  { id: 'extensions', label: 'Extensions' },
  { id: 'eco', label: 'Eco mode' },
  { id: 'ads', label: 'Ads' },
  { id: 'cloaking', label: 'Cloaking' },
  { id: 'credits', label: 'Credits' },
  { id: 'legal', label: 'Legal' },
  { id: 'feedback', label: 'Feedback' },
]

const WATCH_KINDS = ['movies', 'anime', 'tv']

function parseCommand(query: string) {
  const match = /^\/(\S*)(?:\s+([\s\S]*))?$/.exec(query.trim())
  const token = '/' + (match?.[1] ?? '').toLowerCase()
  const args = (match?.[2] ?? '').trim()
  const def = COMMAND_DEFS.find(
    (command) => command.name === token || (command.aliases ?? []).some((alias) => alias === token),
  )
  return { token, args, def }
}

function isFetchable(name: string, args: string) {
  if (name === '/music' || name === '/radio') return true
  if ((name === '/games' || name === '/sounds') && args.trim().length > 0) return true
  return false
}

export function commandNeedsFetch(query: string) {
  const { args, def } = parseCommand(query)
  return Boolean(def && isFetchable(def.name, args))
}

function commandDefRow(def: CommandDef): SmartRow {
  return {
    id: `command-${def.name.slice(1)}`,
    label: def.usage,
    sub: def.sub,
    icon: 'command',
    complete: `${def.name} `,
  }
}

export function commandListRows() {
  return COMMAND_DEFS.map(commandDefRow)
}

function matchingCommands(token: string) {
  if (token === '/') return COMMAND_DEFS
  const ranked = COMMAND_DEFS.map((def, index) => {
    const score = Math.max(
      matchScore(def.name, token, true),
      ...(def.aliases ?? []).map((alias) => matchScore(alias, token, true)),
    )
    return { def, index, score }
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)

  return ranked.length ? ranked.map((entry) => entry.def) : COMMAND_DEFS
}

function rankItems<T>(items: T[], query: string, fields: (item: T) => string[]) {
  if (!query.trim()) return items
  return items
    .map((item, index) => {
      const score = fields(item).reduce(
        (best, field) => Math.max(best, matchScore(field, query, true)),
        0,
      )
      return { item, index, score }
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item)
}

/* ------------------------------------------------------------- music */

function musicRow(track: MusicTrack, queue: MusicTrack[], index: number): SmartRow {
  return {
    id: `music-${trackKey(track)}`,
    label: track.title,
    sub: `Play · ${track.artist || 'Music track'}`,
    icon: 'music',
    image: artUrl(track.artwork) ?? undefined,
    run: () => {
      playQueue(queue, index)
      return true
    },
  }
}

async function fetchMusic(query: string, signal: AbortSignal): Promise<SmartGroup[]> {
  let queue: MusicTrack[] = []
  try {
    if (query) {
      const result = await searchMusic(query, signal)
      queue = result.items
    } else {
      queue = await browseMusic(signal)
    }
  } catch {
    if (signal.aborted) return []
    return [
      {
        title: 'Music',
        rows: [
          {
            id: 'music-open',
            label: query ? `Open Music search for “${query}”` : 'Open Music',
            sub: 'The music server did not answer',
            icon: 'music',
            navigate: `pluto://music${query ? `?q=${encodeURIComponent(query)}` : ''}`,
          },
        ],
      },
    ]
  }

  if (signal.aborted) return []

  const tracks = queue.slice(0, 5)
  if (!tracks.length) {
    return [
      {
        title: 'Music',
        rows: [
          {
            id: 'music-open',
            label: query ? `Open Music search for “${query}”` : 'Open Music',
            sub: query ? 'No tracks found in Smart Search' : 'Nothing to play yet',
            icon: 'music',
            navigate: `pluto://music${query ? `?q=${encodeURIComponent(query)}` : ''}`,
          },
        ],
      },
    ]
  }

  return [
    {
      title: 'Music',
      rows: tracks.map((track, index) => musicRow(track, queue, index)),
    },
  ]
}

/* ------------------------------------------------------------- radio */

function radioServer() {
  let id = DEFAULT_SERVER_ID
  try {
    const saved = localStorage.getItem('pluto:radio:server')
    if (saved && RAPI_SERVERS.some((server) => server.id === saved)) id = saved
  } catch {
    /* Use the default server when storage is unavailable. */
  }
  return serverById(id)
}

let radioCatalogue: { base: string; channels: RadioChannel[] } | null = null

async function fetchRadio(query: string, signal: AbortSignal): Promise<SmartGroup[]> {
  const server = radioServer()
  let channels: RadioChannel[] = []
  try {
    if (radioCatalogue?.base === server.base) {
      channels = radioCatalogue.channels
    } else {
      const catalogue = await loadCatalogue(server.base, signal)
      channels = catalogue.channels
      radioCatalogue = { base: server.base, channels }
    }
  } catch {
    if (signal.aborted) return []
    return [
      {
        title: 'Radio',
        rows: [
          {
            id: 'radio-open',
            label: query ? `Open Radio search for “${query}”` : 'Open Radio',
            sub: 'The radio server did not answer',
            icon: 'radio',
            navigate: `pluto://radio${query ? `?q=${encodeURIComponent(query)}` : ''}`,
          },
        ],
      },
    ]
  }

  if (signal.aborted) return []

  let selected: RadioChannel[] = []
  if (!query) {
    selected = channels.slice(0, 5)
  } else {
    selected = channels
      .map((channel) => {
        const score = Math.max(
          matchScore(channel.name, query, true),
          matchScore(channel.genre, query, true) * 0.85,
          ...channel.tags.map((tag) => matchScore(tag, query, true) * 0.7),
        )
        return { channel, score }
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.channel.name.localeCompare(b.channel.name))
      .slice(0, 5)
      .map((entry) => entry.channel)
  }

  if (!selected.length) {
    return [
      {
        title: 'Radio',
        rows: [
          {
            id: 'radio-open',
            label: `Open Radio search for “${query}”`,
            sub: 'No stations found in Smart Search',
            icon: 'radio',
            navigate: `pluto://radio?q=${encodeURIComponent(query)}`,
          },
        ],
      },
    ]
  }

  return [
    {
      title: 'Radio',
      rows: selected.map((channel) => ({
        id: `radio-${channel.id}`,
        label: channel.name,
        sub: `Play · Station${channel.genre ? ` · ${channel.genre}` : ''}`,
        icon: 'radio',
        image: channel.image ?? undefined,
        imageFit: 'contain',
        run: () => {
          playChannel(channel, server.base)
          return true
        },
      })),
    },
  ]
}

/* ------------------------------------------------------------ sounds */

let activeSoundPreview: HTMLAudioElement | null = null

function playSearchSound(sound: InstantSound) {
  activeSoundPreview?.pause()
  const audio = new Audio(sound.sound)
  activeSoundPreview = audio
  const clear = () => {
    if (activeSoundPreview === audio) activeSoundPreview = null
  }
  audio.addEventListener('ended', clear)
  audio.addEventListener('error', clear)
  void audio.play().catch(clear)
}

async function fetchSounds(query: string, signal: AbortSignal): Promise<SmartGroup[]> {
  let sounds: InstantSound[] = []
  try {
    const page = await loadInstants(1, query, signal)
    sounds = page.sounds
  } catch {
    if (signal.aborted) return []
    sounds = []
  }

  if (signal.aborted) return []

  const selected = sounds.slice(0, 5)
  if (!selected.length) {
    return [
      {
        title: 'Sounds',
        rows: [
          {
            id: 'sounds-open',
            label: `Open Sounds search for “${query}”`,
            sub: 'No sounds found in Smart Search',
            icon: 'sound',
            navigate: `pluto://sounds?q=${encodeURIComponent(query)}`,
          },
        ],
      },
    ]
  }

  return [
    {
      title: 'Sounds',
      rows: selected.map((sound) => ({
        id: `sound-${sound.id}`,
        label: sound.name,
        sub: 'Play · Sound effect',
        icon: 'sound',
        image: sound.image ?? undefined,
        run: () => {
          playSearchSound(sound)
          return true
        },
      })),
    },
  ]
}

/* ------------------------------------------------------------- games */

async function fetchGames(query: string, signal: AbortSignal): Promise<SmartGroup[]> {
  let games: Awaited<ReturnType<typeof loadGames>> = []
  try {
    games = await loadGames()
  } catch {
    games = []
  }

  if (signal.aborted) return []

  const matches = searchGames(games, query).slice(0, 5)
  const rows: SmartRow[] = matches.map((game) => ({
    id: `game-${game.id}`,
    label: game.name,
    sub: 'Play · Browser game',
    icon: 'game',
    image: imageUrl(game) || undefined,
    navigate: `pluto://games?autostart=1#${encodeURIComponent(game.id)}`,
  }))

  if (!rows.length) {
    rows.push({
      id: 'games-open',
      label: `Open Games search for “${query}”`,
      sub: 'No games found in Smart Search',
      icon: 'game',
      navigate: `pluto://games?q=${encodeURIComponent(query)}`,
    })
  }

  return [{ title: 'Games', rows }]
}

export async function fetchCommandGroups(query: string, signal: AbortSignal): Promise<SmartGroup[]> {
  const { args, def } = parseCommand(query)
  if (!def) return []

  if (def.name === '/music') return fetchMusic(args, signal)
  if (def.name === '/radio') return fetchRadio(args, signal)
  if (def.name === '/sounds') return fetchSounds(args, signal)
  if (def.name === '/games') return fetchGames(args, signal)
  return []
}

/* ----------------------------------------------------- static commands */

function loadingGroup(name: string, args: string): SmartGroup[] {
  const titles: Record<string, string> = {
    '/music': 'Music',
    '/radio': 'Radio',
    '/sounds': 'Sounds',
    '/games': 'Games',
  }
  const labels: Record<string, string> = {
    '/music': args ? `Searching music for “${args}”…` : 'Loading music…',
    '/radio': args ? `Searching radio for “${args}”…` : 'Loading stations…',
    '/sounds': `Searching sounds for “${args}”…`,
    '/games': `Searching games for “${args}”…`,
  }
  return [
    {
      title: titles[name] ?? 'Search',
      rows: [{ id: 'command-loading', label: labels[name] ?? 'Searching…', icon: 'search' }],
    },
  ]
}

function openRow(id: string, label: string, sub: string, icon: RowIcon, href: string): SmartRow {
  return { id, label, sub, icon, navigate: href }
}

function buildSyncCommand(name: string, args: string, token: string): SmartGroup[] {
  if (name === '/specialty') {
    const matches = rankItems(SPECIALTY_GAMES, args, (game) => [game.name, game.id])
    const games = args ? matches : SPECIALTY_GAMES
    const rows: SmartRow[] = games.map((game) => ({
      id: `specialty-${game.id}`,
      label: game.name,
      sub: 'Play · Specialty game',
      icon: 'game',
      image: game.cover,
      navigate: `pluto://specialty#${game.id}`,
    }))
    if (!rows.length) {
      rows.push(openRow('specialty-open', 'Open Specialty Games', `No game matches “${args}”`, 'game', 'pluto://specialty'))
    }
    return [{ title: 'Specialty Games', rows }]
  }

  if (name === '/playables') {
    const matches = rankItems(PLAYABLES_META, args, (playable) => [
      playable.name,
      playable.id,
      playable.category,
      playable.description,
    ])
    const playables = args ? matches : PLAYABLES_META
    const rows: SmartRow[] = playables.map((playable) => ({
      id: `playable-${playable.id}`,
      label: playable.name,
      sub: `Play · ${playable.category} · ${playable.players}`,
      icon: 'game',
      navigate: `pluto://playables#${playable.id}`,
    }))
    if (!rows.length) {
      rows.push(openRow('playables-open', 'Open Playables', `No playable matches “${args}”`, 'game', 'pluto://playables'))
    }
    return [{ title: 'Playables', rows }]
  }

  if (name === '/games') {
    return [
      {
        title: 'Games',
        rows: [
          {
            id: 'games-usage',
            label: `${token} <query>`,
            sub: 'e.g. /games mario',
            icon: 'command',
            complete: `${token} `,
          },
        ],
      },
    ]
  }

  if (name === '/sounds') {
    return [
      {
        title: 'Sounds',
        rows: [
          {
            id: 'sounds-usage',
            label: `${token} <name>`,
            sub: 'e.g. /sounds bruh',
            icon: 'command',
            complete: `${token} `,
          },
        ],
      },
    ]
  }

  if (name === '/watch') {
    const words = args.split(/\s+/)
    const type = (words[0] || '').toLowerCase()

    if (!args) {
      return [
        {
          title: 'Watch',
          rows: WATCH_KINDS.map((kind) => ({
            id: `watch-${kind}`,
            label: `/watch ${kind}`,
            sub: kind === 'movies' ? 'Find movies' : kind === 'anime' ? 'Find anime' : 'Find TV shows',
            icon: 'command' as const,
            complete: `/watch ${kind} `,
          })),
        },
      ]
    }

    const category =
      type === 'movies' || type === 'movie' || type === 'films' || type === 'film'
        ? 'm'
        : type === 'anime'
          ? 'a'
          : type === 'tv' || type === 'shows' || type === 'show'
            ? 't'
            : null
    const knownKind = category !== null
    const chosen = category ?? 'm'
    const term = knownKind ? words.slice(1).join(' ') : args
    const noun = chosen === 'm' ? 'movies' : chosen === 't' ? 'TV' : 'anime'
    const label = chosen === 'm' ? 'Movies' : chosen === 't' ? 'TV' : 'Anime'
    const target = `pluto://media?category=${chosen}${term ? `&search=${encodeURIComponent(term)}` : ''}`

    return [
      {
        title: 'Watch',
        rows: [
          {
            id: 'watch-search',
            label: term ? `Watch ${noun}: “${term}”` : `Browse ${noun}`,
            sub: term ? label : `Open ${label}`,
            icon: 'command',
            navigate: target,
          },
        ],
      },
    ]
  }

  if (name === '/vm') {
    const action = args.toLowerCase()
    if (!action || 'start'.startsWith(action)) {
      return [
        {
          title: 'VMs',
          rows: [
            {
              id: 'vm-start',
              label: 'Start a virtual machine',
              sub: 'Remote Chromium · 15 minutes',
              icon: 'play',
              navigate: 'pluto://vms?autostart=1',
            },
          ],
        },
      ]
    }
    return [
      {
        title: 'VMs',
        rows: [
          {
            id: 'vm-usage',
            label: '/vm start',
            sub: 'e.g. /vm start',
            icon: 'command',
            complete: '/vm start',
          },
        ],
      },
    ]
  }

  if (name === '/ai') {
    return [
      {
        title: 'AI',
        rows: args
          ? [
              {
                id: 'ai-search',
                label: `Start AI chat: “${args}”`,
                sub: 'Chat with Stelena AI',
                icon: 'command',
                navigate: `pluto://ai?q=${encodeURIComponent(args)}`,
              },
            ]
          : [
              {
                id: 'ai-usage',
                label: `${token} <prompt>`,
                sub: 'e.g. /ai explain gravity',
                icon: 'command',
                complete: `${token} `,
              },
            ],
      },
    ]
  }

  if (name === '/settings') {
    const matches = rankItems(SETTINGS_SECTIONS, args, (section) => [section.label, section.id])
    const sections = args ? matches : SETTINGS_SECTIONS
    const rows: SmartRow[] = sections.map((section) => ({
      id: `settings-${section.id}`,
      label: section.label,
      sub: 'Open Settings',
      icon: 'command',
      navigate: `pluto://settings?section=${section.id}`,
    }))
    if (!rows.length) {
      rows.push(openRow('settings-open', 'Open Settings', `No section matches “${args}”`, 'command', 'pluto://settings'))
    }
    return [{ title: 'Settings', rows }]
  }

  if (name === '/clips') {
    return [
      {
        title: 'Clips',
        rows: [
          openRow(
            'clips-open',
            args ? `Search clips for “${args}”` : 'Open Clips',
            'Your saved clips',
            'app',
            `pluto://clips${args ? `?q=${encodeURIComponent(args)}` : ''}`,
          ),
        ],
      },
    ]
  }

  if (name === '/drive') {
    return [
      {
        title: 'Drive',
        rows: [
          openRow(
            'drive-open',
            args ? `Search Drive for “${args}”` : 'Open Drive',
            'Files, folders and share links',
            'app',
            `pluto://drive${args ? `?q=${encodeURIComponent(args)}` : ''}`,
          ),
        ],
      },
    ]
  }

  if (name === '/cloud') {
    return [
      {
        title: 'Cloud Gaming',
        rows: [
          openRow(
            'cloud-open',
            args ? `Search Cloud Gaming for “${args}”` : 'Open Cloud Gaming',
            'Stream games from the CGAPI regions',
            'app',
            `pluto://cloud-gaming${args ? `?q=${encodeURIComponent(args)}` : ''}`,
          ),
        ],
      },
    ]
  }

  if (name === '/chat') {
    return [{ title: 'Chat', rows: [openRow('chat-open', 'Open Chat', 'Encrypted one-to-one messages', 'app', 'pluto://chat')] }]
  }

  if (name === '/members') {
    return [{ title: 'Members', rows: [openRow('members-open', 'Open Members', 'Friends, requests and profiles', 'app', 'pluto://members')] }]
  }

  if (name === '/phone') {
    return [{ title: 'Phone', rows: [openRow('phone-open', 'Open Phone', 'Make and manage voice calls', 'app', 'pluto://phone')] }]
  }

  if (name === '/transfer') {
    return [{ title: 'pTransfer', rows: [openRow('transfer-open', 'Open pTransfer', 'Send files to devices and members', 'app', 'pluto://ptransfer')] }]
  }

  if (name === '/partners') {
    return [{ title: 'Partners', rows: [openRow('partners-open', 'Open Partners', 'People and projects that back Plutonium', 'app', 'pluto://partners')] }]
  }

  return []
}

export function buildCommandGroups(query: string, results?: SmartGroup[]): SmartGroup[] {
  const { token, args, def } = parseCommand(query)

  if (!def) {
    return [{ title: 'Commands', rows: matchingCommands(token).map(commandDefRow) }]
  }

  if (isFetchable(def.name, args)) {
    return results ?? loadingGroup(def.name, args)
  }

  return buildSyncCommand(def.name, args, token)
}
