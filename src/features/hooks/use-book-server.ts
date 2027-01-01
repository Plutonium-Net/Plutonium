import { useSyncExternalStore } from 'react'
import {
  getBooksServerId,
  getBooksServerPreference,
  subscribeBooksServer,
} from '@/features/lib/books/api'

export function useBookServer() {
  const id = useSyncExternalStore(subscribeBooksServer, getBooksServerId, getBooksServerId)
  const preference = useSyncExternalStore(
    subscribeBooksServer,
    getBooksServerPreference,
    getBooksServerPreference,
  )
  return { id, preference }
}
