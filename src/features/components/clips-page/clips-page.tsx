import { useCallback, useEffect, useMemo, useState } from 'react'
import { listClips, subscribeClips, updateClip, type ClipMeta } from '@/features/lib/clips/db'
import { onAuthChange } from '@/lib/cloud-store'
import { formatBytes, formatDate, formatDuration } from '@/features/lib/clips/format'
import ClipExtensionNotice from '@/features/components/clip-button/clip-extension-notice'
import ClipEditor from './clip-editor'
import './clips-page.css'

type Sort = 'newest' | 'oldest' | 'longest'

const SORTS: { value: Sort; label: string }[] = [
  { value: 'newest', label: 'newest' },
  { value: 'oldest', label: 'oldest' },
  { value: 'longest', label: 'longest' },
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

const SortIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4.6 7.4h14.8M4.6 12h10.4M4.6 16.6h6.2" strokeLinecap="round" />
  </svg>
)

const PlayIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M9.2 6.6a1 1 0 0 1 1.5-.87l7.2 4.5a1.1 1.1 0 0 1 0 1.84l-7.2 4.5a1 1 0 0 1-1.5-.87z" fill="currentColor" />
  </svg>
)

const StarIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 4.4l2.36 4.83 5.32.77-3.84 3.75.9 5.3L12 16.55l-4.74 2.5.9-5.3L4.32 10l5.32-.77z" />
  </svg>
)

const FilmIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="2.8" y="6.4" width="12.2" height="11.2" rx="3" />
    <path d="m15 12.3 5.1-3.1a.7.7 0 0 1 1.1.6v4.4a.7.7 0 0 1-1.1.6L15 12.3z" />
  </svg>
)

