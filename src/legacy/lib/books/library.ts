/*
 * Local literature library: favorites, reading progress, per-page bookmarks
 * and reader settings. Everything is kept in localStorage so it works without
 * an account. The store follows the same subscriber pattern as the music
 * playlists store, but stays on this device.
 */
import type { BookChapter, BookItem } from './api'

export type ReadingMode = 'scroll' | 'single' | 'double'
export type PageWidth = 'narrow' | 'wide' | 'full'
export type ReadingDirection = 'ltr' | 'rtl'

export type ReaderSettings = {
  mode: ReadingMode
  width: PageWidth
  direction: ReadingDirection
  brightness: number
}

export type BookFavorite = {
  item: BookItem
  addedAt: number
}

export type BookProgress = {
  item: BookItem
  chapter: BookChapter
  /* 1-based page number for display; 0 means the chapter has no page yet. */
  page: number
  total: number
  updatedAt: number
}

export type BookBookmark = {
  chapterId: string
  chapterLabel: string
  page: number
  at: number
}

export type LiteratureLibrary = {
  favorites: BookFavorite[]
  progress: BookProgress[]
  bookmarks: Record<string, BookBookmark[]>
  settings: ReaderSettings
}

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  mode: 'scroll',
  width: 'wide',
  direction: 'ltr',
  brightness: 1,
}

const STORAGE_KEY = 'pluto:literature:library'
const VERSION = 1
const MAX_FAVORITES = 120
const MAX_PROGRESS = 30
const MAX_BOOKMARKS = 100

const MODES: ReadingMode[] = ['scroll', 'single', 'double']
const WIDTHS: PageWidth[] = ['narrow', 'wide', 'full']
const DIRECTIONS: ReadingDirection[] = ['ltr', 'rtl']

let state: LiteratureLibrary = {
  favorites: [],
  progress: [],
  bookmarks: {},
  settings: { ...DEFAULT_READER_SETTINGS },
}

const listeners = new Set<() => void>()

export function subscribeLiteratureLibrary(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getLiteratureLibrary() {
  return state
}

export function bookLibraryKey(item: Pick<BookItem, 'source' | 'id'>) {
  return `${item.source}:${item.id}`
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

function snapshotItem(raw: unknown): BookItem | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Partial<BookItem>
  const id = text(item.id)
  const source = text(item.source)
  const title = text(item.title)
  if (!id || !source || !title) return null
  /* Keep the stored copy small: descriptions are loaded again on open. */
  const { description: _description, ...rest } = item
  return { ...rest, id, source, title, description: '' }
}

function snapshotChapter(raw: unknown): BookChapter | null {
  if (!raw || typeof raw !== 'object') return null
  const chapter = raw as Partial<BookChapter>
  const id = text(chapter.id)
  if (!id) return null
  return {
    id,
    source: chapter.source,
    chapter: chapter.chapter ?? null,
    volume: chapter.volume ?? null,
    title: chapter.title ?? null,
    language: chapter.language ?? null,
    pages: typeof chapter.pages === 'number' ? chapter.pages : undefined,
  }
}

function normalizeSettings(raw: unknown): ReaderSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_READER_SETTINGS }
  const value = raw as Partial<ReaderSettings>
  const brightness = finite(value.brightness)
  return {
    mode: MODES.includes(value.mode as ReadingMode) ? (value.mode as ReadingMode) : 'scroll',
    width: WIDTHS.includes(value.width as PageWidth) ? (value.width as PageWidth) : 'wide',
    direction: DIRECTIONS.includes(value.direction as ReadingDirection)
      ? (value.direction as ReadingDirection)
      : 'ltr',
    brightness: brightness === null ? 1 : Math.min(1, Math.max(0.4, brightness)),
  }
}

function normalizeBookmark(raw: unknown): BookBookmark | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Partial<BookBookmark>
  const chapterId = text(value.chapterId)
  const page = finite(value.page)
  if (!chapterId || page === null || page < 1) return null
  return {
    chapterId,
    chapterLabel: text(value.chapterLabel),
    page: Math.trunc(page),
    at: finite(value.at) ?? Date.now(),
  }
}

