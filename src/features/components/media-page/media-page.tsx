import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import Icon from '@/ui/icon'
import { ADULT_BLOCK_MESSAGE, useAdultAllowed } from '@/lib/adult-content'
import { usePresenceActivity } from '@/features/hooks/use-presence-activity'
import { useHideCursor } from '@/lib/custom-cursor'
import { useMediaLibrary } from '@/features/hooks/use-media-library'
import { useWatchParty } from '@/features/hooks/use-watch-party'
import WatchPartyButton from '@/features/components/watch-party/watch-party'
import {
  isEpisodeWatched,
  isInWatchlist,
  mediaKey,
  nextEpisode,
  recordWatch,
  removeContinue,
  setEpisodeWatched,
  toggleWatchlist,
  type ContinueEntry,
} from '@/features/lib/media-library'
import { hostSetWatch, hostStartTogether, watchPartyLocalStart } from '@/features/lib/watch-party'
import {
  KIND_LABEL,
  SEARCH_HINT,
  isAdultCert,
  loadCatalog,
  loadDetails,
  loadEpisodes,
  posterUrl,
  searchCatalog,
  vidcoreUrl,
  type MediaDetails,
  type MediaEpisode,
  type MediaItem,
  type MediaKind,
} from '@/features/lib/media'
import './media-page.css'

const SECTIONS: { kind: MediaKind; label: string }[] = [
  { kind: 'movie', label: 'movies' },
  { kind: 'tv', label: 'tv shows' },
  { kind: 'anime', label: 'anime' },
]

const MEDIA_KINDS: MediaKind[] = ['movie', 'tv', 'anime']

/* Singular section name used by the wrong-section hint. */
const SECTION_WORD: Record<MediaKind, string> = {
  movie: 'movie',
  tv: 'TV show',
  anime: 'anime',
}

const MATCH_MIN = 0.34

function normalizeTitle(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function editDistance(a: string, b: string) {
  const rows = a.length + 1
  const cols = b.length + 1
  let prev = Array.from({ length: cols }, (_, index) => index)
  for (let i = 1; i < rows; i += 1) {
    const next = [i]
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + cost)
    }
    prev = next
  }
  return prev[cols - 1]
}

function tokenScore(queryToken: string, titleToken: string) {
  if (queryToken === titleToken) return 1
  const longest = Math.max(queryToken.length, titleToken.length)
  if (longest < 3) return 0
  if (queryToken.length >= 4 && titleToken.startsWith(queryToken)) return 0.9
  if (titleToken.length >= 4 && queryToken.startsWith(titleToken)) return 0.9
  if (queryToken.length >= 4 && titleToken.includes(queryToken)) return 0.85
  if (titleToken.length >= 4 && queryToken.includes(titleToken)) return 0.85
  if (longest < 4) return 0
  const similarity = 1 - editDistance(queryToken, titleToken) / longest
  return similarity >= 0.7 ? similarity : 0
}

/* Broad fuzzy match, so lowercase, partial or mistyped queries still count.
   Score is how much of the query matches, scaled by how much of the title
   the query covers (a short exact title beats a long title that contains it). */
function titleScore(query: string, title: string) {
  const q = normalizeTitle(query)
  const t = normalizeTitle(title)
  if (!q || !t) return 0
  if (q === t) return 1
  const qTokens = q.split(' ')
  const tTokens = t.split(' ')
  if (!qTokens.some((token) => token.length >= 3)) return 0
  const joinedQ = qTokens.join('')
  const joinedT = tTokens.join('')
  const joinedMatch = joinedQ.length >= 4 && joinedT.includes(joinedQ)
  let total = 0
  for (const qt of qTokens) {
    let best = joinedMatch ? 1 : 0
    for (const tt of tTokens) best = Math.max(best, tokenScore(qt, tt))
    total += best
  }
  const coverage = total / qTokens.length
  const precision = qTokens.length / Math.max(qTokens.length, tTokens.length)
  return coverage * precision
}

function bestTitleMatch(items: MediaItem[], query: string) {
  let best: MediaItem | null = null
  let score = 0
  for (const item of items) {
    const value = titleScore(query, item.name)
    if (value > score) {
      score = value
      best = item
    }
  }
  return { score, item: best }
}

type SectionHint = { kind: MediaKind; query: string | null }

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="10.8" cy="10.8" r="5.6" />
    <path d="m15.2 15.2 4 4" />
  </svg>
)

const CloseIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="m6.6 6.6 10.8 10.8M17.4 6.6 6.6 17.4" />
  </svg>
)

const PlayIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7.8 5.1a1 1 0 0 1 1.5-.87l10.2 6.03a1 1 0 0 1 0 1.74L9.3 18.97a1 1 0 0 1-1.5-.87z" fill="currentColor" />
  </svg>
)

const FilmIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="3.4" y="5.4" width="17.2" height="13.2" rx="2.2" />
    <path d="M8.2 5.4v13.2M15.8 5.4v13.2M3.4 12h17.2" />
  </svg>
)

const TvIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="3.4" y="6.6" width="17.2" height="11.4" rx="2.2" />
    <path d="m9 3.6 3 3 3-3" strokeLinecap="round" />
  </svg>
)

const SparkIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 3.6l1.9 4.9 4.9 1.9-4.9 1.9L12 17.2l-1.9-4.9L5.2 10.4l4.9-1.9z" />
    <path d="M18.4 15.4l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z" />
  </svg>
)

/* US age ratings TMDB answers for each section. */
const AGE_FILTERS: Record<MediaKind, string[]> = {
  movie: ['G', 'PG', 'PG-13', 'R', 'NC-17'],
  tv: ['TV-Y', 'TV-Y7', 'TV-G', 'TV-PG', 'TV-14', 'TV-MA'],
  anime: ['TV-Y', 'TV-Y7', 'TV-G', 'TV-PG', 'TV-14', 'TV-MA'],
}

const SECTION_ICON: Record<MediaKind, () => React.JSX.Element> = {
  movie: FilmIcon,
  tv: TvIcon,
  anime: SparkIcon,
}

type ExpandedLayout = { cols: number; rows: number; height: number | null }

