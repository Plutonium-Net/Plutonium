import { useSyncExternalStore } from 'react'
import {
  getMediaLibrary,
  subscribeMediaLibrary,
  type MediaLibrary,
} from '@/legacy/lib/media-library'

/* Live media library: watchlist, continue watching and watched episodes. */
export function useMediaLibrary(): MediaLibrary {
  return useSyncExternalStore(subscribeMediaLibrary, getMediaLibrary, getMediaLibrary)
}