export default function ClipsPage({ initialQuery = '' }: { initialQuery?: string }) {
  const [clips, setClips] = useState<ClipMeta[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'signed-out'>('loading')
  const [query, setQuery] = useState(initialQuery)
  const [sort, setSort] = useState<Sort>('newest')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    setQuery(initialQuery)
  }, [initialQuery])

  const reload = useCallback(() => {
    listClips()
      .then((list) => {
        setClips(list)
        setStatus('ready')
      })
      .catch((err) => {
        const message = err instanceof Error ? err.message : ''
        setClips([])
        setStatus(message.includes('Sign in') ? 'signed-out' : 'error')
      })
  }, [])

  useEffect(() => {
    const offClips = subscribeClips(reload)
    const offAuth = onAuthChange(() => reload())
    const onFocus = () => {
      if (document.visibilityState === 'visible') reload()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      offClips()
      offAuth()
      window.removeEventListener('focus', onFocus)
    }
  }, [reload])

  useEffect(() => {
    if (selectedId && !clips.some((clip) => clip.id === selectedId)) setSelectedId(null)
  }, [clips, selectedId])

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const filtered = needle ? clips.filter((clip) => clip.title.toLowerCase().includes(needle)) : clips
    return [...filtered].sort((a, b) => {
      if (sort === 'oldest') return a.createdAt - b.createdAt
      if (sort === 'longest') return b.duration - a.duration
      return b.createdAt - a.createdAt
    })
  }, [clips, query, sort])

  const totalBytes = useMemo(() => clips.reduce((sum, clip) => sum + clip.size, 0), [clips])
  const selected = clips.find((clip) => clip.id === selectedId) ?? null

  async function toggleFavorite(clip: ClipMeta) {
    try {
      await updateClip(clip.id, { favorite: !clip.favorite })
    } catch {
      setNotice('The favorite could not be saved.')
    }
  }

  return (
    <div className="clips-page">
      <div className="clips-page__top">
        <label className="clips-page__search">
          <span className="clips-page__search-icon" aria-hidden="true">
            <SearchIcon />
          </span>
          <input
            type="search"
            value={query}
            placeholder="search clips…"
            aria-label="Search clips"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query.length > 0 && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search">
              <CloseIcon />
            </button>
          )}
        </label>
      </div>

      <div className="clips-page__body">
        <aside className="clips-page__rail">
          <p className="clips-page__label">sort</p>
          <nav className="clips-page__nav">
            {SORTS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={sort === option.value ? 'is-active' : ''}
                onClick={() => setSort(option.value)}
              >
                <SortIcon />
                {option.label}
              </button>
            ))}
          </nav>

          <p className="clips-page__label">library</p>
          <div className="clips-page__stats">
            <span>
              {clips.length} clip{clips.length === 1 ? '' : 's'}
            </span>
            <span>{formatBytes(totalBytes)}</span>
          </div>
        </aside>

        <main className="clips-page__main">
          <div className="clips-page__section-head">
            <h2>clips</h2>
            <span className="clips-page__count">
              {status === 'loading' ? (
                <>
                  <img className="clips-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                  loading…
                </>
              ) : (
                `${visible.length} of ${clips.length}`
              )}
            </span>
          </div>

          <ClipExtensionNotice />

          {status === 'loading' && (
            <p className="clips-page__note clips-page__note--loading">
              <img
                className="clips-page__spinner clips-page__spinner--lg"
                src="/spinner.svg"
                alt=""
                aria-hidden="true"
                draggable={false}
              />
              Loading clips…
            </p>
          )}

          {status === 'signed-out' && (
            <div className="clips-page__empty">
              <span className="clips-page__empty-icon" aria-hidden="true">
                <FilmIcon />
              </span>
              <h3>Sign in to use clips</h3>
              <p>Clips are encrypted and saved online through Stelena. Sign in to record, trim and see your clips on any device.</p>
              <button
                type="button"
                className="clips-page__sign-in"
                onClick={() => window.dispatchEvent(new CustomEvent('plu:open-account'))}
              >
                sign in
              </button>
            </div>
          )}

          {status === 'error' && (
            <div className="clips-page__empty">
              <span className="clips-page__empty-icon" aria-hidden="true">
                <FilmIcon />
              </span>
              <h3>Clips could not load</h3>
              <p>Stelena did not answer, or your clip list could not be read. Reload to try again.</p>
            </div>
          )}

          {status === 'ready' && clips.length === 0 && (
            <div className="clips-page__empty">
              <span className="clips-page__empty-icon" aria-hidden="true">
                <FilmIcon />
              </span>
              <h3>No clips yet</h3>
              <p>Press clip in a game or on a proxied tab to record. Captured clips save online through Stelena, ready to trim and download.</p>
            </div>
          )}

          {status === 'ready' && clips.length > 0 && (
            <div className="clips-page__grid">
              {visible.map((clip) => (
                <article className="clip-card" key={clip.id}>
                  <button
                    type="button"
                    className="clip-card__open"
                    onClick={() => setSelectedId(clip.id)}
                    aria-label={`Open ${clip.title}`}
                  >
                    <span className="clip-card__thumb">
                      {clip.thumb ? (
                        <img src={clip.thumb} alt="" loading="lazy" draggable={false} />
                      ) : (
                        <span className="clip-card__thumb-empty" aria-hidden="true">
                          <FilmIcon />
                        </span>
                      )}
                      <span className="clip-card__play" aria-hidden="true">
                        <PlayIcon />
                      </span>
                      <span className="clip-card__duration">{formatDuration(clip.duration)}</span>
                    </span>
                    <span className="clip-card__body">
                      <span className="clip-card__title">{clip.title}</span>
                      <span className="clip-card__meta">
                        {formatDate(clip.createdAt)} · {formatBytes(clip.size)}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`clip-card__fav${clip.favorite ? ' is-on' : ''}`}
                    onClick={() => void toggleFavorite(clip)}
                    aria-label={clip.favorite ? 'Remove from favorites' : 'Favorite clip'}
                    aria-pressed={clip.favorite}
                  >
                    <StarIcon />
                  </button>
                </article>
              ))}
            </div>
          )}

          {status === 'ready' && clips.length > 0 && visible.length === 0 && (
            <p className="clips-page__note">Nothing matches “{query.trim()}”.</p>
          )}
        </main>
      </div>

      {selected && (
        <ClipEditor key={selected.id} clip={selected} onClose={() => setSelectedId(null)} onChanged={reload} />
      )}

      {notice && (
        <div className="clips-page__toast" role="status" aria-live="polite">
          {notice}
        </div>
      )}
    </div>
  )
}
