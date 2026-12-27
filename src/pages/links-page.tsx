import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import Icon from '@/ui/icon'
import Switch from '@/ui/switch'
import { useAccount } from '@/hooks/use-account'
import { pushToast } from '@/lib/toast'
import { createLink, deleteLink, listLinks, type ShortLink } from '@/lib/surl'
import { onPageAction } from '@/lib/context-actions'
import './links-page.css'

type Expiry = 'never' | '1d' | '7d' | '30d'

const EXPIRY_OPTIONS: { id: Expiry; label: string }[] = [
  { id: 'never', label: 'Never' },
  { id: '1d', label: '1 day' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
]

/* The expiry dropdown: a pill control and its own list, so the menu matches
   the theme instead of the browser's native select menu. */
function ExpirySelect({ value, onChange }: { value: Expiry; onChange: (next: Expiry) => void }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const current = EXPIRY_OPTIONS.find((option) => option.id === value) ?? EXPIRY_OPTIONS[0]

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div className="links__dropdown" ref={wrapRef}>
      <button
        type="button"
        className={`links__select${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Link expiry: ${current.label}`}
        onClick={() => setOpen((next) => !next)}
      >
        <Icon name="schedule" />
        <span className="links__select-label">Expires</span>
        <span className="links__select-value">{current.label}</span>
        <Icon name="expand_more" className="links__select-chevron" />
      </button>

      {open && (
        <div className="links__menu" role="listbox" aria-label="Link expiry">
          {EXPIRY_OPTIONS.map((option) => {
            const on = option.id === value
            return (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={on}
                className={`links__option${on ? ' is-on' : ''}`}
                onClick={() => {
                  onChange(option.id)
                  setOpen(false)
                }}
              >
                <span>{option.label}</span>
                {on && <Icon name="check" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* Links: make short plul.ink links and manage the ones you own. */
export default function LinksPage() {
  const { user } = useAccount()
  const [url, setUrl] = useState('')
  const [code, setCode] = useState('')
  const [expiresIn, setExpiresIn] = useState<Expiry>('never')
  const [warning, setWarning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [links, setLinks] = useState<ShortLink[]>([])
  const [loading, setLoading] = useState(false)
  const [created, setCreated] = useState<ShortLink | null>(null)
  const urlRef = useRef<HTMLInputElement>(null)

  useEffect(
    () =>
      onPageAction((id) => {
        if (id === 'new') urlRef.current?.focus()
      }),
    [],
  )

  const refresh = useCallback(async () => {
    if (!user) {
      setLinks([])
      return
    }
    setLoading(true)
    try {
      setLinks(await listLinks())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your links.')
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = url.trim()
    if (!target || busy) return
    setBusy(true)
    setError('')
    setCreated(null)
    try {
      const link = await createLink({
        url: target,
        code: code.trim() || undefined,
        expiresIn,
        warning,
      })
      setLinks((current) => [link, ...current])
      setCreated(link)
      setUrl('')
      setCode('')
      pushToast('Short link created', 'link')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not make the link.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(link: ShortLink) {
    setError('')
    try {
      await deleteLink(link.code)
      setLinks((current) => current.filter((item) => item.code !== link.code))
      if (created?.code === link.code) setCreated(null)
      pushToast('Link deleted', 'delete')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the link.')
    }
  }

  async function copy(link: ShortLink) {
    try {
      await navigator.clipboard.writeText(link.shortUrl)
      pushToast('Copied link', 'content_copy')
    } catch {
      setError('Could not copy the link. Copy it by hand.')
    }
  }

  function openAccount() {
    window.dispatchEvent(new CustomEvent('plu:open-account'))
  }

  return (
    <div className="feature links">
      <div className="feature__hero">
        <span className="feature__icon">
          <Icon name="link" />
        </span>
        <div>
          <h1>Links</h1>
          <p>Make short links on plul.ink that redirect to any address.</p>
        </div>
      </div>

      {!user ? (
        <section className="card links__signin">
          <h2 className="settings-card__title">Sign in to shorten links</h2>
          <p className="settings-card__desc">
            Short links belong to your Plutonium account. Sign in to make links, see your list and delete them.
          </p>
          <button type="button" className="btn btn--filled" onClick={openAccount}>
            <Icon name="person" />
            Sign in
          </button>
        </section>
      ) : (
        <>
          <form className="links__form settings-card glass" onSubmit={submit}>
            <div className="links__fields">
              <label className="field">
                <Icon name="public" />
                <input
                  ref={urlRef}
                  type="text"
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder="https://example.com/page"
                  aria-label="Link to shorten"
                  spellCheck={false}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                />
              </label>
              <label className="field links__code">
                <Icon name="tag" />
                <input
                  type="text"
                  value={code}
                  onChange={(event) => setCode(event.target.value.toLowerCase())}
                  placeholder="custom code (optional)"
                  aria-label="Custom code"
                  maxLength={6}
                  spellCheck={false}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                />
              </label>
            </div>
            <div className="links__options">
              <ExpirySelect value={expiresIn} onChange={setExpiresIn} />
              <div className="links__toggle">
                <Switch
                  checked={warning}
                  onChange={setWarning}
                  label="Show a warning page before the redirect"
                />
                <span>Show a warning page before the redirect</span>
              </div>
              <button type="submit" className="btn btn--filled" disabled={busy || !url.trim()}>
                {busy ? <span className="spinner" /> : <Icon name="add_link" />}
                {busy ? 'Making…' : 'Shorten'}
              </button>
            </div>
            <p className="links__hint">
              Codes are 3 to 6 characters: letters, digits, dash or underscore. Leave the code empty for a random one.
              Stelena also checks each new link and can add a warning page.
            </p>
          </form>

          {error && (
            <div className="links__error acct-note acct-note--error" role="alert">
              {error}
            </div>
          )}

          {created && (
            <section className="settings-card glass links__created">
              <span className="links__created-icon">
                <Icon name="check_circle" fill />
              </span>
              <div className="links__created-text">
                <a href={created.shortUrl} target="_blank" rel="noopener noreferrer">
                  {created.shortUrl}
                </a>
                <span>{created.target}</span>
              </div>
              <button type="button" className="btn btn--tonal" onClick={() => void copy(created)}>
                <Icon name="content_copy" />
                Copy
              </button>
            </section>
          )}

          <section className="settings-card glass links__list">
            <div className="links__list-head">
              <h2 className="settings-card__title">My links</h2>
              <button type="button" className="icon-btn" onClick={() => void refresh()} aria-label="Reload links" title="Reload links">
                <Icon name="refresh" />
              </button>
            </div>

            {loading && links.length === 0 && <p className="links__empty">Loading your links…</p>}
            {!loading && links.length === 0 && (
              <p className="links__empty">No links yet. Shorten your first link above.</p>
            )}

            {links.map((link) => (
              <article key={link.code} className="links__item">
                <div className="links__item-main">
                  <a className="links__short" href={link.shortUrl} target="_blank" rel="noopener noreferrer">
                    {link.shortUrl}
                  </a>
                  <span className="links__target">{link.target}</span>
                  <div className="links__meta">
                    {link.warning && <span className="chip chip--primary">Warning page</span>}
                    <span className="chip">
                      {link.expiresAt
                        ? `Expires ${new Date(link.expiresAt).toLocaleDateString()}`
                        : 'No expiry'}
                    </span>
                  </div>
                </div>
                <div className="links__item-actions">
                  <button type="button" className="icon-btn" onClick={() => void copy(link)} aria-label={`Copy ${link.shortUrl}`} title="Copy">
                    <Icon name="content_copy" />
                  </button>
                  <button type="button" className="icon-btn" onClick={() => void remove(link)} aria-label={`Delete ${link.shortUrl}`} title="Delete">
                    <Icon name="delete" />
                  </button>
                </div>
              </article>
            ))}
          </section>
        </>
      )}
    </div>
  )
}
