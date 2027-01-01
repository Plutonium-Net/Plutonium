import { useSyncExternalStore } from 'react'
import { getLiteratureLibrary, subscribeLiteratureLibrary } from '@/features/lib/books/library'

export default function useLiteratureLibrary() {
  return useSyncExternalStore(subscribeLiteratureLibrary, getLiteratureLibrary, getLiteratureLibrary)
}
