import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import Icon from '@/ui/icon'
import { useBookServer } from '@/features/hooks/use-book-server'
import useLiteratureLibrary from '@/features/hooks/use-literature-library'
import {
  READER_DIRECTIONS,
  READER_MODES,
  READER_WIDTHS,
  bookLibraryKey,
  getBookBookmarks,
  getBookProgress,
  isBookPageBookmarked,
  isFavorite,
  removeBookBookmark,
  saveBookProgress,
  toggleBookBookmark,
  toggleFavorite,
  updateReaderSettings,
  type BookProgress,
  type PageWidth,
  type ReaderSettings,
  type ReadingDirection,
  type ReadingMode,
} from '@/features/lib/books/library'
import {
  BOOK_SERVERS,
  autoSelectBooksServer,
  browseBooks,
  coverUrl,
  loadChapterPages,
  loadManga,
  searchBooks,
  setBooksServerPreference,
  type BookChapter,
  type BookDetails,
  type BookItem,
  type BookPage,
} from '@/features/lib/books/api'
import { ADULT_BLOCK_MESSAGE, useAdultAllowed } from '@/lib/adult-content'
import './literature-page.css'

const SOURCES: { id: string; label: string }[] = [
  { id: 'all', label: 'all sources' },
  { id: 'mangadex', label: 'MangaDex' },
  { id: 'anilist', label: 'AniList' },
]

type Status = 'loading' | 'ready' | 'empty' | 'error'
type SortMode = 'default' | 'rating-asc' | 'rating-desc' | 'adult'

/* Map the free-form source rating lines into four age bands so titles from
 * different sources can be sorted together. */
function ageRank(rating?: string | null): number | null {
  if (!rating) return null
  const value = rating.toLowerCase()
  if (/(pornographic|hentai|\brx\b|18\+|\badult\b|erotica)/.test(value)) return 4
  if (/(\bmature\b|\br\s*-\s*17|r-17|17\+|sexual violence|smut)/.test(value)) return 3
  if (/(pg-13|\bteen\b|suggestive|mild nudity|mild violence|ecchi)/.test(value)) return 2
  if (/(everyone|kids|children|all ages|\bsafe\b|\bg\b|\bpg\b)/.test(value)) return 1
  return null
}

const RATING_NAMES = ['', 'All ages', 'Teen', 'Mature', 'Adult']

const SORT_OPTIONS = [
  { value: 'default', label: 'default' },
  { value: 'rating-asc', label: 'age rating · low to high' },
  { value: 'rating-desc', label: 'age rating · high to low' },
  { value: 'adult', label: '18+ titles' },
]

const ADULT_RATING = /(pornographic|hentai|\badult\b|erotica)/i
const ADULT_GENRES = /^(hentai|erotica|pornographic)$/i

/* Never show adult titles, even if a source sends one. */
function isAdultItem(item: BookItem): boolean {
  if (ADULT_RATING.test(item.rating ?? '')) return true
  return (item.genres ?? []).some((genre) => ADULT_GENRES.test(genre))
}

function ratingShort(rating?: string | null): string {
  const rank = ageRank(rating)
  return rank ? RATING_NAMES[rank] : rating ?? ''
}

function sortByRating(items: BookItem[], mode: SortMode): BookItem[] {
  if (mode === 'default' || mode === 'adult') return items
  const direction = mode === 'rating-asc' ? 1 : -1
  return [...items].sort((a, b) => {
    const left = ageRank(a.rating)
    const right = ageRank(b.rating)
    if (left === null && right === null) return 0
    if (left === null) return 1
    if (right === null) return -1
    return (left - right) * direction
  })
}

type Reader = {
  chapter: BookChapter
  pages: BookPage[]
  loading: boolean
  error: boolean
  /* 1-based page to open at when the pages arrive. */
  startPage: number
}

function plainText(raw: string | null | undefined): string {
  if (!raw) return ''
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function chapterLabel(chapter: BookChapter): string {
  const parts: string[] = []
  if (chapter.volume) parts.push(`Vol. ${chapter.volume}`)
  if (chapter.chapter) parts.push(`Ch. ${chapter.chapter}`)
  const head = parts.length ? parts.join(' · ') : 'Chapter'
  return chapter.title ? `${head} — ${chapter.title}` : head
}

/* MangaDex can list official external links as chapters with no pages.
 * Only keep chapters that have pages to show through the BAPI proxy. */
function isReadableChapter(chapter: BookChapter): boolean {
  return !chapter.externalUrl && (chapter.pages ?? 0) > 0
}

/* Prefer English chapters when the title has them; otherwise show all. */
function preferredChapterLanguage(list: BookChapter[]): string {
  return list.some((chapter) => chapter.language === 'en') ? 'en' : 'all'
}

/* MangaDex uses a few codes that Intl reads as regions (es-la would show
 * as Spanish in Laos), so name those directly. */
const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  'es-la': 'Latin American Spanish',
  'pt-br': 'Brazilian Portuguese',
  'zh-hk': 'Chinese (Hong Kong)',
}

function languageLabel(code: string): string {
  const known = LANGUAGE_NAMES[code]
  if (known) return `${known} (${code.toUpperCase()})`
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code)
    if (name && name.toLowerCase() !== code.toLowerCase()) return `${name} (${code.toUpperCase()})`
  } catch {
    /* fall back to the code */
  }
  return code.toUpperCase()
}

