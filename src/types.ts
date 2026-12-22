export type Source = 'netease' | 'audius' | 'deezer' | 'tidal'

export type Track = {
  id: number | string
  title: string
  artist: string
  artistId?: number | string
  album?: string
  albumId?: number | string
  artwork?: string
  duration?: number
  explicit?: boolean
  isrc?: string
  source: Source
}

export type Album = {
  id: number | string
  title: string
  cover?: string
  artist?: { id: number | string; name: string }
  releaseDate?: string
  numberOfTracks?: number
}

export type Artist = {
  id: number | string
  name: string
  picture?: string
}

export type SearchBundle = {
  tracks: Track[]
  albums: Album[]
  artists: Artist[]
}

export type StreamMeta = {
  title?: string
  artist?: string
  duration?: number
}

export type ResolvedStream = {
  url: string
  source: Source
  mimeType: string
}