export default function MediaPage({
  initialKind = 'movie',
  initialQuery = '',
}: {
  initialKind?: MediaKind
  initialQuery?: string
}) {
  const [kind, setKind] = useState<MediaKind>(initialKind)
  const [cert, setCert] = useState<string | null>(null)
  const [query, setQuery] = useState(initialQuery)
  const [items, setItems] = useState<MediaItem[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty' | 'error'>('loading')
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [busy, setBusy] = useState(false)
  const adultAllowed = useAdultAllowed()
  const [adultNotice, setAdultNotice] = useState(false)

  const [sectionHint, setSectionHint] = useState<SectionHint | null>(null)
  const [preview, setPreview] = useState<MediaDetails | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [season, setSeason] = useState(1)
  const [episode, setEpisode] = useState(1)
  const [episodes, setEpisodes] = useState<MediaEpisode[]>([])
  const [playing, setPlaying] = useState<{ item: MediaDetails; season: number; episode: number } | null>(null)
  useHideCursor(!!playing, 'media')
  const library = useMediaLibrary()
  const party = useWatchParty()
  const partyItemKey = party.state ? mediaKey(party.state.item) : ''
  const resumeRef = useRef<{ key: string; season: number; episode: number } | null>(null)

  const sentinelRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const pendingBeforeRef = useRef<Map<string, DOMRect> | null>(null)
  const selectionRef = useRef(0)
  const [expandedLayout, setExpandedLayout] = useState<ExpandedLayout | null>(null)
  const previewKey = preview ? `${preview.kind}-${preview.id}` : ''

  useEffect(() => {
    setKind(initialKind)
    setCert(null)
  }, [initialKind])

  useEffect(() => {
    setQuery(initialQuery)
  }, [initialQuery])

  useEffect(() => {
    if (adultAllowed) {
      setAdultNotice(false)
      return
    }
    setCert((current) => (current && isAdultCert(current) ? null : current))
    setPreview((current) => (current && isAdultCert(current.cert) ? null : current))
    setPlaying((current) => (current && isAdultCert(current.item.cert) ? null : current))
  }, [adultAllowed])

  usePresenceActivity(
    playing
      ? {
          kind: 'media',
          id: playing.item.id,
          title: playing.item.name,
          mediaKind: playing.item.kind,
          ...(playing.item.kind === 'movie' ? {} : { season: playing.season, episode: playing.episode }),
        }
      : null,
  )

  useEffect(() => {
    let alive = true
    setStatus('loading')
    setBusy(true)
    setSectionHint(null)
    const needle = query.trim()
    const timer = window.setTimeout(
      () => {
        if (!needle) {
          loadCatalog(kind, 1, cert, adultAllowed)
            .then((list) => {
              if (!alive) return
              setItems(list)
              setPage(1)
              setHasMore(list.length > 0)
              setStatus(list.length ? 'ready' : 'empty')
            })
            .catch(() => {
              if (!alive) return
              setItems([])
              setStatus('error')
            })
            .finally(() => {
              if (alive) setBusy(false)
            })
          return
        }
        searchCatalog(kind, needle, adultAllowed)
          .then(async (list) => {
            if (!alive) return
            setItems(list)
            setPage(1)
            setHasMore(false)
            setStatus(list.length ? 'ready' : 'empty')
            /* When this section has no close title match, check the other
               sections so a slightly wrong search still gets a hint. */
            const currentScore = bestTitleMatch(list, needle).score
            const otherKinds = MEDIA_KINDS.filter((entry) => entry !== kind)
            const found = await Promise.all(
              otherKinds.map(async (other) => {
                const items = await searchCatalog(other, needle, adultAllowed).catch(
                  () => [] as MediaItem[],
                )
                let match = bestTitleMatch(items, needle)
                /* TMDB search fails on typos. Check the popular catalog too,
                   then match its titles with the broad fuzzy score. */
                if (match.score < MATCH_MIN) {
                  const catalog = await loadCatalog(other, 1, null, adultAllowed).catch(
                    () => [] as MediaItem[],
                  )
                  const catalogMatch = bestTitleMatch(catalog, needle)
                  if (catalogMatch.score > match.score) match = catalogMatch
                }
                return { other, items, score: match.score, item: match.item }
              }),
            )
            if (!alive) return
            const ranked = found.sort((a, b) => b.score - a.score)
            const top = ranked[0]
            if (!top) return
            /* Show the hint when another section has a strong match, even if
               this section also has results. A missed hint is worse. */
            const strongOther = top.score >= 0.85
            const betterHere = top.score >= MATCH_MIN && top.score > currentScore + 0.12
            const emptyHere = list.length === 0 && top.items.length > 0
            if (strongOther || betterHere || emptyHere) {
              const fix =
                top.item && titleScore(needle, top.item.name) < 0.95 ? top.item.name : null
              setSectionHint({ kind: top.other, query: fix })
            }
          })
          .catch(() => {
            if (!alive) return
            setItems([])
            setStatus('error')
          })
          .finally(() => {
            if (alive) setBusy(false)
          })
      },
      needle ? 320 : 0,
    )
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [kind, query, cert, adultAllowed])

  useEffect(() => {
    if (query.trim() || !hasMore || busy) return
    const node = sentinelRef.current
    if (!node) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return
        setBusy(true)
        loadCatalog(kind, page + 1, cert, adultAllowed)
          .then((next) => {
            setItems((current) => [...current, ...next.filter((item) => !current.some((seen) => seen.id === item.id))])
            setPage((current) => current + 1)
            if (!next.length) setHasMore(false)
          })
          .catch(() => setHasMore(false))
          .finally(() => setBusy(false))
      },
      { rootMargin: '600px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [kind, page, hasMore, busy, query, cert, adultAllowed])

  function measureGridLayout(): ExpandedLayout | null {
    const grid = gridRef.current
    if (!grid) return null
    const card = grid.querySelector<HTMLElement>('.media-page__card')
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
    const cards = [...grid.querySelectorAll<HTMLElement>('[data-media-key]')]
    cards.forEach((el) => el.getAnimations().forEach((animation) => animation.cancel()))
    const rects = new Map<string, DOMRect>()
    cards.forEach((el) => {
      const key = el.dataset.mediaKey
      if (key) rects.set(key, el.getBoundingClientRect())
    })
    pendingBeforeRef.current = rects
  }

  function openPreview(item: MediaItem, resume?: { season: number; episode: number }) {
    captureGridRects()
    const layout = measureGridLayout()
    const token = ++selectionRef.current
    const key = mediaKey(item)
    resumeRef.current = resume ? { key, season: resume.season, episode: resume.episode } : null
    setExpandedLayout(layout)
    setPreviewBusy(true)
    setSeason(resume?.season ?? 1)
    setEpisode(resume?.episode ?? 1)
    setEpisodes([])
    setPreview({ ...item, cert: '', runtime: '', seasons: [] })
    loadDetails(item)
      .then((details) => {
        if (token !== selectionRef.current) return
        if (!adultAllowed && isAdultCert(details.cert)) {
          closePreview()
          setAdultNotice(true)
          return
        }
        setPreview(details)
        const pending = resumeRef.current
        if (pending && pending.key === key) {
          const seasonExists =
            details.kind === 'movie' || details.seasons.some((entry) => entry.number === pending.season)
          if (seasonExists) {
            setSeason(pending.season)
            setEpisode(pending.episode)
          } else if (details.seasons[0]) {
            resumeRef.current = null
            setSeason(details.seasons[0].number)
            setEpisode(1)
          }
        } else {
          const first = details.seasons[0]?.number
          if (first) setSeason(first)
        }
      })
      .catch(() => {
        if (token !== selectionRef.current) return
        setPreview({ ...item, cert: 'NR', runtime: '', seasons: [] })
      })
      .finally(() => {
        if (token === selectionRef.current) setPreviewBusy(false)
      })
  }

  function closePreview() {
    captureGridRects()
    selectionRef.current += 1
    resumeRef.current = null
    setExpandedLayout(null)
    setPreview(null)
    setPreviewBusy(false)
  }

  function watchPreview() {
    if (!preview) return
    if (isAdultCert(preview.cert) && !adultAllowed) {
      closePreview()
      setAdultNotice(true)
      return
    }
    const watchSeason = preview.kind === 'movie' ? 0 : Math.max(1, season)
    const watchEpisode = preview.kind === 'movie' ? 0 : Math.max(1, episode)
    void document.documentElement.requestFullscreen?.().catch(() => {})
    recordWatch(preview, watchSeason, watchEpisode, preview.seasons)
    if (party.role === 'host' && party.state && mediaKey(party.state.item) === mediaKey(preview)) {
      void hostSetWatch(Math.max(1, watchSeason), Math.max(1, watchEpisode))
    }
    setPlaying({ item: preview, season, episode })
    closePreview()
  }

  /* Guests follow the host: the player opens on the shared title and episode. */
  useEffect(() => {
    if (party.role !== 'guest' || !party.state) return
    const shared = party.state.item
    const sharedSeason = shared.kind === 'movie' ? 0 : Math.max(1, party.state.season)
    const sharedEpisode = shared.kind === 'movie' ? 0 : Math.max(1, party.state.episode)
    setPlaying((current) => {
      if (
        current &&
        mediaKey(current.item) === mediaKey(shared) &&
        current.season === sharedSeason &&
        current.episode === sharedEpisode
      ) {
        return current
      }
      const details: MediaDetails = {
        id: shared.id,
        kind: shared.kind,
        name: shared.name,
        year: shared.year,
        rating: shared.rating,
        posterPath: shared.posterPath,
        overview: shared.overview,
        cert: shared.cert,
        runtime: shared.runtime,
        seasons: shared.seasons ?? [],
      }
      return { item: details, season: sharedSeason, episode: sharedEpisode }
    })
  }, [party.role, partyItemKey, party.state?.season, party.state?.episode, party.state?.startAt])

  function openContinue(entry: ContinueEntry) {
    if (entry.item.kind === 'movie' || entry.season <= 0) openPreview(entry.item)
    else openPreview(entry.item, { season: entry.season, episode: entry.episode })
  }

  function playNextEpisode() {
    if (!playing || playing.item.kind === 'movie') return
    const next = nextEpisode(playing.item.seasons, playing.season, playing.episode)
    if (!next) return
    setEpisodeWatched(playing.item, playing.season, playing.episode, true, playing.item.seasons)
    recordWatch(playing.item, next.season, next.episode, playing.item.seasons)
    if (party.role === 'host' && party.state && mediaKey(party.state.item) === mediaKey(playing.item)) {
      void hostSetWatch(next.season, next.episode)
    }
    setPlaying({ item: playing.item, season: next.season, episode: next.episode })
  }

  useEffect(() => {
    if (!preview || preview.kind === 'movie' || !preview.seasons.length) return
    let alive = true
    setEpisodes([])
    loadEpisodes(preview.id, season)
      .then((list) => {
        if (!alive) return
        setEpisodes(list)
        const pending = resumeRef.current
        const resumeEpisode =
          pending && preview && pending.key === mediaKey(preview) && pending.season === season
            ? pending.episode
            : 1
        setEpisode(resumeEpisode)
      })
      .catch(() => {
        if (alive) setEpisodes([])
      })
    return () => {
      alive = false
    }
  }, [preview?.id, preview?.kind, season, preview?.seasons.length])

  useEffect(() => {
    if (!preview) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') closePreview()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview])

  /* Size the expanded card four cards wide by two rows tall when the grid
     fits four columns, or three cards wide by one row in a three-column grid. */
  useEffect(() => {
    const grid = gridRef.current
    if (!preview || !grid) {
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
  }, [previewKey])

  /* FLIP animation: move cards from their old grid positions to their new ones. */
  useLayoutEffect(() => {
    const before = pendingBeforeRef.current
    pendingBeforeRef.current = null
    const grid = gridRef.current
    if (!before || !grid) return
    grid.querySelectorAll<HTMLElement>('[data-media-key]').forEach((el) => {
      const key = el.dataset.mediaKey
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
  }, [previewKey])

  const adult = useMemo(() => (preview ? isAdultCert(preview.cert) : false), [preview])
  const countLabel = query.trim() ? `${items.length} results` : `${items.length} titles`
  const sectionLabel = SECTIONS.find((section) => section.kind === kind)?.label ?? ''
  const continueItems = library.continueWatching.filter((entry) => adultAllowed || !isAdultCert(entry.cert ?? ''))
  const watchlistItems = library.watchlist.filter((entry) => adultAllowed || !isAdultCert(entry.cert ?? ''))
  const previewInWatchlist = preview ? isInWatchlist(preview, library) : false
  const previewEpisodeWatched = preview ? isEpisodeWatched(preview, season, episode, library) : false
  const previewWatchedEpisodes = new Set(
    preview
      ? (library.watched[mediaKey(preview)] ?? [])
          .filter((entry) => entry.season === season)
          .map((entry) => entry.episode)
      : [],
  )
  const playingNext =
    playing && playing.item.kind !== 'movie'
      ? nextEpisode(playing.item.seasons, playing.season, playing.episode)
      : null
  const partyInPlayer = Boolean(
    party.role && party.state && playing && mediaKey(party.state.item) === mediaKey(playing.item),
  )

  return (
    <div className="media-page">
      <div className="media-page__top">
        <label className="media-page__search">
          <span className="media-page__search-icon" aria-hidden="true">
            <SearchIcon />
          </span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={SEARCH_HINT[kind]}
            aria-label={SEARCH_HINT[kind]}
            autoComplete="off"
            spellCheck={false}
          />
          {query.length > 0 && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search">
              <CloseIcon />
            </button>
          )}
        </label>
        <div className="media-page__party">
          <WatchPartyButton item={preview} season={Math.max(1, season)} episode={Math.max(1, episode)} />
        </div>
      </div>

      <div className="media-page__body">
        <aside className="media-page__rail">
          <p className="media-page__label">sections</p>
          <nav className="media-page__nav">
            {SECTIONS.map((section) => {
              const Icon = SECTION_ICON[section.kind]
              return (
                <button
                  key={section.kind}
                  type="button"
                  className={kind === section.kind ? 'is-active' : ''}
                  onClick={() => {
                    setKind(section.kind)
                    setCert(null)
                  }}
                >
                  <Icon />
                  {section.label}
                </button>
              )
            })}
          </nav>
        </aside>

        <main className="media-page__main">
          <div className="media-page__section-head">
            <h2>{sectionLabel}</h2>
            <span className="media-page__count">
              {status === 'loading' ? 'loading…' : status === 'error' ? 'unavailable' : countLabel}
            </span>
          </div>

          {!query.trim() && (
            <div className="media-page__filters" role="group" aria-label="Age rating">
              <button
                type="button"
                className={cert === null ? 'is-active' : ''}
                onClick={() => {
                  setAdultNotice(false)
                  setCert(null)
                }}
              >
                all ages
              </button>
              {AGE_FILTERS[kind].map((option) => (
                <button
                  key={option}
                  type="button"
                  className={cert === option ? 'is-active' : ''}
                  onClick={() => {
                    if (isAdultCert(option) && !adultAllowed) {
                      setAdultNotice(true)
                      return
                    }
                    setAdultNotice(false)
                    setCert(option)
                  }}
                >
                  {option}
                </button>
              ))}
            </div>
          )}

          {!query.trim() && !cert && (continueItems.length > 0 || watchlistItems.length > 0) && (
            <div className="media-page__shelves">
              {continueItems.length > 0 && (
                <section className="media-page__shelf">
                  <div className="media-page__shelf-head">
                    <h3>continue watching</h3>
                    <span className="media-page__count">{continueItems.length}</span>
                  </div>
                  <div className="media-page__shelf-row">
                    {continueItems.map((entry) => (
                      <div key={mediaKey(entry.item)} className="media-page__shelf-item">
                        <button
                          type="button"
                          className="media-page__shelf-card"
                          onClick={() => openContinue(entry)}
                          title={`Continue ${entry.item.name}`}
                        >
                          <span className="media-page__shelf-art">
                            {posterUrl(entry.item) ? (
                              <img src={posterUrl(entry.item) ?? ''} alt="" loading="lazy" draggable={false} />
                            ) : (
                              <FilmIcon />
                            )}
                            {entry.item.kind !== 'movie' && (
                              <span className="media-page__shelf-tag">
                                S{entry.season} · E{entry.episode}
                              </span>
                            )}
                          </span>
                          <span className="media-page__shelf-name">{entry.item.name}</span>
                          <span className="media-page__shelf-meta">
                            {entry.item.kind === 'movie'
                              ? entry.item.year
                              : `continue episode ${entry.episode}`}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="media-page__shelf-remove"
                          aria-label={`Remove ${entry.item.name} from continue watching`}
                          title="Remove"
                          onClick={() => removeContinue(entry.item)}
                        >
                          <Icon name="close" />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {watchlistItems.length > 0 && (
                <section className="media-page__shelf">
                  <div className="media-page__shelf-head">
                    <h3>my list</h3>
                    <span className="media-page__count">{watchlistItems.length}</span>
                  </div>
                  <div className="media-page__shelf-row">
                    {watchlistItems.map((entry) => (
                      <button
                        key={mediaKey(entry.item)}
                        type="button"
                        className="media-page__shelf-card media-page__shelf-card--plain"
                        onClick={() => openPreview(entry.item)}
                        title={entry.item.name}
                      >
                        <span className="media-page__shelf-art">
                          {posterUrl(entry.item) ? (
                            <img src={posterUrl(entry.item) ?? ''} alt="" loading="lazy" draggable={false} />
                          ) : (
                            <FilmIcon />
                          )}
                        </span>
                        <span className="media-page__shelf-name">{entry.item.name}</span>
                        <span className="media-page__shelf-meta">
                          {KIND_LABEL[entry.item.kind]}
                          {entry.item.year && entry.item.year !== 'N/A' ? ` · ${entry.item.year}` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {adultNotice && !adultAllowed && (
            <p className="media-page__note media-page__age-notice" role="alert">
              {ADULT_BLOCK_MESSAGE}
            </p>
          )}

          {status === 'error' && (
            <p className="media-page__note">The catalog could not be reached. Try again in a moment.</p>
          )}

          {status === 'empty' && (
            <p className="media-page__note">
              {query.trim()
                ? `Nothing matches “${query.trim()}”.`
                : cert
                  ? `Nothing rated ${cert} here yet.`
                  : 'Nothing to show here yet.'}
            </p>
          )}

          {status !== 'error' && status !== 'empty' && (
            <>
              {status === 'loading' && (
                <div className="media-page__loading">
                  <img className="media-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                </div>
              )}
              <div
                className="media-page__grid"
                ref={gridRef}
                style={
                  preview && expandedLayout
                    ? ({
                        '--media-expanded-cols': expandedLayout.cols,
                        '--media-expanded-rows': expandedLayout.rows,
                        '--media-expanded-min-height': expandedLayout.height
                          ? `${expandedLayout.height}px`
                          : '440px',
                      } as CSSProperties)
                    : undefined
                }
              >
                {items.map((item) =>
                  preview && preview.id === item.id && preview.kind === item.kind ? (
                    <ExpandedMedia
                      key={`${item.kind}-${item.id}`}
                      preview={preview}
                      adult={adult}
                      detailsBusy={previewBusy}
                      singleRow={expandedLayout?.rows === 1}
                      season={season}
                      episode={episode}
                      episodes={episodes}
                      watchedEpisodes={previewWatchedEpisodes}
                      watched={previewEpisodeWatched}
                      inWatchlist={previewInWatchlist}
                      onToggleWatchlist={() => {
                        toggleWatchlist(preview)
                      }}
                      onToggleWatched={() => {
                        setEpisodeWatched(preview, season, episode, !previewEpisodeWatched, preview.seasons)
                      }}
                      onSeason={(value) => {
                        resumeRef.current = null
                        setSeason(value)
                      }}
                      onEpisode={setEpisode}
                      onWatch={watchPreview}
                      onClose={closePreview}
                    />
                  ) : (
                    <MediaCard key={`${item.kind}-${item.id}`} item={item} onOpen={() => openPreview(item)} />
                  ),
                )}
                {status === 'loading' &&
                  Array.from({ length: 10 }, (_, index) => <span key={`skeleton-${index}`} className="media-page__skeleton" />)}
              </div>
            </>
          )}

          {!query.trim() && hasMore && <div className="media-page__sentinel" ref={sentinelRef} />}
        </main>
      </div>


      {playing && (
        <MediaPlayer
          item={playing.item}
          season={playing.season}
          episode={playing.episode}
          onClose={() => setPlaying(null)}
          nextEpisode={playingNext}
          onNextEpisode={playNextEpisode}
          party={
            partyInPlayer && party.role
              ? {
                  role: party.role,
                  members: party.members.length,
                  localStart: watchPartyLocalStart(party.state),
                  onStartTogether: () => {
                    void hostStartTogether(4200).catch(() => {})
                  },
                }
              : null
          }
        />
      )}

      {sectionHint && (
        <div className="media-page__hint-toast" role="status" aria-live="polite">
          <Icon name="info" />
          <p>
            You're in the {SECTION_WORD[kind]} section. Are you sure you weren't looking up something
            in the other section?
          </p>
          <button
            type="button"
            className="media-page__hint-switch"
            onClick={() => {
              const next = sectionHint
              setSectionHint(null)
              setCert(null)
              setAdultNotice(false)
              if (next.query) setQuery(next.query)
              setKind(next.kind)
            }}
          >
            Switch to {SECTIONS.find((section) => section.kind === sectionHint.kind)?.label}
          </button>
          <button
            type="button"
            className="media-page__hint-close"
            aria-label="Dismiss"
            onClick={() => setSectionHint(null)}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
    </div>
  )
}

function MediaCard({ item, onOpen }: { item: MediaItem; onOpen: () => void }) {
  const [broken, setBroken] = useState(false)
  const src = posterUrl(item)

  return (
    <button
      type="button"
      className="media-page__card"
      data-media-key={`${item.kind}-${item.id}`}
      onClick={onOpen}
      title={item.name}
    >
      <span className="media-page__card-art">
        {src && !broken ? (
          <img
            className="media-page__card-image"
            src={src}
            alt=""
            loading="lazy"
            draggable={false}
            onError={() => setBroken(true)}
          />
        ) : (
          <span className="media-page__card-image media-page__card-image--empty">
            <FilmIcon />
          </span>
        )}
        {item.rating && item.rating !== 'N/A' && <span className="media-page__badge">{item.rating}</span>}
      </span>
      <span className="media-page__card-name">{item.name}</span>
    </button>
  )
}

function ExpandedMedia({
  preview,
  adult,
  detailsBusy,
  singleRow,
  season,
  episode,
  episodes,
  watchedEpisodes,
  watched,
  inWatchlist,
  onToggleWatchlist,
  onToggleWatched,
  onSeason,
  onEpisode,
  onWatch,
  onClose,
}: {
  preview: MediaDetails
  adult: boolean
  detailsBusy: boolean
  singleRow: boolean
  season: number
  episode: number
  episodes: MediaEpisode[]
  watchedEpisodes: Set<number>
  watched: boolean
  inWatchlist: boolean
  onToggleWatchlist: () => void
  onToggleWatched: () => void
  onSeason: (value: number) => void
  onEpisode: (value: number) => void
  onWatch: () => void
  onClose: () => void
}) {
  const poster = posterUrl(preview)
  const episodeOptions = episodes.length
    ? episodes
    : Array.from({ length: 1 }, (_, index) => ({ number: index + 1, name: 'Episode 1' }))

  return (
    <article
      className={`media-page__expanded${singleRow ? ' is-single-row' : ''}`}
      role="region"
      aria-label={preview.name}
      data-media-key={`${preview.kind}-${preview.id}`}
    >
      <div className="media-page__expanded-inner">
        <button
          type="button"
          className="media-page__sheet-close"
          onClick={onClose}
          aria-label="Collapse preview"
        >
          <Icon name="close" />
        </button>

        <div className="media-page__expanded-media">
          {poster ? (
            <img className="media-page__poster" src={poster} alt="" />
          ) : (
            <span className="media-page__poster media-page__poster--empty">
              <FilmIcon />
            </span>
          )}
        </div>

        <div className="media-page__expanded-info">
          <h2 className="media-page__expanded-title">{preview.name}</h2>
          <div className="media-page__chips">
            <span className="media-page__chip">{KIND_LABEL[preview.kind]}</span>
            {preview.year && preview.year !== 'N/A' && <span className="media-page__chip">{preview.year}</span>}
            {preview.runtime && <span className="media-page__chip">{preview.runtime}</span>}
            {preview.rating !== 'N/A' && <span className="media-page__chip">{preview.rating}</span>}
            {preview.cert && preview.cert !== 'NR' && (
              <span className={`media-page__chip${adult ? ' is-adult' : ''}`}>{preview.cert}</span>
            )}
          </div>

          <p className="media-page__overview">{preview.overview || 'No description available yet.'}</p>

          {preview.kind !== 'movie' && preview.seasons.length > 0 && (
            <div className="media-page__pickers">
              <label className="media-page__picker">
                <span>season</span>
                <select value={season} onChange={(event) => onSeason(Number(event.target.value))}>
                  {preview.seasons.map((option) => (
                    <option key={option.number} value={option.number}>
                      {option.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="media-page__picker">
                <span>episode</span>
                <select value={episode} onChange={(event) => onEpisode(Number(event.target.value))}>
                  {episodeOptions.map((option) => (
                    <option key={option.number} value={option.number}>
                      {`${watchedEpisodes.has(option.number) ? '✓ ' : ''}E${option.number} · ${option.name}`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          <div className="media-page__actions">
            <button type="button" className="media-page__watch" onClick={onWatch}>
              <PlayIcon />
              watch now
            </button>
            <button
              type="button"
              className={`media-page__action${inWatchlist ? ' is-on' : ''}`}
              onClick={onToggleWatchlist}
              aria-pressed={inWatchlist}
            >
              <Icon name={inWatchlist ? 'bookmark' : 'bookmark_border'} />
              {inWatchlist ? 'in my list' : 'my list'}
            </button>
            {preview.kind !== 'movie' && (
              <button
                type="button"
                className={`media-page__action${watched ? ' is-on' : ''}`}
                onClick={onToggleWatched}
                aria-pressed={watched}
              >
                <Icon name={watched ? 'check_circle' : 'check'} />
                {watched ? 'watched' : 'mark watched'}
              </button>
            )}
            {detailsBusy && <span className="media-page__hint">loading details…</span>}
          </div>
        </div>
      </div>
    </article>
  )
}

function MediaPlayer({
  item,
  season,
  episode,
  onClose,
  nextEpisode,
  onNextEpisode,
  party,
}: {
  item: MediaDetails
  season: number
  episode: number
  onClose: () => void
  nextEpisode: { season: number; episode: number } | null
  onNextEpisode: () => void
  party: {
    role: 'host' | 'guest'
    members: number
    localStart: number | null
    onStartTogether: () => void
  } | null
}) {
  const shellRef = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(() => Date.now())
  const localStart = party?.localStart ?? null
  const started = !party || (localStart !== null && now >= localStart)
  const waitingCountdown = Boolean(party && localStart !== null && now < localStart)
  const remaining =
    waitingCountdown && localStart !== null ? Math.max(0, Math.ceil((localStart - now) / 1000)) : 0

  useEffect(() => {
    if (!party || localStart === null || now >= localStart) return undefined
    const timer = window.setInterval(() => setNow(Date.now()), 120)
    return () => window.clearInterval(timer)
  }, [party, localStart, now])

  /* A new start moment or a new episode resets the countdown clock. */
  useEffect(() => {
    setNow(Date.now())
  }, [localStart, season, episode, item.id])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    }
  }, [onClose])

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void shellRef.current?.requestFullscreen?.().catch(() => {})
  }

  const src = vidcoreUrl(item, season, episode)

  return createPortal(
    <div className="media-player" ref={shellRef}>
      {started && (
        <iframe
          key={party ? `${src}|${localStart}` : src}
          className="media-player__frame"
          src={src}
          title={item.name}
          allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
          allowFullScreen
        />
      )}
      {party && !started && (
        <div className="media-player__gate" role="status" aria-live="polite">
          <div className="media-player__gate-card">
            <span className="media-player__gate-kicker">
              watch party · {party.members === 1 ? '1 member' : `${party.members} members`}
            </span>
            <h2>{item.name}</h2>
            <p>{item.kind === 'movie' ? item.year : `S${season} · E${episode}`}</p>
            {waitingCountdown ? (
              <>
                <strong className="media-player__gate-count">{remaining}</strong>
                <span className="media-player__gate-note">starting together…</span>
              </>
            ) : party.role === 'host' ? (
              <>
                <span className="media-player__gate-note">
                  Everyone opens the same title at the same moment.
                </span>
                <button type="button" className="media-player__gate-start" onClick={party.onStartTogether}>
                  <PlayIcon />
                  start together
                </button>
              </>
            ) : (
              <span className="media-player__gate-note">Waiting for the host to start…</span>
            )}
          </div>
        </div>
      )}
      <div className="media-player__dock" role="toolbar" aria-label="Player controls">
        <button type="button" className="media-player__back" onClick={onClose} title="Back to media">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          media
        </button>
        <span className="media-player__divider" />
        <div className="media-player__identity">
          <span className="media-player__name">{item.name}</span>
          <span className="media-player__sub">{item.kind === 'movie' ? item.year : `S${season} · E${episode}`}</span>
        </div>
        {party && (
          <>
            <span className="media-player__divider" />
            <span className="media-player__party-chip" title="Watch party">
              <Icon name="live_tv" />
              watch party · {party.members}
            </span>
          </>
        )}
        {nextEpisode && (
          <>
            <span className="media-player__divider" />
            <button
              type="button"
              className="media-player__fullscreen media-player__next"
              title={`Next episode · E${nextEpisode.episode}`}
              onClick={onNextEpisode}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 6.5 13 12l-7 5.5zM17 6v12" />
              </svg>
              next · E{nextEpisode.episode}
            </button>
          </>
        )}
        <span className="media-player__divider" />
        <button type="button" className="media-player__fullscreen" title="Fullscreen" onClick={toggleFullscreen}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 4H4v5M15 4h5v5M15 20h5v-5M9 20H4v-5" />
          </svg>
        </button>
      </div>
    </div>,
    document.body,
  )
}