function normaliseTitle(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/* Rank MangaDex search matches for a title from another source, using its
 * main title and alternative titles. The best match opens by default. */
function rankMangaDexMatches(item: BookItem, candidates: BookItem[], includeAdult = false): BookItem[] {
  const wanted = [item.title, ...(item.altTitles ?? [])].map(normaliseTitle).filter(Boolean)

  const scored = candidates
    .filter((candidate) => (includeAdult ? isAdultItem(candidate) : !isAdultItem(candidate)))
    .map((candidate) => {
    const got = normaliseTitle(candidate.title)
    let best = 0
    for (const want of wanted) {
      if (!want || !got) continue
      if (want === got) best = Math.max(best, 100)
      else if (got.includes(want) || want.includes(got)) best = Math.max(best, 60)
      else {
        const a = new Set(want.split(' ').filter((word) => word.length > 2))
        const b = new Set(got.split(' ').filter((word) => word.length > 2))
        let shared = 0
        for (const word of a) if (b.has(word)) shared += 1
        best = Math.max(best, (shared / Math.max(1, Math.min(a.size, b.size))) * 40)
      }
    }
    return { candidate, score: best }
  })

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((entry) => entry.candidate)
}

type ExpandedLayout = { cols: number; rows: number; height: number | null }

export default function LiteraturePage({ initialQuery = '' }: { initialQuery?: string }) {
  const server = useBookServer()
  const [query, setQuery] = useState(initialQuery)
  const [source, setSource] = useState('all')
  const [items, setItems] = useState<BookItem[]>([])
  const [status, setStatus] = useState<Status>('loading')
  const [serverOpen, setServerOpen] = useState(false)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const adultAllowed = useAdultAllowed()
  const [sort, setSort] = useState<SortMode>('default')
  const [ageBlocked, setAgeBlocked] = useState(false)
  const [notice, setNotice] = useState('')
  const [expandedLayout, setExpandedLayout] = useState<ExpandedLayout | null>(null)
  const adultMode = adultAllowed && sort === 'adult'

  const [selected, setSelected] = useState<BookItem | null>(null)
  const [details, setDetails] = useState<BookDetails['manga'] | null>(null)
  const [detailsBusy, setDetailsBusy] = useState(false)
  const [chapters, setChapters] = useState<BookChapter[]>([])
  const [chapterLang, setChapterLang] = useState('all')
  const [chaptersState, setChaptersState] = useState<'idle' | 'ready' | 'empty' | 'none' | 'error'>('idle')
  const [mangaDexMatch, setMangaDexMatch] = useState<{ id: string; title: string } | null>(null)
  const [mangaDexMatches, setMangaDexMatches] = useState<BookItem[]>([])
  const [mangaDexBusy, setMangaDexBusy] = useState(false)
  const [reader, setReader] = useState<Reader | null>(null)
  const library = useLiteratureLibrary()
  /* A continue-reading request waiting for the book's chapters to load. */
  const pendingResumeRef = useRef<{ key: string; chapterId: string; page: number } | null>(null)

  const searchRef = useRef<HTMLInputElement>(null)
  const serverRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const moreRef = useRef<HTMLDivElement>(null)
  const selectionRef = useRef(0)
  const listRef = useRef(0)
  const gridRef = useRef<HTMLDivElement>(null)
  const pendingBeforeRef = useRef<Map<string, DOMRect> | null>(null)

  useEffect(() => {
    setQuery(initialQuery)
  }, [initialQuery])

  /* Pick the fastest BAPI server on load unless the user pinned one. */
  useEffect(() => {
    void autoSelectBooksServer()
  }, [])

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!serverRef.current?.contains(event.target as Node)) setServerOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const token = ++listRef.current
    const term = query.trim()
    setStatus('loading')
    setPage(1)
    setHasMore(false)
    setLoadingMore(false)
    setNotice('')

    const timer = window.setTimeout(
      () => {
        if (term) {
          searchBooks(term, source, controller.signal, adultMode)
            .then((list) => {
              if (controller.signal.aborted || token !== listRef.current) return
              setItems(list)
              setStatus(list.length ? 'ready' : 'empty')
            })
            .catch(() => {
              if (controller.signal.aborted || token !== listRef.current) return
              setItems([])
              setStatus('error')
            })
          return
        }
        browseBooks(source, 1, controller.signal, adultMode)
          .then((result) => {
            if (controller.signal.aborted || token !== listRef.current) return
            setItems(result.items)
            setPage(result.page)
            setHasMore(result.hasMore)
            if (result.items.length === 0 && result.providers) {
              const failed = Object.entries(result.providers)
                .filter(([, entry]) => !entry.ok)
                .map(([id]) => SOURCES.find((entry) => entry.id === id)?.label ?? id)
              if (failed.length) setNotice(`${failed.join(', ')} did not answer right now. Try another source.`)
            }
            setStatus(result.items.length ? 'ready' : 'empty')
          })
          .catch(() => {
            if (controller.signal.aborted || token !== listRef.current) return
            setItems([])
            setStatus('error')
          })
      },
      term ? 320 : 0,
    )

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, source, server.id, adultMode])

  async function loadMore() {
    if (loadingMore || !hasMore) return
    const token = listRef.current
    const nextPage = page + 1
    setLoadingMore(true)
    try {
      const result = await browseBooks(source, nextPage, undefined, adultMode)
      if (token !== listRef.current) return
      setItems((current) => {
        const seen = new Set(current.map((entry) => `${entry.source}-${entry.id}`))
        return [...current, ...result.items.filter((entry) => !seen.has(`${entry.source}-${entry.id}`))]
      })
      setPage(result.page)
      setHasMore(result.hasMore)
    } catch {
      /* keep the current list when the next page fails */
    } finally {
      if (token === listRef.current) setLoadingMore(false)
    }
  }

  useEffect(() => {
    if (!selected && !reader) return undefined
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (reader) setReader(null)
      else closePreview()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, reader])

  useEffect(() => {
    if (adultAllowed) {
      setAgeBlocked(false)
      return
    }
    setSort((current) => (current === 'adult' ? 'default' : current))
  }, [adultAllowed])

  useEffect(() => {
    if (adultAllowed || !selected || !isAdultItem(details ?? selected)) return
    closePreview()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adultAllowed, selected, details])

  /* Size the expanded card four cards wide by two rows tall when the grid
     fits four columns, or three cards wide by one row in a three-column grid. */
  useEffect(() => {
    const grid = gridRef.current
    if (!selected || !grid) {
      setExpandedLayout(null)
      return undefined
    }
    const root: HTMLDivElement = grid
    function measure() {
      setExpandedLayout(measureGridLayout())
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected])

  /* FLIP animation: move cards from their old grid positions to their new ones. */
  useLayoutEffect(() => {
    const before = pendingBeforeRef.current
    pendingBeforeRef.current = null
    const grid = gridRef.current
    if (!before || !grid) return
    grid.querySelectorAll<HTMLElement>('[data-book-key]').forEach((el) => {
      const key = el.dataset.bookKey
      const oldRect = key ? before.get(key) : undefined
      if (!oldRect) return
      const newRect = el.getBoundingClientRect()
      if (!newRect.width || !newRect.height) return
      const dx = oldRect.left - newRect.left
      const dy = oldRect.top - newRect.top
      const sx = oldRect.width / newRect.width
      const sy = oldRect.height / newRect.height
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return
      el.animate(
        [
          { transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
          { transformOrigin: 'top left', transform: 'translate(0px, 0px) scale(1, 1)' },
        ],
        { duration: 1440, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      )
    })
  }, [selected])

  /* Load the next page when the bottom of the grid nears the viewport. */
  useEffect(() => {
    const node = moreRef.current
    const root = mainRef.current
    if (!node || !root || query.trim() || status !== 'ready' || !hasMore || loadingMore) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore()
      },
      { root, rootMargin: '400px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, status, hasMore, loadingMore, source, page, server.id, adultMode])

  async function useMangaDexMatch(match: BookItem, token: number) {
    setMangaDexMatch({ id: match.id, title: match.title })
    setMangaDexBusy(true)
    setChapters([])
    setChapterLang('all')
    setChaptersState('idle')
    try {
      const result = await loadManga('mangadex', match.id, 100, undefined, adultMode)
      if (token !== selectionRef.current) return
      const list = (result.chapters?.items ?? []).filter(isReadableChapter)
      setChapters(list)
      setChapterLang(preferredChapterLanguage(list))
      setChaptersState(list.length ? 'ready' : 'empty')
    } catch {
      if (token === selectionRef.current) setChaptersState('error')
    } finally {
      if (token === selectionRef.current) setMangaDexBusy(false)
    }
  }

  function measureGridLayout(): ExpandedLayout | null {
    const grid = gridRef.current
    if (!grid) return null
    const card = grid.querySelector<HTMLElement>('.literature-page__card')
    const style = getComputedStyle(grid)
    const columns =
      style.gridTemplateColumns
        .split(' ')
        .filter((track) => Number.parseFloat(track) > 0).length || 3
    const wide = columns >= 4
    const rows = wide ? 2 : 1
    const cols = wide ? 4 : Math.min(3, columns)
    if (!card) return { cols, rows, height: null }
    const gap = Number.parseFloat(style.rowGap) || 0
    const height = card.getBoundingClientRect().height
    return { cols, rows, height: Math.round(rows === 1 ? height : height * 2 + gap) }
  }

  function captureGridRects() {
    const grid = gridRef.current
    const noMotion =
      document.documentElement.dataset.motion === 'off' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!grid || noMotion) {
      pendingBeforeRef.current = null
      return
    }
    const cards = [...grid.querySelectorAll<HTMLElement>('[data-book-key]')]
    cards.forEach((el) => el.getAnimations().forEach((animation) => animation.cancel()))
    const rects = new Map<string, DOMRect>()
    cards.forEach((el) => {
      const key = el.dataset.bookKey
      if (key) rects.set(key, el.getBoundingClientRect())
    })
    pendingBeforeRef.current = rects
  }

  function openBook(item: BookItem) {
    if (isAdultItem(item) && !adultAllowed) {
      setAgeBlocked(true)
      return
    }
    captureGridRects()
    const layout = measureGridLayout()
    const token = ++selectionRef.current
    setExpandedLayout(layout)
    setSelected(item)
    setDetails(null)
    setDetailsBusy(true)
    setChapters([])
    setChapterLang('all')
    setChaptersState('idle')
    setMangaDexMatch(null)
    setMangaDexMatches([])
    setMangaDexBusy(false)

    loadManga(item.source, item.id, 100, undefined, adultMode)
      .then((result) => {
        if (token !== selectionRef.current) return
        setDetails(result.manga)
        if (result.source === 'mangadex') {
          const list = (result.chapters?.items ?? []).filter(isReadableChapter)
          setChapters(list)
          setChapterLang(preferredChapterLanguage(list))
          setChaptersState(list.length ? 'ready' : 'empty')
          return
        }
        /* Other sources carry catalogue data only. Find the same title on
         * MangaDex so its chapters and pages open here through BAPI. */
        setMangaDexBusy(true)
        searchBooks(result.manga.title, 'mangadex', undefined, adultMode)
          .then((candidates) => {
            if (token !== selectionRef.current) return
            const matches = rankMangaDexMatches(result.manga, candidates, adultMode)
            setMangaDexMatches(matches)
            if (matches[0]) {
              void useMangaDexMatch(matches[0], token)
            } else {
              setChaptersState('none')
              setMangaDexBusy(false)
            }
          })
          .catch(() => {
            if (token !== selectionRef.current) return
            setChaptersState('error')
            setMangaDexBusy(false)
          })
      })
      .catch(() => {
        if (token !== selectionRef.current) return
        setChaptersState('error')
      })
      .finally(() => {
        if (token === selectionRef.current) setDetailsBusy(false)
      })
  }

  function openChapter(chapter: BookChapter, startPage = 1) {
    const safePage = Math.max(1, Math.trunc(startPage || 1))
    setReader({ chapter, pages: [], loading: true, error: false, startPage: safePage })
    loadChapterPages(chapter.id)
      .then((result) => {
        setReader({ chapter, pages: result.pages, loading: false, error: result.pages.length === 0, startPage: safePage })
      })
      .catch(() => {
        setReader({ chapter, pages: [], loading: false, error: true, startPage: safePage })
      })
  }

  /* Open a book and jump straight to its saved chapter and page. */
  function resumeBook(item: BookItem) {
    const progress = getBookProgress(item, library)
    if (!progress) return
    pendingResumeRef.current = {
      key: bookLibraryKey(item),
      chapterId: progress.chapter.id,
      page: progress.page || 1,
    }
    if (selected && bookLibraryKey(selected) === bookLibraryKey(item) && chaptersState === 'ready') {
      const chapter = chapters.find((entry) => entry.id === progress.chapter.id)
      pendingResumeRef.current = null
      if (chapter) {
        openChapter(chapter, progress.page || 1)
        return
      }
      return
    }
    openBook(item)
  }

  /* Resume as soon as the requested book's chapters are ready. */
  useEffect(() => {
    const pending = pendingResumeRef.current
    if (!pending || !selected || chaptersState !== 'ready') return
    if (pending.key !== bookLibraryKey(selected)) return
    pendingResumeRef.current = null
    const chapter = chapters.find((entry) => entry.id === pending.chapterId)
    if (!chapter) return
    openChapter(chapter, pending.page)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapters, chaptersState, selected])

  function closePreview() {
    captureGridRects()
    selectionRef.current += 1
    pendingResumeRef.current = null
    setExpandedLayout(null)
    setSelected(null)
    setDetails(null)
    setChapters([])
    setChapterLang('all')
    setDetailsBusy(false)
    setMangaDexMatch(null)
    setMangaDexMatches([])
    setMangaDexBusy(false)
    setReader(null)
  }

  const activeServerLabel = BOOK_SERVERS.find((entry) => entry.id === server.id)?.label ?? server.id
  const term = query.trim()
  const shown = details ?? selected
  const description = plainText(shown?.description)
  const activeSource = SOURCES.find((entry) => entry.id === source)
  const heading = adultMode ? '18+ titles' : term ? 'search' : source === 'all' ? 'browse' : activeSource?.label ?? 'browse'
  const visibleItems = sortByRating(
    items.filter((item) => (adultMode ? isAdultItem(item) : !isAdultItem(item))),
    sort,
  )
  const countLabel = `${visibleItems.length}${hasMore ? '+' : ''} ${term ? 'results' : 'titles'}`
  const chapterLanguages = Array.from(
    new Set(chapters.map((chapter) => chapter.language).filter((lang): lang is string => Boolean(lang))),
  ).sort((a, b) => {
    if (a === 'en') return -1
    if (b === 'en') return 1
    return languageLabel(a).localeCompare(languageLabel(b))
  })
  const filteredChapters = chapterLang === 'all' ? chapters : chapters.filter((chapter) => chapter.language === chapterLang)
  const shownChapters = filteredChapters.length ? filteredChapters : chapters
  const continueEntries = library.progress.filter((entry) => adultAllowed || !isAdultItem(entry.item))
  const favoriteEntries = library.favorites.filter((entry) => adultAllowed || !isAdultItem(entry.item))
  const selectedProgress = shown ? getBookProgress(shown, library) : null
  const selectedFavorite = shown ? isFavorite(shown, library) : false

  return (
    <div className="literature-page">
      <div className="literature-page__top">
        <label className="literature-page__search">
          <span className="literature-page__search-icon" aria-hidden="true">
            <Icon name="search" />
          </span>
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="search books and manga…"
            aria-label="Search literature"
            autoComplete="off"
            spellCheck={false}
          />
          {query.length > 0 && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search">
              <Icon name="close" />
            </button>
          )}
        </label>

        <div className="literature-page__server" ref={serverRef}>
          <button
            type="button"
            className={`literature-page__server-button${serverOpen ? ' is-open' : ''}`}
            aria-haspopup="listbox"
            aria-expanded={serverOpen}
            aria-label="Literature server"
            onClick={() => setServerOpen((open) => !open)}
          >
            <span className="literature-page__server-label">server</span>
            <span className="literature-page__server-value">
              {server.preference === 'auto' ? `Auto · ${activeServerLabel}` : activeServerLabel}
            </span>
            <Icon name="expand_more" className="literature-page__server-chevron" />
          </button>
          {serverOpen && (
            <div className="literature-page__server-menu" role="listbox" aria-label="Literature server">
              <button
                type="button"
                role="option"
                aria-selected={server.preference === 'auto'}
                className={`literature-page__server-option${server.preference === 'auto' ? ' is-active' : ''}`}
                onClick={() => {
                  setBooksServerPreference('auto')
                  setServerOpen(false)
                }}
              >
                <span className="literature-page__server-option-text">
                  <span className="literature-page__server-option-label">Auto</span>
                  <span className="literature-page__server-option-note">fastest: {activeServerLabel}</span>
                </span>
                {server.preference === 'auto' && <Icon name="check" />}
              </button>
              {BOOK_SERVERS.map((entry) => {
                const on = server.preference === entry.id
                return (
                  <button
                    key={entry.id}
                    type="button"
                    role="option"
                    aria-selected={on}
                    className={`literature-page__server-option${on ? ' is-active' : ''}`}
                    onClick={() => {
                      setBooksServerPreference(entry.id)
                      setServerOpen(false)
                    }}
                  >
                    <span className="literature-page__server-option-text">
                      <span className="literature-page__server-option-label">{entry.label}</span>
                      {entry.id === server.id && (
                        <span className="literature-page__server-option-note">live</span>
                      )}
                    </span>
                    {on && <Icon name="check" />}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <div className="literature-page__body">
        <aside className="literature-page__rail">
          <p className="literature-page__label">browse</p>
          <nav className="literature-page__nav">
            <button
              type="button"
              className={!term && source === 'all' ? 'is-active' : ''}
              onClick={() => {
                setQuery('')
                setSource('all')
              }}
            >
              <Icon name="explore" />
              browse
            </button>
            <button
              type="button"
              className={term ? 'is-active' : ''}
              onClick={() => {
                setQuery((current) => current)
                searchRef.current?.focus()
              }}
            >
              <Icon name="search" />
              search
            </button>
          </nav>

          <p className="literature-page__label literature-page__label--gap">sources</p>
          <nav className="literature-page__nav">
            {SOURCES.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={source === entry.id ? 'is-active' : ''}
                onClick={() => setSource(entry.id)}
              >
                <Icon name={entry.id === 'all' ? 'auto_stories' : 'menu_book'} />
                {entry.label}
              </button>
            ))}
          </nav>

          <p className="literature-page__label literature-page__label--gap">server</p>
          <p className="literature-page__note">
            {server.preference === 'auto'
              ? `Auto picked ${activeServerLabel}. It probes all five BAPI servers and keeps the fastest.`
              : `Pinned to ${activeServerLabel}. Pick Auto to use the fastest BAPI server.`}
          </p>
        </aside>

        <main className="literature-page__main" ref={mainRef}>
          <div className="literature-page__section-head">
            <h2>{heading}</h2>
            <div className="literature-page__section-tools">
              <div className="literature-page__sort">
                <span>sort</span>
                <LitSelect
                  label="Sort titles"
                  value={sort}
                  options={SORT_OPTIONS}
                  variant="sort"
                  onChange={(next) => {
                    if (next === 'adult' && !adultAllowed) {
                      setAgeBlocked(true)
                      return
                    }
                    setAgeBlocked(false)
                    setSort(next as SortMode)
                  }}
                />
              </div>
              <span className="literature-page__count">
                {status === 'loading' ? 'loading…' : status === 'error' ? 'unavailable' : countLabel}
              </span>
            </div>
          </div>

          <div className="literature-page__filters" role="group" aria-label="Source">
            {SOURCES.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={source === entry.id ? 'is-active' : ''}
                onClick={() => setSource(entry.id)}
              >
                {entry.label}
              </button>
            ))}
          </div>

          {!term && (continueEntries.length > 0 || favoriteEntries.length > 0) && (
            <div className="literature-page__shelves">
              {continueEntries.length > 0 && (
                <section className="literature-page__shelf" aria-label="Continue reading">
                  <div className="literature-page__shelf-head">
                    <h3>continue reading</h3>
                    <span>{continueEntries.length}</span>
                  </div>
                  <div className="literature-page__shelf-row">
                    {continueEntries.map((entry) => (
                      <div key={bookLibraryKey(entry.item)} className="literature-page__shelf-item">
                        <button
                          type="button"
                          className="literature-page__shelf-card"
                          onClick={() => resumeBook(entry.item)}
                          title={`Continue ${entry.item.title}`}
                        >
                          <span className="literature-page__shelf-art">
                            <BookCover item={entry.item} className="literature-page__shelf-cover" />
                            <span className="literature-page__shelf-bar" aria-hidden="true">
                              <span
                                style={{
                                  width: `${entry.total > 0 ? Math.min(100, Math.round((entry.page / entry.total) * 100)) : 0}%`,
                                }}
                              />
                            </span>
                          </span>
                          <span className="literature-page__shelf-name">{entry.item.title}</span>
                          <span className="literature-page__shelf-meta">
                            {chapterLabel(entry.chapter)}
                            {entry.total > 0 ? ` · p. ${entry.page}/${entry.total}` : ''}
                          </span>
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {favoriteEntries.length > 0 && (
                <section className="literature-page__shelf" aria-label="Favorites">
                  <div className="literature-page__shelf-head">
                    <h3>favorites</h3>
                    <span>{favoriteEntries.length}</span>
                  </div>
                  <div className="literature-page__shelf-row">
                    {favoriteEntries.map((entry) => (
                      <div key={bookLibraryKey(entry.item)} className="literature-page__shelf-item">
                        <button
                          type="button"
                          className="literature-page__shelf-card"
                          onClick={() => openBook(entry.item)}
                          title={entry.item.title}
                        >
                          <span className="literature-page__shelf-art">
                            <BookCover item={entry.item} className="literature-page__shelf-cover" />
                          </span>
                          <span className="literature-page__shelf-name">{entry.item.title}</span>
                          <span className="literature-page__shelf-meta">
                            {entry.item.source}
                            {entry.item.rating ? ` · ${ratingShort(entry.item.rating)}` : ''}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="literature-page__shelf-remove"
                          aria-label={`Remove ${entry.item.title} from favorites`}
                          title="Remove from favorites"
                          onClick={() => toggleFavorite(entry.item)}
                        >
                          <Icon name="close" />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {ageBlocked && !adultAllowed && (
            <p className="literature-page__message literature-page__age-notice" role="alert">
              {ADULT_BLOCK_MESSAGE}
            </p>
          )}

          {status === 'error' && (
            <p className="literature-page__message">The literature server could not be reached. Try again in a moment.</p>
          )}

          {status === 'empty' && (
            <p className="literature-page__message">
              {notice || (term ? `Nothing matches “${term}”.` : 'Nothing to show here yet.')}
            </p>
          )}

          {status !== 'error' && status !== 'empty' && (
            <>
              {status === 'loading' && items.length === 0 && (
                <div className="literature-page__loading">
                  <img className="literature-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                </div>
              )}
              <div
                className="literature-page__grid"
                ref={gridRef}
                style={
                  expandedLayout
                    ? ({
                        '--lit-expanded-cols': expandedLayout.cols,
                        '--lit-expanded-rows': expandedLayout.rows,
                        '--lit-expanded-min-height': expandedLayout.height ? `${expandedLayout.height}px` : '440px',
                      } as CSSProperties)
                    : undefined
                }
              >
                {visibleItems.map((item) => {
                  if (selected && selected.source === item.source && selected.id === item.id) {
                    return (
                      <ExpandedBook
                        key={`${item.source}-${item.id}`}
                        selected={selected}
                        shown={details ?? selected}
                        description={description}
                        detailsBusy={detailsBusy}
                        mangaDexMatches={mangaDexMatches}
                        mangaDexMatch={mangaDexMatch}
                        mangaDexBusy={mangaDexBusy}
                        onPickMatch={(next) => void useMangaDexMatch(next, selectionRef.current)}
                        chapters={chapters}
                        shownChapters={shownChapters}
                        chapterLanguages={chapterLanguages}
                        chapterLang={chapterLang}
                        onChapterLang={setChapterLang}
                        chaptersState={chaptersState}
                        onOpenChapter={openChapter}
                        onClose={closePreview}
                        singleRow={expandedLayout?.rows === 1}
                        favorite={selectedFavorite}
                        progress={selectedProgress}
                        onToggleFavorite={() => toggleFavorite(details ?? selected)}
                        onResume={() => resumeBook(details ?? selected)}
                      />
                    )
                  }
                  return (
                    <BookCard
                      key={`${item.source}-${item.id}`}
                      item={item}
                      onOpen={() => openBook(item)}
                    />
                  )
                })}
                {status === 'loading' &&
                  Array.from({ length: 10 }, (_, index) => (
                    <span key={`skeleton-${index}`} className="literature-page__skeleton" />
                  ))}
              </div>
              {!term && hasMore && status === 'ready' && (
                <div className="literature-page__more-row" ref={moreRef}>
                  <button
                    type="button"
                    className="literature-page__more"
                    disabled={loadingMore}
                    onClick={() => void loadMore()}
                  >
                    {loadingMore ? 'loading more…' : 'load more'}
                  </button>
                </div>
              )}
            </>
          )}

          <p className="literature-page__attribution">
            Metadata from MangaDex and AniList. Chapters from MangaDex. Credit the scanlation groups.
          </p>
        </main>
      </div>

      {reader && (details ?? selected) && (
        <ReaderOverlay
          item={(details ?? selected)!}
          chapter={reader.chapter}
          pages={reader.pages}
          loading={reader.loading}
          error={reader.error}
          startPage={reader.startPage}
          chapters={shownChapters}
          onOpenChapter={openChapter}
          onClose={() => setReader(null)}
        />
      )}

    </div>
  )
}

function ReaderOptionRow({
  label,
  options,
  value,
  onChange,
  disabled = false,
}: {
  label: string
  options: { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}) {
  return (
    <div className={`literature-reader__setting${disabled ? ' is-disabled' : ''}`}>
      <span className="literature-reader__setting-label">{label}</span>
      <div className="literature-reader__segmented" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={option.value === value ? 'is-active' : ''}
            aria-pressed={option.value === value}
            disabled={disabled}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function ReaderOverlay({
  item,
  chapter,
  pages,
  loading,
  error,
  startPage,
  chapters,
  onOpenChapter,
  onClose,
}: {
  item: BookItem
  chapter: BookChapter
  pages: BookPage[]
  loading: boolean
  error: boolean
  startPage: number
  chapters: BookChapter[]
  onOpenChapter: (chapter: BookChapter, startPage?: number) => void
  onClose: () => void
}) {
  const library = useLiteratureLibrary()
  const settings: ReaderSettings = library.settings
  const [currentPage, setCurrentPage] = useState(Math.max(1, startPage))
  const [panel, setPanel] = useState<'settings' | 'bookmarks' | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const toolsRef = useRef<HTMLDivElement>(null)
  const pendingScrollRef = useRef<number | null>(null)
  const frameRef = useRef<number | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const mode: ReadingMode = settings.mode
  const rtl = settings.direction === 'rtl'
  const paged = mode !== 'scroll'
  const modeRef = useRef(mode)
  modeRef.current = mode
  const total = pages.length
  const pageCount = Math.max(1, total)
  const safePage = Math.min(Math.max(1, currentPage), pageCount)
  const index = chapters.findIndex((entry) => entry.id === chapter.id)
  const prevChapter = index > 0 ? chapters[index - 1] : null
  const nextChapter = index >= 0 && index < chapters.length - 1 ? chapters[index + 1] : null
  const bookmarks = getBookBookmarks(item, library)
  const bookmarked = isBookPageBookmarked(item, chapter.id, safePage, library)
  const label = chapterLabel(chapter)

  const step = mode === 'double' ? 2 : 1
  const spreadStart = mode === 'double' ? (safePage % 2 === 1 ? safePage : Math.max(1, safePage - 1)) : safePage
  const spreadPages: BookPage[] = []
  if (paged && total > 0) {
    spreadPages.push(pages[spreadStart - 1])
    if (mode === 'double' && spreadStart < total) spreadPages.push(pages[spreadStart])
  }
  const canNextPage = paged && (mode === 'double' ? spreadStart + 1 : spreadStart) < total
  const canPrevPage = paged && spreadStart > 1
  const canGoNext = canNextPage || Boolean(nextChapter)
  const canGoPrev = canPrevPage || Boolean(prevChapter)

  function scrollToPending() {
    const target = pendingScrollRef.current
    const root = scrollRef.current
    if (target === null || !root) return
    const node = root.querySelector<HTMLElement>(`[data-reader-page="${target}"]`)
    node?.scrollIntoView({ block: 'start' })
  }

  /* Start each chapter at the requested page as soon as its pages arrive. */
  useEffect(() => {
    if (loading || error || !total) return
    const next = Math.min(Math.max(1, startPage), total)
    setCurrentPage(next)
    if (modeRef.current === 'scroll') {
      pendingScrollRef.current = next > 1 ? next : null
      if (next <= 1) scrollRef.current?.scrollTo({ top: 0 })
    } else {
      pendingScrollRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter.id, loading, error, total, startPage])

  /* Scroll to the saved page once the images around it are in place. */
  useEffect(() => {
    if (mode !== 'scroll' || loading || error || !total || pendingScrollRef.current === null) return undefined
    const first = window.requestAnimationFrame(scrollToPending)
    const retry = window.setTimeout(scrollToPending, 200)
    const release = window.setTimeout(() => {
      pendingScrollRef.current = null
    }, 1600)
    return () => {
      window.cancelAnimationFrame(first)
      window.clearTimeout(retry)
      window.clearTimeout(release)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, loading, error, total, chapter.id])

  /* Switching from paged to scroll: show the page you were on. */
  const prevModeRef = useRef(mode)
  useEffect(() => {
    const previous = prevModeRef.current
    prevModeRef.current = mode
    if (previous === mode || mode !== 'scroll' || loading || error || !total) return
    pendingScrollRef.current = null
    const node = scrollRef.current?.querySelector<HTMLElement>(`[data-reader-page="${safePage}"]`)
    node?.scrollIntoView({ block: 'start' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, loading, error, total])

  /* Save the reading spot whenever the page settles. */
  useEffect(() => {
    if (loading || error || !total) return
    saveBookProgress(item, chapter, safePage, total)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookLibraryKey(item), chapter.id, safePage, total, loading, error])

  useEffect(
    () => () => {
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current)
    },
    [],
  )

  /* Close the open panel on an outside press. */
  useEffect(() => {
    if (!panel) return undefined
    function onPointerDown(event: PointerEvent) {
      if (toolsRef.current?.contains(event.target as Node)) return
      setPanel(null)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [panel])

  function cancelPending() {
    pendingScrollRef.current = null
  }

  function onScroll() {
    if (paged || pendingScrollRef.current !== null || frameRef.current !== null) return
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null
      const root = scrollRef.current
      if (!root) return
      const nodes = root.querySelectorAll<HTMLElement>('[data-reader-page]')
      if (!nodes.length) return
      const box = root.getBoundingClientRect()
      const focus = box.top + box.height * 0.35
      let chosen = 1
      nodes.forEach((node) => {
        const rect = node.getBoundingClientRect()
        const page = Number(node.dataset.readerPage) || 1
        if (rect.top <= focus) chosen = page
      })
      setCurrentPage((current) => (current === chosen ? current : chosen))
    })
  }

  function goNext() {
    if (mode === 'scroll') {
      if (nextChapter) onOpenChapter(nextChapter, 1)
      return
    }
    if (canNextPage) setCurrentPage(spreadStart + step)
    else if (nextChapter) onOpenChapter(nextChapter, 1)
  }

  function goPrev() {
    if (mode === 'scroll') {
      if (prevChapter) onOpenChapter(prevChapter, 1)
      return
    }
    if (canPrevPage) setCurrentPage(Math.max(1, spreadStart - step))
    else if (prevChapter) onOpenChapter(prevChapter, 1)
  }

  function jumpToBookmark(entry: { chapterId: string; page: number }) {
    if (entry.chapterId === chapter.id) {
      const target = Math.min(Math.max(1, entry.page), pageCount)
      setCurrentPage(target)
      if (mode === 'scroll') {
        pendingScrollRef.current = target
        window.requestAnimationFrame(scrollToPending)
        window.setTimeout(() => {
          scrollToPending()
          pendingScrollRef.current = null
        }, 260)
      }
      setPanel(null)
      return
    }
    const targetChapter = chapters.find((entryChapter) => entryChapter.id === entry.chapterId)
    if (!targetChapter) return
    setPanel(null)
    onOpenChapter(targetChapter, entry.page)
  }

  /* Arrow keys flip pages in paged modes and change chapters while scrolling.
     The capture listener runs first so Escape closes a panel before the reader. */
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (panel) setPanel(null)
        else onCloseRef.current()
        return
      }
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      if (panel) return
      const forwardKey = rtl ? 'ArrowLeft' : 'ArrowRight'
      const backKey = rtl ? 'ArrowRight' : 'ArrowLeft'
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (event.key === forwardKey) goNext()
        else goPrev()
      } else if (event.key === 'PageDown') {
        event.preventDefault()
        event.stopImmediatePropagation()
        goNext()
      } else if (event.key === 'PageUp') {
        event.preventDefault()
        event.stopImmediatePropagation()
        goPrev()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  })

  return (
    <div
      className={`literature-reader${paged ? ' is-paged' : ' is-scroll'} is-${mode}${rtl ? ' is-rtl' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <div className="literature-reader__bar">
        <button type="button" className="literature-reader__back" onClick={onClose}>
          <Icon name="arrow_back" />
          back
        </button>
        <div className="literature-reader__identity">
          <span className="literature-reader__title">{item.title}</span>
          <span className="literature-reader__sub">
            {label}
            {total > 0 ? ` · page ${paged ? spreadStart : safePage} / ${total}` : ''}
          </span>
        </div>
        <div className="literature-reader__nav">
          <div className="literature-reader__tools" ref={toolsRef}>
            <button
              type="button"
              className={`literature-reader__tool${bookmarked ? ' is-on' : ''}`}
              aria-label={bookmarked ? 'Remove bookmark from this page' : 'Bookmark this page'}
              aria-pressed={bookmarked}
              title={bookmarked ? 'Remove bookmark' : 'Bookmark this page'}
              disabled={loading || error || !total}
              onClick={() => {
                if (!total) return
                toggleBookBookmark(item, chapter, safePage, label)
              }}
            >
              <Icon name="bookmark" fill={bookmarked} />
            </button>
            <button
              type="button"
              className={`literature-reader__tool${panel === 'bookmarks' ? ' is-on' : ''}`}
              aria-label="Bookmarks"
              aria-expanded={panel === 'bookmarks'}
              title="Bookmarks"
              onClick={() => setPanel((current) => (current === 'bookmarks' ? null : 'bookmarks'))}
            >
              <Icon name="bookmarks" />
              {bookmarks.length > 0 && <span className="literature-reader__tool-count">{bookmarks.length}</span>}
            </button>
            <button
              type="button"
              className={`literature-reader__tool${panel === 'settings' ? ' is-on' : ''}`}
              aria-label="Reader settings"
              aria-expanded={panel === 'settings'}
              title="Reader settings"
              onClick={() => setPanel((current) => (current === 'settings' ? null : 'settings'))}
            >
              <Icon name="tune" />
            </button>

            {panel === 'bookmarks' && (
              <div className="literature-reader__panel literature-reader__panel--bookmarks" role="dialog" aria-label="Bookmarks">
                <div className="literature-reader__panel-head">
                  <span>bookmarks</span>
                  <button
                    type="button"
                    className="literature-reader__panel-close"
                    aria-label="Close bookmarks"
                    onClick={() => setPanel(null)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                {bookmarks.length === 0 && (
                  <p className="literature-reader__panel-note">
                    No bookmarks yet. Use the bookmark button to save a page.
                  </p>
                )}
                {bookmarks.length > 0 && (
                  <div className="literature-reader__bookmark-list">
                    {bookmarks.map((entry) => {
                      const known =
                        entry.chapterId === chapter.id ||
                        chapters.some((entryChapter) => entryChapter.id === entry.chapterId)
                      return (
                        <div key={`${entry.chapterId}:${entry.page}:${entry.at}`} className="literature-reader__bookmark">
                          <button
                            type="button"
                            className="literature-reader__bookmark-hit"
                            disabled={!known}
                            onClick={() => jumpToBookmark(entry)}
                            title={
                              known
                                ? `Go to ${entry.chapterLabel || 'chapter'} page ${entry.page}`
                                : 'This chapter is not in the current list'
                            }
                          >
                            <span className="literature-reader__bookmark-label">
                              {entry.chapterLabel || 'Chapter'}
                            </span>
                            <span className="literature-reader__bookmark-meta">page {entry.page}</span>
                          </button>
                          <button
                            type="button"
                            className="literature-reader__bookmark-remove"
                            aria-label={`Remove bookmark on page ${entry.page}`}
                            title="Remove bookmark"
                            onClick={() => removeBookBookmark(item, entry.chapterId, entry.page, entry.at)}
                          >
                            <Icon name="close" />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {panel === 'settings' && (
              <div className="literature-reader__panel literature-reader__panel--settings" role="dialog" aria-label="Reader settings">
                <div className="literature-reader__panel-head">
                  <span>reader settings</span>
                  <button
                    type="button"
                    className="literature-reader__panel-close"
                    aria-label="Close reader settings"
                    onClick={() => setPanel(null)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                <ReaderOptionRow
                  label="layout"
                  options={READER_MODES}
                  value={mode}
                  onChange={(value) => updateReaderSettings({ mode: value as ReadingMode })}
                />
                <ReaderOptionRow
                  label="page width"
                  options={READER_WIDTHS}
                  value={settings.width}
                  disabled={mode !== 'scroll'}
                  onChange={(value) => updateReaderSettings({ width: value as PageWidth })}
                />
                <ReaderOptionRow
                  label="direction"
                  options={READER_DIRECTIONS}
                  value={settings.direction}
                  onChange={(value) => updateReaderSettings({ direction: value as ReadingDirection })}
                />
                <label className="literature-reader__setting literature-reader__brightness">
                  <span className="literature-reader__setting-label">brightness</span>
                  <input
                    type="range"
                    min={0.4}
                    max={1}
                    step={0.05}
                    value={settings.brightness}
                    aria-label="Brightness"
                    onChange={(event) => updateReaderSettings({ brightness: Number(event.target.value) })}
                  />
                  <span className="literature-reader__brightness-value">
                    {Math.round(settings.brightness * 100)}%
                  </span>
                </label>
              </div>
            )}
          </div>

          <button
            type="button"
            className="literature-reader__step"
            disabled={!prevChapter}
            onClick={() => prevChapter && onOpenChapter(prevChapter, 1)}
          >
            <Icon name="chevron_left" />
            prev
          </button>
          <button
            type="button"
            className="literature-reader__step"
            disabled={!nextChapter}
            onClick={() => nextChapter && onOpenChapter(nextChapter, 1)}
          >
            next
            <Icon name="chevron_right" />
          </button>
        </div>
      </div>

      {paged && total > 0 && !loading && !error && (
        <>
          <button
            type="button"
            className="literature-reader__flip literature-reader__flip--left"
            onClick={rtl ? goNext : goPrev}
            disabled={rtl ? !canGoNext : !canGoPrev}
            aria-label={rtl ? 'Next page' : 'Previous page'}
          >
            <Icon name={rtl ? 'chevron_right' : 'chevron_left'} />
          </button>
          <button
            type="button"
            className="literature-reader__flip literature-reader__flip--right"
            onClick={rtl ? goPrev : goNext}
            disabled={rtl ? !canGoPrev : !canGoNext}
            aria-label={rtl ? 'Previous page' : 'Next page'}
          >
            <Icon name={rtl ? 'chevron_left' : 'chevron_right'} />
          </button>
        </>
      )}

      <div
        ref={scrollRef}
        className={`literature-reader__scroll${paged ? ' is-paged' : ''} is-${mode} width-${settings.width}${rtl ? ' is-rtl' : ''}`}
        onScroll={paged ? undefined : onScroll}
        onPointerDown={cancelPending}
        onWheel={cancelPending}
        onTouchStart={cancelPending}
        style={{ '--reader-brightness': settings.brightness } as CSSProperties}
      >
        {loading && (
          <div className="literature-reader__loading">
            <img src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
            <span>Loading pages…</span>
          </div>
        )}
        {error && !loading && (
          <p className="literature-reader__error">Could not load this chapter. Try another chapter.</p>
        )}
        {!loading && !error && total === 0 && (
          <p className="literature-reader__error">This chapter has no pages.</p>
        )}
        {!loading &&
          !error &&
          total > 0 &&
          (mode === 'scroll'
            ? pages.map((page, position) => {
                const number = position + 1
                return (
                  <div
                    key={`${chapter.id}-${page.index}-${number}`}
                    className="literature-reader__page-wrap"
                    data-reader-page={number}
                  >
                    <img
                      className="literature-reader__page"
                      src={page.proxy}
                      alt={`Page ${number}`}
                      loading={number === 1 || number === startPage || number === safePage ? 'eager' : 'lazy'}
                      draggable={false}
                      onLoad={() => {
                        if (pendingScrollRef.current !== null) scrollToPending()
                      }}
                    />
                    <span className="literature-reader__page-number" aria-hidden="true">
                      {number}
                    </span>
                  </div>
                )
              })
            : spreadPages.map((page, offset) => (
                <img
                  key={`${chapter.id}-${page.index}-${spreadStart + offset}`}
                  className="literature-reader__page"
                  src={page.proxy}
                  alt={`Page ${spreadStart + offset}`}
                  loading="eager"
                  draggable={false}
                />
              )))}
      </div>

      {paged && total > 0 && !loading && !error && (
        <div className="literature-reader__pager" aria-live="polite">
          <span>
            {spreadStart}
            {mode === 'double' && spreadStart < total ? `–${Math.min(spreadStart + 1, total)}` : ''} / {total}
          </span>
        </div>
      )}
    </div>
  )
}

function BookCover({ item, className }: { item: BookItem; className: string }) {
  const [broken, setBroken] = useState(false)
  const src = coverUrl(item.cover)

  useEffect(() => {
    setBroken(false)
  }, [item.id, item.cover])

  if (!src || broken) {
    return (
      <span className={`${className} ${className}--empty`}>
        <Icon name="menu_book" />
      </span>
    )
  }
  return <img className={className} src={src} alt="" loading="lazy" draggable={false} onError={() => setBroken(true)} />
}

type SelectOption = { value: string; label: string }

/* Custom dropdown: a pill button and its own list, so the menu matches the
   page theme instead of the browser's native select menu. */
function LitSelect({
  value,
  options,
  onChange,
  label,
  variant = 'sort',
  disabled = false,
  placeholder = '',
}: {
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  label: string
  variant?: 'sort' | 'lang' | 'match'
  disabled?: boolean
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [menuStyle, setMenuStyle] = useState<CSSProperties | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const current = options.find((option) => option.value === value)

  /* Keep the menu inside the window and on top of scrollable panels. */
  useLayoutEffect(() => {
    if (!open) {
      setMenuStyle(null)
      return undefined
    }
    function place() {
      const button = wrapRef.current?.querySelector<HTMLButtonElement>('.literature-page__select-button')
      if (!button) return
      const rect = button.getBoundingClientRect()
      const width = variant === 'match' ? rect.width : Math.max(rect.width, variant === 'sort' ? 220 : 180)
      const rawLeft = variant === 'sort' ? rect.right - width : rect.left
      const left = Math.max(8, Math.min(rawLeft, window.innerWidth - width - 8))
      const below = window.innerHeight - rect.bottom - 8
      const above = rect.top - 8
      const placeAbove = below < 160 && above > below
      const maxHeight = Math.min(260, placeAbove ? above : below)
      setMenuStyle(
        placeAbove
          ? { left, bottom: window.innerHeight - rect.top + 6, width, maxHeight }
          : { left, top: rect.bottom + 6, width, maxHeight },
      )
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, variant])

  useEffect(() => {
    if (!open) return undefined
    function onPointerDown(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [open])

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  return (
    <div
      className={`literature-page__select literature-page__select--${variant}${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''}`}
      ref={wrapRef}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation()
          setOpen(false)
        }
      }}
    >
      <button
        type="button"
        className="literature-page__select-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        disabled={disabled}
        onClick={() => setOpen((next) => !next)}
      >
        <span className="literature-page__select-value">{current?.label ?? placeholder}</span>
        <Icon name="expand_more" className="literature-page__select-chevron" />
      </button>
      {open && menuStyle && (
        <div className="literature-page__select-menu" role="listbox" aria-label={label} style={menuStyle}>
          {options.map((option) => {
            const on = option.value === value
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={on}
                className={`literature-page__select-option${on ? ' is-on' : ''}`}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                }}
              >
                <span className="literature-page__select-option-label">{option.label}</span>
                {on && <Icon name="check" className="literature-page__select-check" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

type ExpandedBookProps = {
  selected: BookItem
  singleRow: boolean
  shown: BookItem
  description: string
  detailsBusy: boolean
  mangaDexMatches: BookItem[]
  mangaDexMatch: { id: string; title: string } | null
  mangaDexBusy: boolean
  onPickMatch: (next: BookItem) => void
  chapters: BookChapter[]
  shownChapters: BookChapter[]
  chapterLanguages: string[]
  chapterLang: string
  onChapterLang: (value: string) => void
  chaptersState: 'idle' | 'ready' | 'empty' | 'none' | 'error'
  onOpenChapter: (chapter: BookChapter) => void
  onClose: () => void
  favorite: boolean
  progress: BookProgress | null
  onToggleFavorite: () => void
  onResume: () => void
}

function ExpandedBook({
  selected,
  singleRow,
  shown,
  description,
  detailsBusy,
  mangaDexMatches,
  mangaDexMatch,
  mangaDexBusy,
  onPickMatch,
  chapters,
  shownChapters,
  chapterLanguages,
  chapterLang,
  onChapterLang,
  chaptersState,
  onOpenChapter,
  onClose,
  favorite,
  progress,
  onToggleFavorite,
  onResume,
}: ExpandedBookProps) {
  return (
    <article
      className={`literature-page__expanded${singleRow ? ' is-single-row' : ''}`}
      role="region"
      aria-label={shown.title}
      data-book-key={`${selected.source}-${selected.id}`}
    >
      <div className="literature-page__expanded-inner">
        <button type="button" className="literature-page__sheet-close" onClick={onClose} aria-label="Collapse book">
          <Icon name="close" />
        </button>

        <div className="literature-page__expanded-media">
          <BookCover item={shown} className="literature-page__poster" />
        </div>

        <div className="literature-page__expanded-info">
          <h2 className="literature-page__expanded-title">{shown.title}</h2>

          <div className="literature-page__chips">
            <span className="literature-page__chip">{shown.source}</span>
            {shown.year ? <span className="literature-page__chip">{shown.year}</span> : null}
            {shown.status ? <span className="literature-page__chip">{shown.status}</span> : null}
            {shown.score ? <span className="literature-page__chip">{shown.score}%</span> : null}
            {shown.rating ? (
              <span className="literature-page__chip" title={shown.rating}>
                {ratingShort(shown.rating)}
              </span>
            ) : null}
            {shown.chapters ? <span className="literature-page__chip">{shown.chapters} chapters</span> : null}
            {shown.format ? <span className="literature-page__chip">{shown.format}</span> : null}
          </div>

          {shown.authors && shown.authors.length > 0 && (
            <p className="literature-page__byline">{shown.authors.join(', ')}</p>
          )}

          <p className="literature-page__overview">
            {description || (detailsBusy ? 'Loading details…' : 'No description available yet.')}
          </p>

          {shown.genres && shown.genres.length > 0 && (
            <div className="literature-page__genres">
              {shown.genres.slice(0, 8).map((genre) => (
                <span key={genre} className="literature-page__genre">
                  {genre}
                </span>
              ))}
            </div>
          )}

          {selected.source !== 'mangadex' && (mangaDexMatches.length > 0 || mangaDexBusy) && (
            <div className="literature-page__match">
              <span>MangaDex match</span>
              <LitSelect
                label="MangaDex match"
                value={mangaDexMatch?.id ?? ''}
                placeholder="Finding chapters…"
                disabled={mangaDexBusy}
                variant="match"
                options={mangaDexMatches.map((entry) => ({ value: entry.id, label: entry.title }))}
                onChange={(id) => {
                  const next = mangaDexMatches.find((entry) => entry.id === id)
                  if (next) onPickMatch(next)
                }}
              />
            </div>
          )}

          {mangaDexBusy && chapters.length === 0 && (
            <p className="literature-page__message">Finding chapters on MangaDex…</p>
          )}

          {chaptersState === 'ready' && (
            <div className="literature-page__chapters">
              <div className="literature-page__chapters-head">
                <span>
                  chapters · {shownChapters.length}
                  {shownChapters.length !== chapters.length ? ` of ${chapters.length}` : ''}
                  {selected.source !== 'mangadex' ? ' · via MangaDex' : ''}
                </span>
                {chapterLanguages.length > 1 && (
                  <div className="literature-page__lang">
                    <span>language</span>
                    <LitSelect
                      label="Filter chapter language"
                      value={chapterLang}
                      variant="lang"
                      options={[
                        { value: 'all', label: 'all languages' },
                        ...chapterLanguages.map((lang) => ({ value: lang, label: languageLabel(lang) })),
                      ]}
                      onChange={onChapterLang}
                    />
                  </div>
                )}
              </div>
              <div className="literature-page__chapter-list">
                {shownChapters.map((chapter) => (
                  <button
                    key={chapter.id}
                    type="button"
                    className="literature-page__chapter"
                    onClick={() => onOpenChapter(chapter)}
                  >
                    <span className="literature-page__chapter-title">
                      {chapterLabel(chapter)}
                      {progress?.chapter.id === chapter.id && (
                        <span className="literature-page__chapter-resume">
                          resume{progress.page > 0 ? ` · p. ${progress.page}` : ''}
                        </span>
                      )}
                    </span>
                    <span className="literature-page__chapter-meta">
                      {[
                        chapter.pages ? `${chapter.pages} pages` : '',
                        chapter.language ? chapter.language.toUpperCase() : '',
                        chapter.group ?? '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {chaptersState === 'empty' && (
            <p className="literature-page__message">No readable chapters on MangaDex for this title yet.</p>
          )}
          {chaptersState === 'error' && (
            <p className="literature-page__message">Could not load chapters. Try again in a moment.</p>
          )}
          {chaptersState === 'none' && (
            <p className="literature-page__message">
              No MangaDex match was found for this title yet. Chapters come from MangaDex only.
            </p>
          )}

          <div className="literature-page__actions">
            {chaptersState === 'ready' && shownChapters[0] && (
              <>
                {progress && (
                  <button type="button" className="literature-page__read" onClick={onResume}>
                    <Icon name="auto_stories" />
                    continue · {chapterLabel(progress.chapter)}
                    {progress.total > 0 ? ` · p. ${progress.page}` : ''}
                  </button>
                )}
                {(!progress || progress.chapter.id !== shownChapters[0].id) && (
                  <button
                    type="button"
                    className={`literature-page__read${progress ? ' literature-page__read--ghost' : ''}`}
                    onClick={() => onOpenChapter(shownChapters[0])}
                  >
                    <Icon name="menu_book" />
                    read first chapter
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              className={`literature-page__favorite${favorite ? ' is-on' : ''}`}
              aria-pressed={favorite}
              onClick={onToggleFavorite}
              title={favorite ? 'Remove from favorites' : 'Add to favorites'}
            >
              <Icon name="favorite" fill={favorite} />
              {favorite ? 'favorited' : 'favorite'}
            </button>
            {detailsBusy && <span className="literature-page__hint">loading details…</span>}
          </div>
        </div>
      </div>
    </article>
  )
}

function BookCard({ item, onOpen }: { item: BookItem; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="literature-page__card"
      data-book-key={`${item.source}-${item.id}`}
      onClick={onOpen}
      title={item.title}
    >
      <span className="literature-page__card-art">
        <BookCover item={item} className="literature-page__card-image" />
        {item.score ? <span className="literature-page__badge">{item.score}%</span> : null}
      </span>
      <span className="literature-page__card-name">{item.title}</span>
      <span className="literature-page__card-meta">
        {item.source}
        {item.rating ? ` · ${ratingShort(item.rating)}` : ''}
      </span>
    </button>
  )
}
