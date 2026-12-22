import type { Album, Artist, SearchBundle, Track } from '../types'
import { fetchWithTimeout, parseIsoDuration } from '../util'

const CLIENT_ID = (process.env.TIDAL_CLIENT_ID || '').trim()
const CLIENT_SECRET = (process.env.TIDAL_CLIENT_SECRET || '').trim()
const COUNTRY = (process.env.TIDAL_COUNTRY || 'US').trim().toUpperCase()
const TIMEOUT_MS = Number(process.env.TIDAL_TIMEOUT_MS) || 10000
const TOKEN_URL = 'https://auth.tidal.com/v1/oauth2/token'
const API_BASE = (process.env.TIDAL_API_BASE || 'https://openapi.tidal.com/v2').replace(/\/+$/, '')

let token: { value: string; expires: number } | null = null
let tokenJob: Promise<string> | null = null

export function tidalConfigured(): boolean {
  return Boolean(CLIENT_ID && CLIENT_SECRET)
}

async function fetchToken(): Promise<string> {
  const credentials = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')
  const res = await fetchWithTimeout(
    TOKEN_URL,
    {
      method: 'POST',
      headers: {
        authorization: `Basic ${credentials}`,
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: 'grant_type=client_credentials',
    },
    TIMEOUT_MS,
  )
  if (!res.ok) {
    res.body?.cancel().catch(() => {})
    throw new Error(`TIDAL token answered ${res.status}`)
  }
  const body = (await res.json()) as { access_token?: string; expires_in?: number }
  if (!body.access_token) throw new Error('TIDAL token response had no access_token')
  token = {
    value: body.access_token,
    expires: Date.now() + (body.expires_in ?? 3600) * 1000 - 60_000,
  }
  return body.access_token
}

async function getToken(force = false): Promise<string> {
  if (!tidalConfigured()) throw new Error('TIDAL is not configured')
  if (force) token = null
  if (!force && token && Date.now() < token.expires) return token.value
  if (!tokenJob) {
    tokenJob = fetchToken().finally(() => {
      tokenJob = null
    })
  }
  return tokenJob
}

type JsonApiRef = { id?: string; type?: string }
type JsonApiResource = {
  id?: string
  type?: string
  attributes?: Record<string, unknown>
  relationships?: Record<string, { data?: unknown }>
}

function includedMap(body: unknown): Map<string, JsonApiResource> {
  const map = new Map<string, JsonApiResource>()
  const included = (body as { included?: unknown })?.included
  if (Array.isArray(included)) {
    for (const entry of included) {
      if (entry && typeof entry === 'object') {
        const resource = entry as JsonApiResource
        if (resource.id !== undefined && resource.type) map.set(`${resource.type}:${resource.id}`, resource)
      }
    }
  }
  return map
}

function lookup(included: Map<string, JsonApiResource>, ref: unknown): JsonApiResource | undefined {
  if (!ref || typeof ref !== 'object') return undefined
  const { id, type } = ref as JsonApiRef
  if (id === undefined) return undefined
  if (type) {
    const hit = included.get(`${type}:${id}`)
    if (hit) return hit
  }
  for (const resource of included.values()) {
    if (String(resource.id) === String(id)) return resource
  }
  return undefined
}

function relationshipRefs(resource: JsonApiResource | undefined, name: string): JsonApiRef[] {
  const data = resource?.relationships?.[name]?.data
  return Array.isArray(data) ? (data as JsonApiRef[]) : data && typeof data === 'object' ? [data as JsonApiRef] : []
}

function attrString(attrs: Record<string, unknown> | undefined, ...keys: string[]): string | undefined {
  if (!attrs) return undefined
  for (const key of keys) {
    const value = attrs[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return undefined
}

function pickImage(...sources: unknown[]): string | undefined {
  for (const source of sources) {
    if (typeof source === 'string' && /^https?:\/\//.test(source)) return source
    if (Array.isArray(source)) {
      let best: { href: string; width: number } | null = null
      for (const item of source) {
        if (!item || typeof item !== 'object') continue
        const record = item as { href?: unknown; meta?: { width?: unknown }; width?: unknown }
        const href = typeof record.href === 'string' ? record.href : undefined
        if (!href || !/^https?:\/\//.test(href)) continue
        const width = Number(record.meta?.width ?? record.width ?? 0) || 0
        if (!best || width > best.width) best = { href, width }
      }
      if (best) return best.href
    }
    if (source && typeof source === 'object') {
      const record = source as Record<string, unknown>
      for (const size of ['1000x1000', '750x750', '640x640', '480x480', '320x320']) {
        const value = record[size]
        if (typeof value === 'string' && /^https?:\/\//.test(value)) return value
      }
    }
  }
  return undefined
}

function resourceImage(
  resource: JsonApiResource | undefined,
  included: Map<string, JsonApiResource>,
): string | undefined {
  if (!resource) return undefined
  const attrs = resource.attributes
  const coverArt = lookup(included, relationshipRefs(resource, 'coverArt')[0])
  return pickImage(
    attrs?.imageLinks,
    attrs?.images,
    attrs?.artwork,
    attrs?.files,
    coverArt?.attributes?.files,
    coverArt?.attributes?.imageLinks,
  )
}

function artistNames(
  resource: JsonApiResource | undefined,
  included: Map<string, JsonApiResource>,
): { name: string; firstId?: number | string } {
  const names: string[] = []
  let firstId: number | string | undefined
  for (const ref of relationshipRefs(resource, 'artists')) {
    const artist = lookup(included, ref)
    const name = attrString(artist?.attributes, 'name')
    if (name && !names.includes(name)) {
      names.push(name)
      if (firstId === undefined && artist?.id !== undefined) firstId = artist.id
    }
  }
  const embedded = resource?.attributes?.artists
  if (!names.length && Array.isArray(embedded)) {
    for (const entry of embedded) {
      if (entry && typeof entry === 'object') {
        const record = entry as { name?: unknown; id?: unknown }
        if (typeof record.name === 'string' && record.name.trim()) names.push(record.name.trim())
      }
    }
  }
  return { name: names.join(', ') || 'Unknown artist', firstId }
}

function toTrack(
  resource: JsonApiResource,
  included: Map<string, JsonApiResource>,
): Track | null {
  const attrs = resource.attributes || {}
  const title = attrString(attrs, 'title')
  if (!title || resource.id === undefined) return null
  const albumRef = relationshipRefs(resource, 'albums')[0]
  const albumResource = lookup(included, albumRef)
  const artists = artistNames(resource, included)
  const artwork =
    pickImage(attrs.imageLinks, attrs.images, attrs.artwork, attrs.files) ||
    resourceImage(resource, included) ||
    resourceImage(albumResource, included)
  const explicit = attrs.explicit === true
  return {
    id: String(resource.id),
    title,
    artist: artists.name,
    artistId: typeof artists.firstId === 'number' ? artists.firstId : undefined,
    album: attrString(albumResource?.attributes, 'title'),
    albumId: albumResource?.id,
    artwork,
    duration: parseIsoDuration(attrs.duration),
    explicit,
    isrc: attrString(attrs, 'isrc'),
    source: 'tidal',
  }
}

function toAlbum(resource: JsonApiResource, included: Map<string, JsonApiResource>): Album | null {
  const attrs = resource.attributes || {}
  const title = attrString(attrs, 'title')
  if (!title || resource.id === undefined) return null
  const artist = artistNames(resource, included)
  return {
    id: String(resource.id),
    title,
    cover: resourceImage(resource, included),
    artist: artist.name !== 'Unknown artist' ? { id: artist.firstId ?? '', name: artist.name } : undefined,
    releaseDate: attrString(attrs, 'releaseDate'),
    numberOfTracks:
      typeof attrs.numberOfItems === 'number'
        ? attrs.numberOfItems
        : typeof attrs.numberOfTracks === 'number'
          ? attrs.numberOfTracks
          : undefined,
  }
}

function toArtist(resource: JsonApiResource, included: Map<string, JsonApiResource>): Artist | null {
  const attrs = resource.attributes || {}
  const name = attrString(attrs, 'name')
  if (!name || resource.id === undefined) return null
  return {
    id: String(resource.id),
    name,
    picture: resourceImage(resource, included),
  }
}

export async function tidalSearch(query: string, limit: number): Promise<SearchBundle> {
  if (!tidalConfigured()) return { tracks: [], albums: [], artists: [] }

  const request = async (force: boolean): Promise<Response> => {
    const accessToken = await getToken(force)
    const url = new URL(`${API_BASE}/searchResults`)
    url.searchParams.set('filter[query]', query.slice(0, 250))
    url.searchParams.set('countryCode', COUNTRY)
    // Nested includes give tracks their artists/albums and albums their cover art.
    url.searchParams.set(
      'include',
      'tracks.artists,tracks.albums,albums.artists,albums.coverArt,artists',
    )
    return fetchWithTimeout(
      url.toString(),
      {
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: 'application/vnd.api+json',
        },
      },
      TIMEOUT_MS,
    )
  }

  let res = await request(false)
  if (res.status === 401) {
    res.body?.cancel().catch(() => {})
    res = await request(true)
  }
  if (!res.ok) {
    res.body?.cancel().catch(() => {})
    throw new Error(`TIDAL search answered ${res.status}`)
  }
  const body = (await res.json()) as Record<string, unknown>
  const included = includedMap(body)
  const data = body.data
  const root = (Array.isArray(data) ? data[0] : data) as JsonApiResource | undefined

  const tracksRefs = relationshipRefs(root, 'tracks')
  const albumRefs = relationshipRefs(root, 'albums')
  const artistRefs = relationshipRefs(root, 'artists')

  const trackResources = tracksRefs
    .map((ref) => lookup(included, ref))
    .filter((resource): resource is JsonApiResource => resource !== undefined)
  const albumResources = albumRefs
    .map((ref) => lookup(included, ref))
    .filter((resource): resource is JsonApiResource => resource !== undefined)
  const artistResources = artistRefs
    .map((ref) => lookup(included, ref))
    .filter((resource): resource is JsonApiResource => resource !== undefined)

  // Some responses put the resources in `included` without ranked refs.
  if (!trackResources.length) {
    for (const resource of included.values()) if (resource.type === 'tracks') trackResources.push(resource)
  }
  if (!albumResources.length) {
    for (const resource of included.values()) if (resource.type === 'albums') albumResources.push(resource)
  }
  if (!artistResources.length) {
    for (const resource of included.values()) if (resource.type === 'artists') artistResources.push(resource)
  }

  return {
    tracks: trackResources
      .map((resource) => toTrack(resource, included))
      .filter((track): track is Track => track !== null)
      .slice(0, Math.max(limit, 1)),
    albums: albumResources
      .map((resource) => toAlbum(resource, included))
      .filter((album): album is Album => album !== null)
      .slice(0, 8),
    artists: artistResources
      .map((resource) => toArtist(resource, included))
      .filter((artist): artist is Artist => artist !== null)
      .slice(0, 8),
  }
}
