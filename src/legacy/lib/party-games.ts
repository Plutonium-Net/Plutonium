import { getAuthHeader } from '@/lib/cloud-store'

/* ChirpPartyKit JSON endpoints, served by the API Worker at api.plutoniumnet.work.
   The server key stays on the server. The static party page, CSS and widget stay
   on this site in public/party-games. */

export const PARTY_API = (
  (import.meta.env.VITE_PARTY_API as string | undefined)?.trim() || 'https://api.plutoniumnet.work'
).replace(/\/+$/, '')

export type PartyGame = {
  id: string
  title: string
  capacity: number
  local?: boolean
  server?: boolean
}

export type PartyRoom = {
  id: string
  game: string
  title: string
  site?: string
  siteId?: number
  players: number
  capacity: number
  joinable?: boolean
  kind?: string
  url?: string
  started?: boolean
}

export type PartyRosterMember = {
  name: string
  host: boolean
  me: boolean
}

export type PartyMine = {
  server?: boolean
  code: string
  round: number
  version: number
  game: string
  title: string
  host: boolean
  players: number
  capacity: number
  visibility: 'public' | 'private'
  roster: PartyRosterMember[]
  started: boolean
  phase?: string
  reason?: string
  map?: string
  track?: string
  side?: number
  path: string | null
}

export type PartyDirectory = {
  site?: string
  hosts?: string[]
  games: PartyGame[]
  rooms: PartyRoom[]
  stats?: { rooms: number; players: number; sites: number }
  csrf?: string
  mine: PartyMine | null
  server?: boolean
  local?: boolean
  offline?: boolean
}

export class PartyError extends Error {
  signIn: boolean
  status: number

  constructor(message: string, signIn = false, status = 0) {
    super(message)
    this.name = 'PartyError'
    this.signIn = signIn
    this.status = status
  }
}

async function readReply(response: Response) {
  const data = (await response.json().catch(() => null)) as
    | (Partial<PartyDirectory> & { error?: string; mine?: PartyMine | null })
    | null
  if (response.status === 401 || response.status === 403) {
    const message =
      response.status === 401
        ? 'Sign in on this site and refresh the party list.'
        : data?.error || 'Refresh the party list and try again.'
    throw new PartyError(message, response.status === 401, response.status)
  }
  if (!response.ok || !data) {
    throw new PartyError(data?.error || 'Party unavailable. Check your account and try again.', false, response.status)
  }
  return data
}

export async function fetchPartyDirectory(): Promise<PartyDirectory> {
  const auth = await getAuthHeader()
  let response: Response
  try {
    response = await fetch(`${PARTY_API}/party-games/directory`, {
      headers: { Accept: 'application/json', ...auth },
      cache: 'no-store',
      credentials: 'include',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    })
  } catch {
    throw new PartyError('Could not reach the party service. Retrying…')
  }
  const data = await readReply(response)
  if (!Array.isArray(data.games) || !Array.isArray(data.rooms)) {
    throw new PartyError('The party service sent an unexpected reply.')
  }
  return data as PartyDirectory
}

export async function partyAction(
  action: string,
  body: Record<string, unknown>,
  csrf: string,
): Promise<{ mine: PartyMine | null }> {
  if (!csrf) throw new PartyError('Refresh the party list and try again.')
  const auth = await getAuthHeader()
  let response: Response
  try {
    response = await fetch(`${PARTY_API}/party-games/room/${encodeURIComponent(action)}`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrf,
        ...auth,
      },
      body: JSON.stringify(body),
      cache: 'no-store',
      credentials: 'include',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    })
  } catch {
    throw new PartyError('Could not reach the party service. Try again.')
  }
  const data = await readReply(response)
  return { mine: data.mine ?? null }
}

/** Court path check for the game iframe from the party server. */
export function isCourtPath(path: string | null | undefined) {
  if (typeof path !== 'string' || !path) return false
  let url: URL
  try {
    url = new URL(path, typeof location !== 'undefined' ? location.origin : PARTY_API)
  } catch {
    return false
  }
  if (url.origin !== PARTY_API && (typeof location === 'undefined' || url.origin !== location.origin)) return false
  /* Kit 2.3.0 uses /party-games/play/<code>/court. Older kits use /api/game-parties. */
  return (
    /^\/api\/game-parties\/[A-Z2-9]{8}\/court\?/.test(url.pathname) ||
    /^\/party-games\/play\/[A-Z2-9]{8}\/court(?:\?|$)/.test(url.pathname)
  )
}

export const LEAGUE_ARENAS = ['park', 'ice', 'flux', 'nightfall', 'random'] as const
