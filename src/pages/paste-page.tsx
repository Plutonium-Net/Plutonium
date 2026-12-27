import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import Icon from '@/ui/icon'
import Switch from '@/ui/switch'
import { useAccount } from '@/hooks/use-account'
import { pushToast } from '@/lib/toast'
import { onPageAction } from '@/lib/context-actions'
import {
  PASTE_EXPIRIES,
  PASTE_LANGUAGES,
  createPaste,
  deletePaste,
  getPaste,
  getVersion,
  listMyPastes,
  listVersions,
  pasteLink,
  reportPaste,
  restoreVersion,
  updatePaste,
  type PasteExpiry,
  type PasteLanguage,
  type PasteSummary,
  type PasteVersion,
  type PasteVersionContent,
  type PasteView,
  type PasteVisibility,
} from '@/lib/paste'
import 'highlight.js/styles/github-dark.css'
import './paste-page.css'

/* Paste: make pastes, read them with code colors or rendered Markdown, and
   manage your own pastes with versions. */
export default function PastePage({ pasteId }: { pasteId: string }) {
  const { user } = useAccount()
  if (pasteId) return <PasteViewer key={pasteId} pasteId={pasteId.toLowerCase()} user={user} />
  return <PasteHome user={user} />
}

function languageLabel(id: string) {
  return PASTE_LANGUAGES.find((item) => item.id === id)?.label ?? id
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function formatDate(ms: number) {
  if (!ms) return ''
  return new Date(ms).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function go(input: string) {
  window.dispatchEvent(new CustomEvent('plu:navigate', { detail: input }))
}

function openAccount() {
  window.dispatchEvent(new CustomEvent('plu:open-account'))
}

async function copyText(text: string, toast: string) {
  try {
    await navigator.clipboard.writeText(text)
    pushToast(toast, 'content_copy')
    return true
  } catch {
    return false
  }
}

function downloadText(id: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${id}.txt`
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/* ---------- code view ---------- */

function PasteCode({
  content,
  language,
  lineNumbers,
}: {
  content: string
  language: PasteLanguage
  lineNumbers: boolean
}) {
  const [lines, setLines] = useState<string[] | null>(null)

  useEffect(() => {
    let alive = true
    setLines(null)
    void import('@/lib/highlight')
      .then((mod) => {
        if (alive) setLines(mod.highlightLines(content, language))
      })
      .catch(() => {
        if (alive) setLines(content.split('\n').map((line) => line.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch] ?? ch))))
      })
    return () => {
      alive = false
    }
  }, [content, language])

  const shown = lines ?? content.split('\n').map(() => '')

  return (
    <pre className={`paste__code${lineNumbers ? ' has-numbers' : ''}`} aria-label="Paste content">
      <code>
        {shown.map((line, index) => (
          <span key={index} className="paste__line">
            {lineNumbers && <span className="paste__num" aria-hidden="true">{index + 1}</span>}
            <span
              className="paste__text"
              // Line HTML comes from highlight.js (escaped text) or our own escape above.
              dangerouslySetInnerHTML={{ __html: line || ' ' }}
            />
          </span>
        ))}
      </code>
    </pre>
  )
}

/* ---------- home: composer and my pastes ---------- */

function PasteHome({ user }: { user: ReturnType<typeof useAccount>['user'] }) {
  const [id, setId] = useState('')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [language, setLanguage] = useState<PasteLanguage>('text')
  const [visibility, setVisibility] = useState<PasteVisibility>('unlisted')
  const [expiresIn, setExpiresIn] = useState<PasteExpiry>('never')
  const [burn, setBurn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pastes, setPastes] = useState<PasteSummary[]>([])
  const [loading, setLoading] = useState(false)
  const editorRef = useRef<HTMLTextAreaElement>(null)

  useEffect(
    () =>
      onPageAction((id) => {
        if (id === 'new') editorRef.current?.focus()
      }),
    [],
  )

  const refresh = useCallback(async () => {
    if (!user) {
      setPastes([])
      return
    }
    setLoading(true)
    try {
      setPastes(await listMyPastes())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your pastes.')
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (!content) {
      setError('Enter some text to paste.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const paste = await createPaste({
        id: id.trim() || undefined,
        title: title.trim(),
        content,
        language,
        visibility,
        expiresIn,
        burn,
      })
      pushToast('Paste created', 'content_paste')
      go(`pluto://paste?id=${paste.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not make the paste.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(paste: PasteSummary) {
    setError('')
    if (!window.confirm(`Delete paste ${paste.id}? This cannot be undone.`)) return
    try {
      await deletePaste(paste.id)
      setPastes((current) => current.filter((item) => item.id !== paste.id))
      pushToast('Paste deleted', 'delete')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the paste.')
    }
  }

  return (
    <div className="feature paste">
      <div className="feature__hero">
        <span className="feature__icon">
          <Icon name="content_paste" />
        </span>
        <div>
          <h1>Paste</h1>
          <p>Share text and code with a short link. Your pastes are unlisted or private.</p>
        </div>
      </div>

      {!user ? (
        <section className="card paste__signin">
          <h2 className="settings-card__title">Sign in to paste</h2>
          <p className="settings-card__desc">
            Pastes belong to your Plutonium account. Sign in to make pastes, see your list and manage versions.
          </p>
          <button type="button" className="btn btn--filled" onClick={openAccount}>
            <Icon name="person" />
            Sign in
          </button>
        </section>
      ) : (
        <>
          <form className="settings-card glass paste__composer" onSubmit={submit}>
            <div className="paste__row">
              <label className="field paste__title">
                <Icon name="title" />
                <input
                  type="text"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Title (optional)"
                  aria-label="Paste title"
                  maxLength={200}
                />
              </label>
              <label className="field paste__id">
                <Icon name="tag" />
                <input
                  type="text"
                  value={id}
                  onChange={(event) => setId(event.target.value.toLowerCase())}
                  placeholder="custom id (optional)"
                  aria-label="Custom id"
                  maxLength={6}
                  spellCheck={false}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                />
              </label>
            </div>

            <textarea
              ref={editorRef}
              className="field-area paste__editor"
              value={content}
              onChange={(event) => setContent(event.target.value)}
              placeholder="Paste your text or code here…"
              aria-label="Paste content"
              spellCheck={false}
            />

            <div className="paste__options">
              <label className="paste__option">
                <span>Language</span>
                <select
                  value={language}
                  onChange={(event) => setLanguage(event.target.value as PasteLanguage)}
                  aria-label="Paste language"
                >
                  {PASTE_LANGUAGES.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="paste__option">
                <span>Visibility</span>
                <select
                  value={visibility}
                  onChange={(event) => setVisibility(event.target.value as PasteVisibility)}
                  aria-label="Paste visibility"
                >
                  <option value="unlisted">Unlisted</option>
                  <option value="private">Private</option>
                </select>
              </label>
              <label className="paste__option">
                <span>Expires</span>
                <select
                  value={expiresIn}
                  onChange={(event) => setExpiresIn(event.target.value as PasteExpiry)}
                  aria-label="Paste expiry"
                >
                  {PASTE_EXPIRIES.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="paste__toggle">
                <Switch checked={burn} onChange={setBurn} label="Delete after first read" />
                <span>Delete after first read</span>
              </div>
              <button type="submit" className="btn btn--filled" disabled={busy || !content}>
                {busy ? <span className="spinner" /> : <Icon name="content_paste" />}
                {busy ? 'Making…' : 'Create paste'}
              </button>
            </div>

            <p className="paste__hint">
              Ids are 3 to 6 characters: letters, digits, dash or underscore. Leave the id empty for a random one. Limit is
              200 KB per paste.
            </p>
          </form>

          {error && (
            <div className="paste__error acct-note acct-note--error" role="alert">
              {error}
            </div>
          )}

          <section className="settings-card glass paste__list">
            <div className="paste__list-head">
              <h2 className="settings-card__title">My pastes</h2>
              <button type="button" className="icon-btn" onClick={() => void refresh()} aria-label="Reload pastes" title="Reload pastes">
                <Icon name="refresh" />
              </button>
            </div>

            {loading && pastes.length === 0 && <p className="paste__empty">Loading your pastes…</p>}
            {!loading && pastes.length === 0 && <p className="paste__empty">No pastes yet. Create your first paste above.</p>}

            {pastes.map((paste) => (
              <article key={paste.id} className="paste__item">
                <button type="button" className="paste__item-main" onClick={() => go(`pluto://paste?id=${paste.id}`)}>
                  <span className="paste__item-title">{paste.title || `Paste ${paste.id}`}</span>
                  <span className="paste__item-id">{paste.id}</span>
                  <span className="paste__meta">
                    <span className="chip">{languageLabel(paste.language)}</span>
                    <span className="chip">{paste.visibility === 'private' ? 'Private' : 'Unlisted'}</span>
                    {paste.burn && <span className="chip chip--primary">Burn</span>}
                    <span className="chip">{paste.expiresAt ? `Expires ${new Date(paste.expiresAt).toLocaleDateString()}` : 'No expiry'}</span>
                    <span className="chip">v{paste.currentVersion}</span>
                  </span>
                </button>
                <div className="paste__item-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => void copyText(pasteLink(paste.id), 'Copied paste link')}
                    aria-label={`Copy link to ${paste.id}`}
                    title="Copy link"
                  >
                    <Icon name="link" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => void remove(paste)}
                    aria-label={`Delete ${paste.id}`}
                    title="Delete"
                  >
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

/* ---------- viewer ---------- */

function PasteViewer({ pasteId, user }: { pasteId: string; user: ReturnType<typeof useAccount>['user'] }) {
  const [view, setView] = useState<PasteView | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [status, setStatus] = useState(0)

  const [mode, setMode] = useState<'view' | 'edit'>('view')
  const [rawMode, setRawMode] = useState(false)
  const [lineNumbers, setLineNumbers] = useState(true)
  const [reported, setReported] = useState(false)

  const [versions, setVersions] = useState<PasteVersion[]>([])
  const [currentVersion, setCurrentVersion] = useState(1)
  const [preview, setPreview] = useState<PasteVersionContent | null>(null)

  const [editTitle, setEditTitle] = useState('')
  const [editContent, setEditContent] = useState('')
  const [editLanguage, setEditLanguage] = useState<PasteLanguage>('text')
  const [editVisibility, setEditVisibility] = useState<PasteVisibility>('unlisted')
  const [saving, setSaving] = useState(false)

  const loadedOnce = useRef(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    setStatus(0)
    try {
      const next = await getPaste(pasteId)
      setView(next)
      setPreview(null)
      if (next.isOwner) {
        try {
          const list = await listVersions(pasteId)
          setVersions(list.versions)
          setCurrentVersion(list.currentVersion)
        } catch {
          setVersions([])
        }
      }
    } catch (err) {
      setView(null)
      setStatus(err instanceof Error && 'status' in err ? Number((err as { status?: number }).status) || 0 : 0)
      setError(err instanceof Error ? err.message : 'Could not load this paste.')
    } finally {
      setLoading(false)
      loadedOnce.current = true
    }
  }, [pasteId])

  useEffect(() => {
    void load()
  }, [load])

  function startEdit() {
    if (!view) return
    setEditTitle(view.paste.title)
    setEditContent(view.content)
    setEditLanguage(view.language)
    setEditVisibility(view.paste.visibility)
    setPreview(null)
    setMode('edit')
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !view) return
    if (!editContent) {
      setError('Enter some text to paste.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await updatePaste(pasteId, {
        title: editTitle.trim(),
        content: editContent,
        language: editLanguage,
        visibility: editVisibility,
      })
      setMode('view')
      pushToast('Saved as a new version', 'check_circle')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the paste.')
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!window.confirm('Delete this paste? This cannot be undone.')) return
    try {
      await deletePaste(pasteId)
      pushToast('Paste deleted', 'delete')
      go('pluto://paste')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the paste.')
    }
  }

  async function viewVersion(version: number) {
    setError('')
    try {
      setPreview(await getVersion(pasteId, version))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load that version.')
    }
  }

  async function restore(version: number) {
    setError('')
    try {
      await restoreVersion(pasteId, version)
      pushToast(`Version ${version} restored as a new version`, 'history')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not restore that version.')
    }
  }

  async function report() {
    if (reported) return
    try {
      await reportPaste(pasteId, 'Reported from the paste page')
      setReported(true)
      pushToast('Reported. Thank you.', 'flag')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the report.')
    }
  }

  const shownContent = preview ? preview.content : view?.content ?? ''
  const shownLanguage = preview ? preview.language : view?.language ?? 'text'
  const shownTitle = preview ? preview.title : view?.title ?? ''

  const markdownHtml = useMemo(() => {
    if (shownLanguage !== 'markdown' || rawMode) return ''
    try {
      const html = marked.parse(shownContent, { async: false, gfm: true }) as string
      return DOMPurify.sanitize(html)
    } catch {
      return ''
    }
  }, [shownContent, shownLanguage, rawMode])

  const showMarkdown = shownLanguage === 'markdown' && !rawMode && !preview && mode === 'view'

  return (
    <div className="feature paste">
      <div className="feature__hero">
        <span className="feature__icon">
          <Icon name="content_paste" />
        </span>
        <div>
          <h1>{loading && !view ? 'Paste' : shownTitle || `Paste ${pasteId}`}</h1>
          <p>
            <span className="paste__id-tag">{pasteId}</span>
            {view && (
              <>
                {' · '}
                {languageLabel(shownLanguage)}
                {preview ? ` · viewing version ${preview.version} of ${currentVersion}` : ` · v${view.version}`}
              </>
            )}
          </p>
        </div>
      </div>

      {error && (
        <div className="paste__error acct-note acct-note--error" role="alert">
          {error}
        </div>
      )}

      {loading && !view && <section className="card"><p className="paste__empty">Loading paste…</p></section>}

      {!loading && !view && !error && (
        <section className="card paste__missing">
          <h2 className="settings-card__title">{status === 410 ? 'This paste has expired' : 'Paste not found'}</h2>
          <p className="settings-card__desc">
            {status === 410
              ? 'The paste reached its expiry date and its content is gone.'
              : 'This paste does not exist, was deleted, or is private to its owner.'}
          </p>
          <button type="button" className="btn btn--tonal" onClick={() => go('pluto://paste')}>
            <Icon name="arrow_back" />
            Go to Paste
          </button>
        </section>
      )}

      {view && mode === 'edit' && (
        <form className="settings-card glass paste__composer" onSubmit={saveEdit}>
          <div className="paste__row">
            <label className="field paste__title">
              <Icon name="title" />
              <input
                type="text"
                value={editTitle}
                onChange={(event) => setEditTitle(event.target.value)}
                placeholder="Title (optional)"
                aria-label="Paste title"
                maxLength={200}
              />
            </label>
          </div>
          <textarea
            className="field-area paste__editor"
            value={editContent}
            onChange={(event) => setEditContent(event.target.value)}
            aria-label="Paste content"
            spellCheck={false}
          />
          <div className="paste__options">
            <label className="paste__option">
              <span>Language</span>
              <select value={editLanguage} onChange={(event) => setEditLanguage(event.target.value as PasteLanguage)} aria-label="Paste language">
                {PASTE_LANGUAGES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="paste__option">
              <span>Visibility</span>
              <select value={editVisibility} onChange={(event) => setEditVisibility(event.target.value as PasteVisibility)} aria-label="Paste visibility">
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>
            </label>
            <button type="submit" className="btn btn--filled" disabled={saving || !editContent}>
              {saving ? <span className="spinner" /> : <Icon name="save" />}
              {saving ? 'Saving…' : 'Save new version'}
            </button>
            <button type="button" className="btn btn--outlined" onClick={() => setMode('view')} disabled={saving}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {view && mode === 'view' && (
        <>
          <section className="settings-card glass paste__viewer">
            <div className="paste__toolbar">
              <div className="paste__meta">
                <span className="chip">{languageLabel(shownLanguage)}</span>
                <span className="chip">{view.paste.visibility === 'private' ? 'Private' : 'Unlisted'}</span>
                {view.paste.burn && <span className="chip chip--primary">Burns after read</span>}
                {view.burned && <span className="chip chip--error">Burned</span>}
                <span className="chip">
                  {view.paste.expiresAt ? `Expires ${new Date(view.paste.expiresAt).toLocaleDateString()}` : 'No expiry'}
                </span>
                <span className="chip">{formatSize(new Blob([shownContent]).size)}</span>
              </div>
              <div className="paste__tools">
                {shownLanguage === 'markdown' && (
                  <button type="button" className="btn btn--outlined paste__tool" onClick={() => setRawMode((next) => !next)}>
                    <Icon name={rawMode ? 'visibility' : 'code'} />
                    {rawMode ? 'Rendered' : 'Raw'}
                  </button>
                )}
                {shownLanguage !== 'markdown' && (
                  <button type="button" className="btn btn--outlined paste__tool" onClick={() => setLineNumbers((next) => !next)}>
                    <Icon name="format_list_numbered" />
                    {lineNumbers ? 'No numbers' : 'Numbers'}
                  </button>
                )}
                <button type="button" className="btn btn--outlined paste__tool" onClick={() => void copyText(shownContent, 'Copied paste')}>
                  <Icon name="content_copy" />
                  Copy
                </button>
                <button type="button" className="btn btn--outlined paste__tool" onClick={() => downloadText(pasteId, shownContent)}>
                  <Icon name="download" />
                  Download
                </button>
                <button type="button" className="btn btn--outlined paste__tool" onClick={() => void copyText(pasteLink(pasteId), 'Copied paste link')}>
                  <Icon name="link" />
                  Copy link
                </button>
              </div>
            </div>

            {!view.isOwner && view.paste.burn && !view.burned && (
              <p className="paste__note">
                <Icon name="local_fire_department" />
                This paste deletes itself after this read.
              </p>
            )}

            {preview && (
              <div className="paste__preview">
                <span>
                  <Icon name="history" />
                  Viewing version {preview.version} from {formatDate(preview.createdAt)}. The latest version is v{currentVersion}.
                </span>
                <div className="paste__preview-actions">
                  <button type="button" className="btn btn--tonal paste__tool" onClick={() => void restore(preview.version)}>
                    <Icon name="restore" />
                    Restore this version
                  </button>
                  <button type="button" className="btn btn--outlined paste__tool" onClick={() => setPreview(null)}>
                    Back to latest
                  </button>
                </div>
              </div>
            )}

            {showMarkdown ? (
              <div className="paste__markdown" dangerouslySetInnerHTML={{ __html: markdownHtml }} />
            ) : (
              <PasteCode content={shownContent} language={shownLanguage} lineNumbers={lineNumbers} />
            )}
          </section>

          <div className="paste__actions">
            {view.isOwner && (
              <>
                <button type="button" className="btn btn--tonal" onClick={startEdit}>
                  <Icon name="edit" />
                  Edit
                </button>
                <button type="button" className="btn btn--danger" onClick={() => void remove()}>
                  <Icon name="delete" />
                  Delete
                </button>
              </>
            )}
            {!view.isOwner && (
              <button type="button" className="btn btn--outlined" onClick={() => void report()} disabled={reported}>
                <Icon name="flag" />
                {reported ? 'Reported. Thank you.' : 'Report this paste'}
              </button>
            )}
            <button type="button" className="btn btn--outlined" onClick={() => go('pluto://paste')}>
              <Icon name="add" />
              New paste
            </button>
          </div>

          {view.isOwner && (
            <section className="settings-card glass paste__versions">
              <div className="paste__list-head">
                <h2 className="settings-card__title">Version history</h2>
                <span className="paste__empty">{versions.length} saved</span>
              </div>
              {versions.length === 0 && <p className="paste__empty">No versions recorded yet.</p>}
              {versions.map((item) => (
                <article key={item.version} className={`paste__version${item.version === currentVersion ? ' is-current' : ''}`}>
                  <div className="paste__version-main">
                    <span className="paste__item-title">Version {item.version}</span>
                    <span className="paste__version-meta">
                      {formatDate(item.createdAt)} · {languageLabel(item.language)} · {formatSize(item.size)}
                    </span>
                    {item.title && <span className="paste__version-title">{item.title}</span>}
                  </div>
                  <div className="paste__item-actions">
                    <button
                      type="button"
                      className="btn btn--outlined paste__tool"
                      onClick={() => void viewVersion(item.version)}
                    >
                      <Icon name="visibility" />
                      View
                    </button>
                    {item.version !== currentVersion && (
                      <button
                        type="button"
                        className="btn btn--tonal paste__tool"
                        onClick={() => void restore(item.version)}
                      >
                        <Icon name="restore" />
                        Restore
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  )
}
