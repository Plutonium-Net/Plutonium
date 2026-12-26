import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ADULT_BLOCK_MESSAGE, useAdultAllowed } from '@/lib/adult-content'
import { usePresenceActivity } from '@/legacy/hooks/use-presence-activity'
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
} from '@/legacy/lib/media'
import './media-page.css'

const SECTIONS: { kind: MediaKind; label: string }[] = [
  { kind: 'movie', label: 'movies' },
  { kind: 'tv', label: 'tv shows' },
  { kind: 'anime', label: 'anime' },
]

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

  const [preview, setPreview] = useState<MediaDetails | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [season, setSeason] = useState(1)
  const [episode, setEpisode] = useState(1)
  const [episodes, setEpisodes] = useState<MediaEpisode[]>([])
  const [playing, setPlaying] = useState<{ item: MediaDetails; season: number; episode: number } | null>(null)

  const sentinelRef = useRef<HTMLDivElement>(null)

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
    const needle = query.trim()
    const timer = window.setTimeout(
      () => {
        const load = needle ? searchCatalog(kind, needle, adultAllowed) : loadCatalog(kind, 1, cert, adultAllowed)
        load
          .then((list) => {
            if (!alive) return
            setItems(list)
            setPage(1)
            setHasMore(!needle && list.length > 0)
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

  function openPreview(item: MediaItem) {
    setPreviewBusy(true)
    setSeason(1)
    setEpisode(1)
    setEpisodes([])
    setPreview({ ...item, cert: '', runtime: '', seasons: [] })
    loadDetails(item)
      .then((details) => {
        if (!adultAllowed && isAdultCert(details.cert)) {
          setPreview(null)
          setAdultNotice(true)
          return
        }
        setPreview(details)
        const first = details.seasons[0]?.number
        if (first) setSeason(first)
      })
      .catch(() => setPreview({ ...item, cert: 'NR', runtime: '', seasons: [] }))
      .finally(() => setPreviewBusy(false))
  }

  useEffect(() => {
    if (!preview || preview.kind === 'movie' || !preview.seasons.length) return
    let alive = true
    setEpisodes([])
    loadEpisodes(preview.id, season)
      .then((list) => {
        if (!alive) return
        setEpisodes(list)
        setEpisode(1)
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
      if (event.key === 'Escape') setPreview(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [preview])

  const adult = useMemo(() => (preview ? isAdultCert(preview.cert) : false), [preview])
  const countLabel = query.trim() ? `${items.length} results` : `${items.length} titles`
  const sectionLabel = SECTIONS.find((section) => section.kind === kind)?.label ?? ''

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
              <div className="media-page__grid">
                {items.map((item) => (
                  <MediaCard key={`${item.kind}-${item.id}`} item={item} onOpen={() => openPreview(item)} />
                ))}
                {status === 'loading' &&
                  Array.from({ length: 10 }, (_, index) => <span key={`skeleton-${index}`} className="media-page__skeleton" />)}
              </div>
            </>
          )}

          {!query.trim() && hasMore && <div className="media-page__sentinel" ref={sentinelRef} />}
        </main>
      </div>

      {preview && (
        <div
          className="media-page__preview"
          role="dialog"
          aria-modal="true"
          aria-label={preview.name}
          onClick={(event) => {
            if (event.target === event.currentTarget) setPreview(null)
          }}
        >
          <div className="media-page__sheet">
            <button
              type="button"
              className="media-page__sheet-close"
              onClick={() => setPreview(null)}
              aria-label="Close preview"
            >
              <CloseIcon />
            </button>

            <div className="media-page__sheet-media">
              {posterUrl(preview) ? (
                <img className="media-page__poster" src={posterUrl(preview) ?? ''} alt="" />
              ) : (
                <span className="media-page__poster media-page__poster--empty" />
              )}
            </div>

            <div className="media-page__sheet-info">
              <h2 className="media-page__sheet-title">{preview.name}</h2>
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
                    <select value={season} onChange={(event) => setSeason(Number(event.target.value))}>
                      {preview.seasons.map((option) => (
                        <option key={option.number} value={option.number}>
                          {option.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="media-page__picker">
                    <span>episode</span>
                    <select value={episode} onChange={(event) => setEpisode(Number(event.target.value))}>
                      {(episodes.length ? episodes : Array.from({ length: 1 }, (_, index) => ({ number: index + 1, name: 'Episode 1' }))).map(
                        (option) => (
                          <option key={option.number} value={option.number}>
                            {`E${option.number} · ${option.name}`}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                </div>
              )}

              <div className="media-page__actions">
                <button
                  type="button"
                  className="media-page__watch"
                  onClick={() => {
                    if (isAdultCert(preview.cert) && !adultAllowed) {
                      setPreview(null)
                      setAdultNotice(true)
                      return
                    }
                    void document.documentElement.requestFullscreen?.().catch(() => {})
                    setPlaying({ item: preview, season, episode })
                    setPreview(null)
                  }}
                >
                  <PlayIcon />
                  watch now
                </button>
                {previewBusy && <span className="media-page__hint">loading details…</span>}
              </div>
            </div>
          </div>
        </div>
      )}

      {playing && (
        <MediaPlayer item={playing.item} season={playing.season} episode={playing.episode} onClose={() => setPlaying(null)} />
      )}
    </div>
  )
}

function MediaCard({ item, onOpen }: { item: MediaItem; onOpen: () => void }) {
  const [broken, setBroken] = useState(false)
  const src = posterUrl(item)

  return (
    <button type="button" className="media-page__card" onClick={onOpen} title={item.name}>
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

function MediaPlayer({
  item,
  season,
  episode,
  onClose,
}: {
  item: MediaDetails
  season: number
  episode: number
  onClose: () => void
}) {
  const shellRef = useRef<HTMLDivElement>(null)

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

  return createPortal(
    <div className="media-player" ref={shellRef}>
      <iframe
        className="media-player__frame"
        src={vidcoreUrl(item, season, episode)}
        title={item.name}
        allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
        allowFullScreen
      />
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
