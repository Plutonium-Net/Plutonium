import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import Icon from '@/ui/icon'
import { useBookServer } from '@/legacy/hooks/use-book-server'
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
} from '@/legacy/lib/books/api'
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

  function openChapter(chapter: BookChapter) {
    setReader({ chapter, pages: [], loading: true, error: false })
    loadChapterPages(chapter.id)
      .then((result) => {
        setReader({ chapter, pages: result.pages, loading: false, error: result.pages.length === 0 })
      })
      .catch(() => {
        setReader({ chapter, pages: [], loading: false, error: true })
      })
  }

  function closePreview() {
    captureGridRects()
    selectionRef.current += 1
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

      {reader && (
        <div className="literature-reader" role="dialog" aria-modal="true" aria-label={chapterLabel(reader.chapter)}>
          <div className="literature-reader__bar">
            <button type="button" className="literature-reader__back" onClick={() => setReader(null)}>
              <Icon name="arrow_back" />
              back
            </button>
            <div className="literature-reader__identity">
              <span className="literature-reader__title">{shown?.title ?? selected?.title ?? 'Chapter'}</span>
              <span className="literature-reader__sub">{chapterLabel(reader.chapter)}</span>
            </div>
            <div className="literature-reader__nav">
              {(() => {
                const index = shownChapters.findIndex((chapter) => chapter.id === reader.chapter.id)
                const prev = index > 0 ? shownChapters[index - 1] : null
                const next = index >= 0 && index < shownChapters.length - 1 ? shownChapters[index + 1] : null
                return (
                  <>
                    <button
                      type="button"
                      className="literature-reader__step"
                      disabled={!prev}
                      onClick={() => prev && openChapter(prev)}
                    >
                      <Icon name="chevron_left" />
                      prev
                    </button>
                    <button
                      type="button"
                      className="literature-reader__step"
                      disabled={!next}
                      onClick={() => next && openChapter(next)}
                    >
                      next
                      <Icon name="chevron_right" />
                    </button>
                  </>
                )
              })()}
            </div>
          </div>

          <div className="literature-reader__scroll">
            {reader.loading && (
              <div className="literature-reader__loading">
                <img src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                <span>Loading pages…</span>
              </div>
            )}
            {reader.error && !reader.loading && (
              <p className="literature-reader__error">Could not load this chapter. Try another chapter.</p>
            )}
            {!reader.loading &&
              !reader.error &&
              reader.pages.map((page) => (
                <img
                  key={`${reader.chapter.id}-${page.index}`}
                  className="literature-reader__page"
                  src={page.proxy}
                  alt={`Page ${page.index}`}
                  loading="lazy"
                  draggable={false}
                />
              ))}
          </div>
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
                    <span className="literature-page__chapter-title">{chapterLabel(chapter)}</span>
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
              <button type="button" className="literature-page__read" onClick={() => onOpenChapter(shownChapters[0])}>
                <Icon name="menu_book" />
                read first chapter
              </button>
            )}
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
