import { useSyncExternalStore } from 'react'
import { getPlaylists, subscribePlaylists } from '@/lib/music/playlists'

export function useMusicPlaylists() {
  return useSyncExternalStore(subscribePlaylists, getPlaylists, getPlaylists)
}
