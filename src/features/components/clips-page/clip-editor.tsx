import { useEffect, useRef, useState } from 'react'
import { addClip, deleteClip, getClipBlob, updateClip, type ClipMeta } from '@/features/lib/clips/db'
import { sendClipToFriend } from '@/features/lib/clips/share'
import { formatBytes, formatDate, formatDuration, formatPrecise } from '@/features/lib/clips/format'
import { CLIP_MAX_BYTES, capClipToMaxSize, downloadClip, makeThumbnail, trimClip } from '@/features/lib/clips/media'
import { useSocial } from '@/features/hooks/use-social'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'

type ClipEditorProps = {
  clip: ClipMeta
  onClose: () => void
  onChanged: () => void
}

export default function ClipEditor({ clip, onClose, onChanged }: ClipEditorProps) {
  const social = useSocial()
  const [source, setSource] = useState<Blob | null>(null)
  const [blobUrl, setBlobUrl] = useState('')
  const [title, setTitle] = useState(clip.title)
  const [start, setStart] = useState(0)
  const [end, setEnd] = useState(Math.max(0.5, clip.duration / 1000))
  const [exporting, setExporting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const [playingSelection, setPlayingSelection] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [sharingUid, setSharingUid] = useState<string | null>(null)
  const [shareError, setShareError] = useState('')
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    let alive = true
    let url = ''
    getClipBlob(clip.id)
      .then((blob) => {
        if (!alive || !blob) return
        url = URL.createObjectURL(blob)
        setSource(blob)
        setBlobUrl(url)
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [clip.id])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !exporting) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [exporting, onClose])

  useEffect(() => {
    if (!confirming) return
    const timer = window.setTimeout(() => setConfirming(false), 4000)
    return () => window.clearTimeout(timer)
  }, [confirming])

  const durationSec = Math.max(0.5, clip.duration / 1000)
  const selectionSec = Math.max(0, end - start)

  async function commitTitle() {
    const clean = title.trim() || 'Untitled clip'
    if (clean === title) return
    setTitle(clean)
    if (clean === clip.title) return
    await updateClip(clip.id, { title: clean }).catch(() => setMessage('The title could not be saved.'))
    onChanged()
  }

  async function toggleFavorite() {
    try {
      await updateClip(clip.id, { favorite: !clip.favorite })
      onChanged()
    } catch {
      setMessage('The favorite could not be saved.')
    }
  }

  function previewSelection() {
    const video = videoRef.current
    if (!video) return
    setPlayingSelection(true)
    try {
      video.currentTime = start
    } catch {
      // Seeking is optional; playback still previews the selection.
    }
    void video.play().catch(() => setPlayingSelection(false))
  }

  function handleTimeUpdate() {
    const video = videoRef.current
    if (!video || !playingSelection) return
    if (video.currentTime >= end - 0.03) {
      video.pause()
      setPlayingSelection(false)
    }
  }

  async function saveTrim() {
    if (!source || exporting) return
    setExporting(true)
    setProgress(0)
    setMessage('')
    try {
      let trimmed = await trimClip(source, start, end, setProgress)
      let cut = false
      if (trimmed.blob.size > CLIP_MAX_BYTES) {
        const capped = await capClipToMaxSize(trimmed.blob, trimmed.duration, setProgress)
        trimmed = {
          blob: capped.blob,
          mime: capped.mime,
          duration: capped.duration,
          width: capped.width || trimmed.width,
          height: capped.height || trimmed.height,
        }
        cut = capped.cut
      }
      const thumb = (await makeThumbnail(trimmed.blob)) || clip.thumb
      await addClip(
        {
          ...clip,
          id: crypto.randomUUID(),
          title: `${title.trim() || clip.title} (trim)`,
          createdAt: Date.now(),
          duration: Math.max(0, Math.round(trimmed.duration)),
          width: trimmed.width || clip.width,
          height: trimmed.height || clip.height,
          size: trimmed.blob.size,
          mime: trimmed.mime,
          thumb,
          favorite: false,
        },
        trimmed.blob,
      )
      setMessage(cut ? 'Trimmed clip cut at 9.5 MB and saved to your library.' : 'Trimmed clip saved to your library.')
      onChanged()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'The trimmed clip could not be saved.')
    } finally {
      setExporting(false)
    }
  }

  async function download() {
    if (!source || exporting) return
    setMessage('')
    try {
      let blob = source
      let cut = false
      if (source.size > CLIP_MAX_BYTES) {
        setExporting(true)
        setProgress(0)
        setMessage('Cutting clip at 9.5 MB…')
        const capped = await capClipToMaxSize(source, clip.duration, setProgress)
        blob = capped.blob
        cut = capped.cut
      }
      downloadClip({ ...clip, title: title.trim() || clip.title }, blob)
      if (cut) setMessage('Download cut at 9.5 MB.')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'The clip could not be cut for download.')
    } finally {
      setExporting(false)
    }
  }

  async function shareWith(friend: { uid: string; handle: string }) {
    if (!source || sharingUid) return
    setSharingUid(friend.uid)
    setShareError('')
    try {
      await sendClipToFriend({
        clip: { ...clip, title: title.trim() || clip.title },
        blob: source,
        friendUid: friend.uid,
      })
      setShareOpen(false)
      setMessage(`Shared with @${friend.handle} in chat.`)
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Could not share this clip.')
    } finally {
      setSharingUid(null)
    }
  }

  async function remove() {
    if (!confirming) {
      setConfirming(true)
      return
    }
    try {
      await deleteClip(clip.id)
      onChanged()
      onClose()
    } catch {
      setMessage('The clip could not be deleted.')
      setConfirming(false)
    }
  }

  return (
    <div
      className="clip-studio"
      role="dialog"
      aria-modal="true"
      aria-label={`Clip studio: ${title}`}
      onClick={(event) => {
        if (event.target === event.currentTarget && !exporting) onClose()
      }}
    >
      <div className="clip-studio__shell">
        <header className="clip-studio__head">
          <div className="clip-studio__heading">
            <span className="clip-studio__eyebrow">Clip studio</span>
            <input
              className="clip-studio__title"
              value={title}
              maxLength={90}
              aria-label="Clip title"
              spellCheck={false}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={() => void commitTitle()}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
              }}
            />
          </div>

          <div className="clip-studio__head-actions">
            <button
              type="button"
              className={`clip-studio__icon-btn${clip.favorite ? ' is-on' : ''}`}
              onClick={() => void toggleFavorite()}
              aria-pressed={clip.favorite}
              aria-label={clip.favorite ? 'Remove from favorites' : 'Add to favorites'}
              title={clip.favorite ? 'Remove from favorites' : 'Add to favorites'}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" />
              </svg>
            </button>
            <span className="clip-studio__local">Saved online</span>
            <button type="button" className="clip-studio__icon-btn clip-studio__close" onClick={onClose} aria-label="Close studio">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
              </svg>
            </button>
          </div>
        </header>

        <div className="clip-studio__body">
          <div className="clip-studio__viewer">
            <div className="clip-studio__stage">
              {blobUrl ? (
                <video
                  ref={videoRef}
                  className="clip-studio__video"
                  src={blobUrl}
                  controls
                  playsInline
                  onTimeUpdate={handleTimeUpdate}
                />
              ) : (
                <span className="clip-studio__loading">{failed ? 'This clip is unavailable.' : 'Loading clip…'}</span>
              )}
            </div>

            <dl className="clip-studio__facts">
              <div className="clip-studio__fact">
                <dt>Duration</dt>
                <dd>{formatDuration(clip.duration)}</dd>
              </div>
              <div className="clip-studio__fact">
                <dt>Resolution</dt>
                <dd>{clip.width && clip.height ? `${clip.width}×${clip.height}` : '-'}</dd>
              </div>
              <div className="clip-studio__fact">
                <dt>Size</dt>
                <dd>{formatBytes(clip.size)}</dd>
              </div>
              <div className="clip-studio__fact">
                <dt>Recorded</dt>
                <dd>{formatDate(clip.createdAt)}</dd>
              </div>
            </dl>
          </div>

          <aside className="clip-studio__panel">
            <section className="clip-studio__card">
              <div className="clip-studio__card-head">
                <h2 className="clip-studio__section-title">Trim</h2>
                <span className="clip-studio__selection">
                  {exporting && (
                    <img className="clip-studio__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                  )}
                  {exporting ? `Saving ${Math.round(progress * 100)}%` : `${formatPrecise(selectionSec)} selected`}
                </span>
              </div>

              <div className="clip-studio__range">
                <label htmlFor="clip-trim-start">
                  Start <output htmlFor="clip-trim-start">{formatPrecise(start)}</output>
                </label>
                <input
                  id="clip-trim-start"
                  type="range"
                  min={0}
                  max={durationSec}
                  step={0.1}
                  value={start}
                  onChange={(event) => setStart(Math.min(Number(event.target.value), end - 0.5))}
                />
              </div>

              <div className="clip-studio__range">
                <label htmlFor="clip-trim-end">
                  End <output htmlFor="clip-trim-end">{formatPrecise(end)}</output>
                </label>
                <input
                  id="clip-trim-end"
                  type="range"
                  min={0}
                  max={durationSec}
                  step={0.1}
                  value={end}
                  onChange={(event) => setEnd(Math.max(Number(event.target.value), start + 0.5))}
                />
              </div>

              {exporting && (
                <div className="clip-studio__progress" role="progressbar" aria-valuenow={Math.round(progress * 100)}>
                  <span style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
              )}

              <div className="clip-studio__buttons">
                <button
                  type="button"
                  className="clip-studio__btn"
                  onClick={previewSelection}
                  disabled={!blobUrl || exporting}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M8.5 5.9v12.2l9.5-6.1z" />
                  </svg>
                  Preview
                </button>
                <button
                  type="button"
                  className="clip-studio__btn clip-studio__btn--primary"
                  onClick={() => void saveTrim()}
                  disabled={!source || exporting}
                >
                  {exporting ? 'Saving…' : 'Save as new clip'}
                </button>
              </div>
            </section>

            <section className="clip-studio__actions">
              <button
                type="button"
                className="clip-studio__btn"
                onClick={() => {
                  setShareError('')
                  setShareOpen((open) => !open)
                }}
                disabled={!source || exporting || sharingUid !== null}
                aria-expanded={shareOpen}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="6" cy="12" r="2.2" />
                  <circle cx="17" cy="6.4" r="2.2" />
                  <circle cx="17" cy="17.6" r="2.2" />
                  <path d="m8 11 7-3.7M8 13l7 3.7" />
                </svg>
                Share
              </button>
              <button
                type="button"
                className="clip-studio__btn"
                onClick={() => void download()}
                disabled={!source || exporting}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14" />
                </svg>
                Download
              </button>
              <button type="button" className="clip-studio__btn clip-studio__btn--danger" onClick={() => void remove()}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 7h14M10 7V5h4v2M8 7l.7 12h6.6L16 7" />
                </svg>
                {confirming ? 'Confirm delete' : 'Delete'}
              </button>
            </section>

            {shareOpen && (
              <section className="clip-studio__share">
                <div className="clip-studio__share-head">
                  <span className="clip-studio__section-title">Share to friend</span>
                  <button
                    type="button"
                    className="clip-studio__share-close"
                    onClick={() => setShareOpen(false)}
                    aria-label="Close share list"
                  >
                    ×
                  </button>
                </div>

                {social.status === 'loading' && <p className="clip-studio__share-note">Loading friends…</p>}
                {social.status === 'signed-out' && (
                  <p className="clip-studio__share-note">Sign in to share clips with friends.</p>
                )}
                {social.status === 'ready' && social.friends.length === 0 && (
                  <p className="clip-studio__share-note">No friends yet. Add a friend in Members first.</p>
                )}
                {social.status === 'ready' && social.friends.length > 0 && (
                  <div className="clip-studio__friends">
                    {social.friends.map((friend) => (
                      <button
                        key={friend.uid}
                        type="button"
                        className="clip-studio__friend"
                        disabled={sharingUid !== null}
                        onClick={() => void shareWith(friend)}
                      >
                        <ProfileAvatar
                          photoUrl={friend.photoUrl}
                          name={friend.name}
                          handle={friend.handle}
                          size={28}
                        />
                        <span className="clip-studio__friend-copy">
                          <span className="clip-studio__friend-name">{friend.name || friend.handle}</span>
                          <span className="clip-studio__friend-handle">@{friend.handle}</span>
                        </span>
                        {sharingUid === friend.uid ? (
                          <img
                            className="clip-studio__share-spinner"
                            src="/spinner.svg"
                            alt=""
                            aria-hidden="true"
                            draggable={false}
                          />
                        ) : (
                          <span className="clip-studio__friend-send">send</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
                {shareError && <p className="clip-studio__share-note is-error">{shareError}</p>}
              </section>
            )}

            <p className={`clip-studio__note${failed ? ' is-error' : ''}`}>
              {message || 'Trims are saved as a new clip. Clips are encrypted in your browser and saved online through Stelena.'}
            </p>
          </aside>
        </div>
      </div>
    </div>
  )
}