function hydrate() {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
  } catch {
    return
  }
  if (!raw) return
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return

    const favorites: BookFavorite[] = []
    if (Array.isArray(parsed.favorites)) {
      for (const entry of parsed.favorites) {
        if (!entry || typeof entry !== 'object') continue
        const value = entry as Record<string, unknown>
        const item = snapshotItem(value.item)
        if (!item) continue
        if (favorites.some((saved) => bookLibraryKey(saved.item) === bookLibraryKey(item))) continue
        favorites.push({ item, addedAt: finite(value.addedAt) ?? Date.now() })
      }
    }

    const progress: BookProgress[] = []
    if (Array.isArray(parsed.progress)) {
      for (const entry of parsed.progress) {
        if (!entry || typeof entry !== 'object') continue
        const value = entry as Record<string, unknown>
        const item = snapshotItem(value.item)
        const chapter = snapshotChapter(value.chapter)
        if (!item || !chapter) continue
        if (progress.some((saved) => bookLibraryKey(saved.item) === bookLibraryKey(item))) continue
        const total = Math.max(0, Math.trunc(finite(value.total) ?? 0))
        const page = Math.max(0, Math.trunc(finite(value.page) ?? 0))
        progress.push({
          item,
          chapter,
          page: total > 0 ? Math.min(page, total) : page,
          total,
          updatedAt: finite(value.updatedAt) ?? Date.now(),
        })
      }
    }

    const bookmarks: Record<string, BookBookmark[]> = {}
    if (parsed.bookmarks && typeof parsed.bookmarks === 'object') {
      for (const [key, list] of Object.entries(parsed.bookmarks as Record<string, unknown>)) {
        if (!Array.isArray(list)) continue
        const entries = list
          .map(normalizeBookmark)
          .filter((entry): entry is BookBookmark => entry !== null)
          .slice(0, MAX_BOOKMARKS)
        if (entries.length) bookmarks[key] = entries
      }
    }

    state = {
      favorites: favorites.slice(0, MAX_FAVORITES),
      progress: progress.slice(0, MAX_PROGRESS),
      bookmarks,
      settings: normalizeSettings(parsed.settings),
    }
  } catch {
    /* A broken store just starts empty. */
  }
}

function persist() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        v: VERSION,
        favorites: state.favorites,
        progress: state.progress,
        bookmarks: state.bookmarks,
        settings: state.settings,
      }),
    )
  } catch {
    /* Private mode or full storage: the in-memory copy still works. */
  }
}

function publish(next: Partial<LiteratureLibrary>) {
  state = { ...state, ...next }
  persist()
  listeners.forEach((listener) => listener())
}

hydrate()

/* ---- Favorites ---------------------------------------------------------- */

export function isFavorite(item: Pick<BookItem, 'source' | 'id'>, snapshot: LiteratureLibrary = state) {
  const key = bookLibraryKey(item)
  return snapshot.favorites.some((entry) => bookLibraryKey(entry.item) === key)
}

/* Returns true when the book was added to favorites. */
export function toggleFavorite(item: BookItem): boolean {
  const key = bookLibraryKey(item)
  const existing = state.favorites.find((entry) => bookLibraryKey(entry.item) === key)
  if (existing) {
    publish({ favorites: state.favorites.filter((entry) => bookLibraryKey(entry.item) !== key) })
    return false
  }
  const saved = snapshotItem(item)
  if (!saved) return false
  const favorite: BookFavorite = { item: saved, addedAt: Date.now() }
  publish({ favorites: [favorite, ...state.favorites].slice(0, MAX_FAVORITES) })
  return true
}

/* ---- Reading progress --------------------------------------------------- */

export function getBookProgress(
  item: Pick<BookItem, 'source' | 'id'>,
  snapshot: LiteratureLibrary = state,
) {
  const key = bookLibraryKey(item)
  return snapshot.progress.find((entry) => bookLibraryKey(entry.item) === key) ?? null
}

