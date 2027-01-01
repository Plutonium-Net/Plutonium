import type { Game } from '@/features/lib/games'

export const EXTERNAL_GAMES_HOST = 'https://egapi.plutoniumnet.work'

export type ExternalSourceId = 'ckv' | 'truffled' | 'seraph' | 'ugs'

export const EXTERNAL_SOURCES: { id: ExternalSourceId; label: string }[] = [
  { id: 'ckv', label: "Chicken King's Vault" },
  { id: 'truffled', label: 'Truffled' },
  { id: 'seraph', label: 'Seraph' },
  { id: 'ugs', label: 'Ultimate Game Stash' },
]

const REGISTRIES: Record<ExternalSourceId, string> = {
  ckv: '/ckv/ckv.json',
  truffled: '/truffled/truffled.json',
  seraph: '/seraph/seraph.json',
  ugs: '/ugs/ugs.json',
}

type RawGame = { name?: unknown; url?: unknown; img?: unknown }

const cache = new Map<ExternalSourceId, Game[]>()
const pending = new Map<ExternalSourceId, Promise<Game[]>>()

const CP1252: Record<number, number> = {
  0x20ac: 0x80,
  0x201a: 0x82,
  0x0192: 0x83,
  0x201e: 0x84,
  0x2026: 0x85,
  0x2020: 0x86,
  0x2021: 0x87,
  0x02c6: 0x88,
  0x2030: 0x89,
  0x0160: 0x8a,
  0x2039: 0x8b,
  0x0152: 0x8c,
  0x017d: 0x8e,
  0x2018: 0x91,
  0x2019: 0x92,
  0x201c: 0x93,
  0x201d: 0x94,
  0x2022: 0x95,
  0x2013: 0x96,
  0x2014: 0x97,
  0x02dc: 0x98,
  0x2122: 0x99,
  0x0161: 0x9a,
  0x203a: 0x9b,
  0x0153: 0x9c,
  0x017e: 0x9e,
  0x0178: 0x9f,
}

export function isExternalSource(value: string): value is ExternalSourceId {
  return EXTERNAL_SOURCES.some((source) => source.id === value)
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function slug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'game'
}

function compact(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

/** Fixes names and paths that were saved with Windows-1252 text read as UTF-8. */
function repairMojibake(value: string) {
  if (!/[^\x00-\x7f]/.test(value)) return value
  const bytes = new Uint8Array([...value].map((char) => {
    const code = char.codePointAt(0) ?? 0
    if (code <= 0xff) return code
    return CP1252[code] ?? 0x3f
  }))
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return value
  }
}

function seraphPath(rest: string, name: string) {
  const [folder, ...tail] = rest.split('/')
  if ((folder === 'riddleschool' || folder === 'btd') && tail.join('/') === 'index.html') {
    let part = compact(name)
    if (folder === 'riddleschool' && part === 'riddleschool') part = 'riddleschool1'
    if (part.startsWith(folder)) return `${folder}/${part}/index.html`
  }
  return rest
}

function normalizeGames(source: ExternalSourceId, entries: RawGame[]): Game[] {
  const games: Game[] = []
  const seen = new Set<string>()

  entries.forEach((entry) => {
    const name = repairMojibake(text(entry.name))
    const url = repairMojibake(text(entry.url))
    const img = repairMojibake(text(entry.img))
    if (!name || !url) return

    let path: string
    let image: string | undefined
    let id: string

    if (source === 'ckv') {
      const file = url.split('/').pop()
      if (!file) return
      path = `${EXTERNAL_GAMES_HOST}/ckv/ckv/${file}`
      if (img && img !== '/img/placeholder.png') {
        image = `${EXTERNAL_GAMES_HOST}/ckv${img.startsWith('/') ? '' : '/'}${img}`
      }
      id = `ckv:${file}`
    } else {
      const marker = `/${source}/`
      const rest = url.includes(marker) ? url.split(marker)[1] : url.replace(/^\/+/, '')
      if (!rest) return
      const clean = source === 'seraph' ? seraphPath(rest, name) : rest
      path = `${EXTERNAL_GAMES_HOST}/${source}/${source}/${clean}`
      const folder = clean.split('/')[0]
      if (source === 'truffled' && folder) {
        image = `${EXTERNAL_GAMES_HOST}/truffled/covers/${encodeURIComponent(folder.toLowerCase())}.webp`
      } else if (source === 'seraph' && folder) {
        image = `${EXTERNAL_GAMES_HOST}/seraph/covers/${encodeURIComponent(folder.toLowerCase())}.jpg`
      }
      const baseId = `${source}:${clean}`
      id = seen.has(baseId) ? `${baseId}:${slug(name)}` : baseId
    }

    if (seen.has(id)) return
    seen.add(id)
    games.push({ id, name, path, ...(image ? { image } : {}) })
  })

  return games
}

export function loadExternalGames(source: ExternalSourceId): Promise<Game[]> {
  const cached = cache.get(source)
  if (cached) return Promise.resolve(cached)
  const inFlight = pending.get(source)
  if (inFlight) return inFlight

  const request = fetch(`${EXTERNAL_GAMES_HOST}${REGISTRIES[source]}`, { cache: 'no-store' })
    .then((response) => (response.ok ? response.json() : null))
    .then((data: unknown) => {
      const entries = Array.isArray(data)
        ? (data as RawGame[])
        : data && typeof data === 'object' && Array.isArray((data as { games?: unknown }).games)
          ? ((data as { games: RawGame[] }).games)
          : []
      const list = normalizeGames(source, entries)
      cache.set(source, list)
      return list
    })
    .catch(() => [] as Game[])
    .finally(() => {
      pending.delete(source)
    })

  pending.set(source, request)
  return request
}
