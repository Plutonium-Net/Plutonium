export type RadioServer = {
  id: string
  label: string
  base: string
}

export const RAPI_SERVERS: RadioServer[] = [
  { id: 'asia', label: 'Asia', base: 'https://rapi-asia.plutoniumnet.work' },
  { id: 'us-west', label: 'US West', base: 'https://rapi-us-west.plutoniumnet.work' },
  { id: 'us-east-2', label: 'US East 2', base: 'https://rapi-us-east-2.plutoniumnet.work' },
  { id: 'us-east-1', label: 'US East 1', base: 'https://rapi-us-east-1.plutoniumnet.work' },
  { id: 'europe', label: 'Europe', base: 'https://rapi-europe.plutoniumnet.work' },
]

export const DEFAULT_SERVER_ID = 'us-east-1'

export function serverById(id: string): RadioServer {
  return RAPI_SERVERS.find((server) => server.id === id) ?? RAPI_SERVERS.find((server) => server.id === DEFAULT_SERVER_ID)!
}

export type RadioChannel = {
  id: string
  name: string
  provider: string
  providerLabel: string
  genre: string
  tags: string[]
  codec: string | null
  bitrate: number | null
  healthy: boolean
  image: string | null
  streamUrl: string
  eventsUrl: string
  nowPlayingUrl: string
}

export type RadioGenre = {
  genre: string
  count: number
}

export type RadioCatalogue = {
  channels: RadioChannel[]
  genres: RadioGenre[]
}

export async function loadCatalogue(base: string, signal?: AbortSignal): Promise<RadioCatalogue> {
  const [channelsResponse, genresResponse] = await Promise.all([
    fetch(`${base}/v1/channels?limit=100`, { signal }),
    fetch(`${base}/v1/genres`, { signal }),
  ])

  if (!channelsResponse.ok) throw new Error(`RAPI answered ${channelsResponse.status}`)

  const channelBody = (await channelsResponse.json()) as { channels?: RadioChannel[] }
  const genreBody = genresResponse.ok ? ((await genresResponse.json()) as { genres?: RadioGenre[] }) : {}

  const channels = Array.isArray(channelBody.channels) ? channelBody.channels : []

  return {
    channels: channels.map((channel) => ({
      ...channel,
      image: channel.image ? new URL(channel.image, base).toString() : null,
    })),
    genres: Array.isArray(genreBody.genres) ? genreBody.genres : [],
  }
}