export function saveBookProgress(
  item: BookItem,
  chapter: BookChapter,
  page: number,
  total: number,
) {
  const savedItem = snapshotItem(item)
  const savedChapter = snapshotChapter(chapter)
  if (!savedItem || !savedChapter) return
  const key = bookLibraryKey(savedItem)
  const safeTotal = Math.max(0, Math.trunc(total || 0))
  const safePage = safeTotal > 0 ? Math.min(Math.max(1, Math.trunc(page || 1)), safeTotal) : Math.max(0, Math.trunc(page || 0))
  const entry: BookProgress = {
    item: savedItem,
    chapter: savedChapter,
    page: safePage,
    total: safeTotal,
    updatedAt: Date.now(),
  }
  const rest = state.progress.filter((saved) => bookLibraryKey(saved.item) !== key)
  publish({ progress: [entry, ...rest].slice(0, MAX_PROGRESS) })
}

export function clearBookProgress(item: Pick<BookItem, 'source' | 'id'>) {
  const key = bookLibraryKey(item)
  const next = state.progress.filter((entry) => bookLibraryKey(entry.item) !== key)
  if (next.length !== state.progress.length) publish({ progress: next })
}

/* ---- Bookmarks ---------------------------------------------------------- */

export function getBookBookmarks(
  item: Pick<BookItem, 'source' | 'id'>,
  snapshot: LiteratureLibrary = state,
) {
  return snapshot.bookmarks[bookLibraryKey(item)] ?? []
}

export function isBookPageBookmarked(
  item: Pick<BookItem, 'source' | 'id'>,
  chapterId: string,
  page: number,
  snapshot: LiteratureLibrary = state,
) {
  return getBookBookmarks(item, snapshot).some(
    (entry) => entry.chapterId === chapterId && entry.page === page,
  )
}

/* Returns true when the bookmark was added. */
export function toggleBookBookmark(
  item: BookItem,
  chapter: BookChapter,
  page: number,
  chapterLabel: string,
): boolean {
  const key = bookLibraryKey(item)
  const safePage = Math.max(1, Math.trunc(page || 1))
  const list = state.bookmarks[key] ?? []
  const exists = list.some((entry) => entry.chapterId === chapter.id && entry.page === safePage)
  let nextList: BookBookmark[]
  if (exists) {
    nextList = list.filter((entry) => !(entry.chapterId === chapter.id && entry.page === safePage))
  } else {
    nextList = [
      { chapterId: chapter.id, chapterLabel, page: safePage, at: Date.now() },
      ...list,
    ].slice(0, MAX_BOOKMARKS)
  }
  const bookmarks = { ...state.bookmarks }
  if (nextList.length) bookmarks[key] = nextList
  else delete bookmarks[key]
  publish({ bookmarks })
  return !exists
}

export function removeBookBookmark(
  item: Pick<BookItem, 'source' | 'id'>,
  chapterId: string,
  page: number,
  at?: number,
) {
  const key = bookLibraryKey(item)
  const list = state.bookmarks[key]
  if (!list) return
  const nextList = list.filter(
    (entry) =>
      !(entry.chapterId === chapterId && entry.page === page && (at === undefined || entry.at === at)),
  )
  if (nextList.length === list.length) return
  const bookmarks = { ...state.bookmarks }
  if (nextList.length) bookmarks[key] = nextList
  else delete bookmarks[key]
  publish({ bookmarks })
}

/* ---- Reader settings ---------------------------------------------------- */

export function updateReaderSettings(partial: Partial<ReaderSettings>) {
  const merged = normalizeSettings({ ...state.settings, ...partial })
  if (
    merged.mode === state.settings.mode &&
    merged.width === state.settings.width &&
    merged.direction === state.settings.direction &&
    merged.brightness === state.settings.brightness
  ) {
    return
  }
  publish({ settings: merged })
}

export function resetReaderSettings() {
  updateReaderSettings({ ...DEFAULT_READER_SETTINGS })
}

export const READER_WIDTHS: { value: PageWidth; label: string }[] = [
  { value: 'narrow', label: 'narrow' },
  { value: 'wide', label: 'wide' },
  { value: 'full', label: 'full' },
]

export const READER_MODES: { value: ReadingMode; label: string }[] = [
  { value: 'scroll', label: 'scroll' },
  { value: 'single', label: 'single page' },
  { value: 'double', label: 'double page' },
]

export const READER_DIRECTIONS: { value: ReadingDirection; label: string }[] = [
  { value: 'ltr', label: 'left to right' },
  { value: 'rtl', label: 'right to left' },
]
