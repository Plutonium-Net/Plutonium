import { useSyncExternalStore } from 'react'
import { getPlaylists, subscribePlaylists } from '@/legacy/lib/music/playlists'

export function useMusicPlaylists() {
  return useSyncExternalStore(subscribePlaylists, getPlaylists, getPlaylists)
}
