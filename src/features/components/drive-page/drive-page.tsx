import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import Modal from '@/features/components/modal/modal'
import { currentSession, isSignedIn, onAuthChange } from '@/lib/cloud-store'
import { formatBytes, formatDate } from '@/features/lib/clips/format'
import { loadOtherStorage, type OtherStorage, type StorageItem } from '@/features/lib/drive/storage'
import { listFriends, type Friend } from '@/features/lib/social/api'
import { sendDriveFileToFriend } from '@/features/lib/drive/share'
import {
  dataPreview,
  deleteAllUserDataDoc,
  deleteAllUserDataGroup,
  loadAllUserData,
  type AllUserData,
  type UserDataDoc,
  type UserDataGroup,
} from '@/features/lib/drive/all-data'
import {
  DRIVE_MAX_FILE_BYTES,
  DRIVE_QUOTA_BYTES,
  buildDriveShareLink,
  createDriveFolder,
  createDriveShare,
  deleteDriveFile,
  deleteDriveFolder,
  driveUsage,
  getDriveFileBlob,
  getDriveShare,
  getSharedDriveBlob,
  listDrive,
  listDriveShares,
  parseDriveShareHash,
  renameDriveFile,
  renameDriveFolder,
  revokeDriveShare,
  subscribeDrive,
  uploadDriveFile,
  type DriveFile,
  type DriveFolder,
  type DriveShare,
} from '@/features/lib/drive/db'
import './drive-page.css'

type Sort = 'name' | 'newest' | 'oldest' | 'size'
type ViewMode = 'grid' | 'list'
type DriveSection = 'files' | 'clips' | 'ai' | 'chat' | 'all'
type PreviewKind = 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'none'

type PreviewState = {
  status: 'loading' | 'ready' | 'error'
  url?: string
  text?: string
  error?: string
}

type Toast = { text: string; error: boolean }

const SORTS: { value: Sort; label: string }[] = [
  { value: 'name', label: 'name' },
  { value: 'newest', label: 'newest' },
  { value: 'oldest', label: 'oldest' },
  { value: 'size', label: 'size' },
]

const SECTION_OPTIONS: { id: DriveSection; label: string }[] = [
  { id: 'files', label: 'files' },
  { id: 'clips', label: 'clips' },
  { id: 'ai', label: 'ai' },
  { id: 'chat', label: 'chat' },
  { id: 'all', label: 'all data' },
]

const VIEW_OPTIONS: { value: ViewMode; label: string }[] = [
  { value: 'grid', label: 'grid' },
  { value: 'list', label: 'list' },
]

const EXPIRY_OPTIONS: { value: string; label: string }[] = [
  { value: '1', label: '1 day' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: 'never', label: 'Never' },
]

const SECTION_COPY: Record<
  Exclude<DriveSection, 'files' | 'all'>,
  { hint: string; emptyTitle: string; emptyText: string; action: string; href: string }
> = {
  clips: {
    hint: 'Clips count toward your Drive storage. Click a clip to preview it here, or open Clips to trim or delete it.',
    emptyTitle: 'No clips stored',
    emptyText: 'Clips you record and save online show up here and count toward your storage.',
    action: 'open clips',
    href: 'pluto://clips',
  },
  ai: {
    hint: 'Photos and files from AI chats count toward your Drive storage. Click one to preview it here, or open AI to manage the chats.',
    emptyTitle: 'No AI files stored',
    emptyText: 'Generated Stelena photos and files attached to AI chats show up here and count toward your storage.',
    action: 'open ai',
    href: 'pluto://ai',
  },
  chat: {
    hint: 'Files sent in encrypted chats count toward your Drive storage. Click one to preview it here, or open the chat to manage it.',
    emptyTitle: 'No chat files stored',
    emptyText: 'Files you send and receive in encrypted chats show up here and count toward your storage.',
    action: 'open chat',
    href: 'pluto://social?section=chats',
  },
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'svg', 'heic', 'heif'])
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv'])
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'])

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'rst', 'json', 'jsonl', 'csv', 'tsv', 'xml', 'yaml', 'yml',
  'html', 'htm', 'css', 'scss', 'less', 'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'py',
  'java', 'c', 'h', 'cpp', 'hpp', 'cs', 'go', 'rs', 'rb', 'php', 'sh', 'bash', 'zsh',
  'sql', 'log', 'ini', 'toml', 'cfg', 'conf', 'env', 'srt', 'vtt', 'tex',
])

function errorText(err: unknown, fallback: string) {
  const message = err instanceof Error ? err.message : ''
  return message || fallback
}

function extOf(name: string) {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return 'FILE'
  return name.slice(dot + 1).toUpperCase().slice(0, 4)
}

function previewKind(name: string, mime: string): PreviewKind {
  const type = mime.toLowerCase()
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  if (type.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) return 'image'
  if (type.startsWith('video/') || VIDEO_EXTENSIONS.has(ext)) return 'video'
  if (type.startsWith('audio/') || AUDIO_EXTENSIONS.has(ext)) return 'audio'
  if (type === 'application/pdf' || ext === 'pdf') return 'pdf'
  if (type.startsWith('text/') || TEXT_EXTENSIONS.has(ext)) return 'text'
  return 'none'
}

function downloadUrl(url: string, name: string) {
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

function useBlobPreview(loader: () => Promise<Blob>, key: string, fileName: string, mime: string): PreviewState {
  const [state, setState] = useState<PreviewState>({ status: 'loading' })
  const kind = previewKind(fileName, mime)

  useEffect(() => {
    let alive = true
    let url = ''
    setState({ status: 'loading' })
    loader()
      .then(async (blob) => {
        if (!alive) return
        url = URL.createObjectURL(blob)
        if (kind === 'text') {
          const text = await blob.slice(0, 200000).text()
          if (!alive) return
          setState({ status: 'ready', url, text })
        } else {
          setState({ status: 'ready', url })
        }
      })
      .catch((err: unknown) => {
        if (alive) setState({ status: 'error', error: errorText(err, 'Could not open this file.') })
      })
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [key])

  return state
}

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

const FolderIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3.2 7.4a2 2 0 0 1 2-2h4l2 2.2h7.6a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.2a2 2 0 0 1-2-2z" />
  </svg>
)

const CloudIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7.5 18.2a4.2 4.2 0 0 1-.5-8.37 5.3 5.3 0 0 1 10.24 1.1 3.7 3.7 0 0 1 .26 7.27z" />
    <path d="M12 12.4v4.4m-2-2.3 2 2.3 2-2.3" />
  </svg>
)

const UploadIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 16V5m-4 4 4-4 4 4" />
    <path d="M4 16.5v1.7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.7" />
  </svg>
)

const PlusIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
)

function DrivePreviewStage({
  file,
  state,
}: {
  file: { name: string; mime: string }
  state: PreviewState
}) {
  const kind = previewKind(file.name, file.mime)

  if (state.status === 'loading') {
    return (
      <div className="drive-preview drive-preview--center">
        <img className="drive-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
        Opening file…
      </div>
    )
  }

  if (state.status === 'error') {
    return <div className="drive-preview drive-preview--center">{state.error || 'Could not open this file.'}</div>
  }

  if (kind === 'image' && state.url) {
    return (
      <div className="drive-preview drive-preview--center">
        <img className="drive-preview__image" src={state.url} alt={file.name} draggable={false} />
      </div>
    )
  }
  if (kind === 'video' && state.url) {
    return (
      <div className="drive-preview drive-preview--center">
        <video className="drive-preview__video" src={state.url} controls playsInline />
      </div>
    )
  }
  if (kind === 'audio' && state.url) {
    return (
      <div className="drive-preview drive-preview--center">
        <audio className="drive-preview__audio" src={state.url} controls />
      </div>
    )
  }
  if (kind === 'pdf' && state.url) {
    return (
      <div className="drive-preview">
        <iframe className="drive-preview__frame" src={state.url} title={file.name} />
      </div>
    )
  }
  if (kind === 'text') {
    return (
      <div className="drive-preview drive-preview--text">
        <pre className="drive-preview__text">{state.text ?? ''}</pre>
      </div>
    )
  }
  return (
    <div className="drive-preview drive-preview--center">
      This file type has no preview. Use download to open it.
    </div>
  )
}

type DriveSelectOption = { value: string; label: string; note?: string }

function DriveSelect({
  value,
  options,
  onChange,
  label,
}: {
  value: string
  options: DriveSelectOption[]
  onChange: (value: string) => void
  label: string
}) {
  const [open, setOpen] = useState(false)
  const [menuStyle, setMenuStyle] = useState<{ top: number; left: number; width: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const current = options.find((option) => option.value === value) ?? options[0]

  useEffect(() => {
    if (!open) {
      setMenuStyle(null)
      return
    }
    function update() {
      const button = buttonRef.current
      if (!button) return
      const rect = button.getBoundingClientRect()
      const width = Math.max(rect.width, 156)
      const estimated = Math.min(options.length * 36 + 12, 280)
      const openUp = window.innerHeight - rect.bottom < estimated + 12 && rect.top > estimated + 12
      setMenuStyle({
        top: openUp ? Math.max(8, rect.top - estimated - 6) : Math.min(window.innerHeight - 8, rect.bottom + 6),
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        width,
      })
    }
    update()
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open, options.length])

  return (
    <div className="drive-select">
      <button
        ref={buttonRef}
        type="button"
        className={`drive-input drive-select__control${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((next) => !next)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        <span className="drive-select__value">{current?.label}</span>
        {current?.note && <span className="drive-select__note">{current.note}</span>}
        <svg className="drive-select__chevron" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open &&
        menuStyle &&
        createPortal(
          <div
            ref={menuRef}
            className="drive-select__menu"
            role="listbox"
            aria-label={label}
            style={{ top: menuStyle.top, left: menuStyle.left, width: menuStyle.width }}
          >
            {options.map((option) => {
              const on = option.value === value
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={on}
                  className={`drive-select__option${on ? ' is-on' : ''}`}
                  onClick={() => {
                    onChange(option.value)
                    setOpen(false)
                    buttonRef.current?.focus()
                  }}
                >
                  <span className="drive-select__option-label">{option.label}</span>
                  {option.note && <span className="drive-select__option-note">{option.note}</span>}
                  {on && (
                    <svg className="drive-select__check" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m5 12.5 4.5 4.5L19 7" />
                    </svg>
                  )}
                </button>
              )
            })}
          </div>,
          document.body,
        )}
    </div>
  )
}

function DriveCardThumb({
  itemKey,
  name,
  mime,
  badge,
  thumb,
  load,
}: {
  itemKey: string
  name: string
  mime: string
  badge: string
  thumb?: string
  load?: () => Promise<Blob>
}) {
  const kind = previewKind(name, mime)
  const canPreview = !thumb && (kind === 'image' || kind === 'video') && Boolean(load)
  const [url, setUrl] = useState('')
  const holderRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    setUrl('')
    if (!canPreview || !load) return
    const node = holderRef.current
    if (!node) return
    let alive = true
    let objectUrl = ''
    let observer: IntersectionObserver | null = null
    let started = false
    const start = () => {
      if (started) return
      started = true
      load()
        .then((blob) => {
          if (!alive) return
          objectUrl = URL.createObjectURL(blob)
          setUrl(objectUrl)
        })
        .catch(() => {
          // Keep the file badge when the preview cannot load.
        })
    }
    if (typeof IntersectionObserver === 'undefined') {
      start()
    } else {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            observer?.disconnect()
            observer = null
            start()
          }
        },
        { rootMargin: '160px' },
      )
      observer.observe(node)
    }
    return () => {
      alive = false
      observer?.disconnect()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
    // The stable key identifies the file; load is rebuilt on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemKey, canPreview])

  const showThumb = Boolean(thumb || url)

  return (
    <span ref={holderRef} className={`drive-card__icon${showThumb ? ' drive-card__icon--thumb' : ''}`} aria-hidden="true">
      {thumb ? (
        <img src={thumb} alt="" loading="lazy" draggable={false} />
      ) : url ? (
        kind === 'video' ? (
          <video src={url} muted playsInline preload="metadata" />
        ) : (
          <img src={url} alt="" draggable={false} />
        )
      ) : (
        <span className="drive-card__ext">{badge}</span>
      )}
    </span>
  )
}

function DrivePreviewModal({
  file,
  onClose,
  onShare,
  onRename,
  onDelete,
}: {
  file: DriveFile
  onClose: () => void
  onShare: () => void
  onRename: () => void
  onDelete: () => void
}) {
  const preview = useBlobPreview(() => getDriveFileBlob(file), file.id, file.name, file.mime)

  return (
    <Modal className="drive-modal" label={`Preview ${file.name}`} onClose={onClose}>
      <div className="drive-dialog">
        <div className="drive-dialog__head">
          <div className="drive-dialog__heading">
            <h3 className="drive-dialog__title">{file.name}</h3>
            <p className="drive-dialog__meta">
              {formatBytes(file.size)} · {file.mime || 'unknown type'} · {formatDate(file.updatedAt || file.createdAt)}
            </p>
          </div>
          <button type="button" className="drive-dialog__close" onClick={onClose} aria-label="Close preview">
            ×
          </button>
        </div>

        <DrivePreviewStage file={file} state={preview} />

        <p className="drive-dialog__note">
          Files are encrypted in your browser before upload. Only your account can decrypt them.
        </p>

        <div className="drive-dialog__actions">
          <button
            type="button"
            className="drive-btn drive-btn--primary"
            disabled={preview.status !== 'ready' || !preview.url}
            onClick={() => preview.url && downloadUrl(preview.url, file.name)}
          >
            download
          </button>
          <button type="button" className="drive-btn" onClick={onShare}>
            share link
          </button>
          <button type="button" className="drive-btn" onClick={onRename}>
            rename
          </button>
          <button type="button" className="drive-btn drive-btn--danger" onClick={onDelete}>
            delete
          </button>
        </div>
      </div>
    </Modal>
  )
}

function OtherPreviewModal({
  item,
  section,
  onClose,
}: {
  item: StorageItem
  section: Exclude<DriveSection, 'files' | 'all'>
  onClose: () => void
}) {
  const preview = useBlobPreview(
    () => (item.load ? item.load() : Promise.reject(new Error('This file cannot be opened here.'))),
    item.id,
    item.name,
    item.mime,
  )
  const copy = SECTION_COPY[section]

  return (
    <Modal className="drive-modal" label={`Preview ${item.name}`} onClose={onClose}>
      <div className="drive-dialog">
        <div className="drive-dialog__head">
          <div className="drive-dialog__heading">
            <h3 className="drive-dialog__title">{item.name}</h3>
            <p className="drive-dialog__meta">
              {item.detail ? `${item.detail} · ` : ''}
              {formatBytes(item.size)} · {item.mime || 'unknown type'}
              {item.createdAt > 0 ? ` · ${formatDate(item.createdAt)}` : ''}
            </p>
          </div>
          <button type="button" className="drive-dialog__close" onClick={onClose} aria-label="Close preview">
            ×
          </button>
        </div>

        <DrivePreviewStage file={item} state={preview} />

        <p className="drive-dialog__note">This file is decrypted in your browser for the preview.</p>

        <div className="drive-dialog__actions">
          <button
            type="button"
            className="drive-btn drive-btn--primary"
            disabled={preview.status !== 'ready' || !preview.url}
            onClick={() => preview.url && downloadUrl(preview.url, item.name)}
          >
            download
          </button>
          <button
            type="button"
            className="drive-btn"
            onClick={() => {
              onClose()
              window.dispatchEvent(new CustomEvent('plu:navigate', { detail: copy.href }))
            }}
          >
            {copy.action}
          </button>
        </div>
      </div>
    </Modal>
  )
}

function AllDocModal({
  group,
  doc,
  onClose,
  onNavigate,
  onDelete,
}: {
  group: UserDataGroup
  doc: UserDataDoc
  onClose: () => void
  onNavigate: (href: string) => void
  onDelete: () => void
}) {
  const path = group.id === 'drive_shares' ? `drive_shares/${doc.id}` : `users/{uid}/${group.id}/${doc.id}`

  return (
    <Modal className="drive-modal" label={`View ${doc.name}`} onClose={onClose}>
      <div className="drive-dialog">
        <div className="drive-dialog__head">
          <div className="drive-dialog__heading">
            <p className="drive-share-panel__eyebrow">{group.label}</p>
            <h3 className="drive-dialog__title">{doc.name}</h3>
            <p className="drive-dialog__meta">
              {doc.detail ? `${doc.detail} · ` : ''}
              {formatBytes(doc.size)}
              {doc.createdAt > 0 ? ` · ${formatDate(doc.createdAt)}` : ''}
            </p>
          </div>
          <button type="button" className="drive-dialog__close" onClick={onClose} aria-label="Close view">
            ×
          </button>
        </div>

        <p className="drive-dialog__note">{group.description}</p>
        {group.warning && <p className="drive-dialog__note drive-all__warning">{group.warning}</p>}

        <div className="drive-preview drive-preview--text">
          <pre className="drive-preview__text">{dataPreview(doc.data)}</pre>
        </div>

        <p className="drive-dialog__note">Saved at {path}</p>

        <div className="drive-dialog__actions">
          <button type="button" className="drive-btn drive-btn--primary" onClick={onDelete}>
            delete
          </button>
          {group.href && (
            <button
              type="button"
              className="drive-btn"
              onClick={() => {
                const href = group.href
                onClose()
                if (href) onNavigate(href)
              }}
            >
              {group.action || 'open'}
            </button>
          )}
          <button type="button" className="drive-btn" onClick={onClose}>
            close
          </button>
        </div>
      </div>
    </Modal>
  )
}

function DriveShareModal({
  file,
  shares,
  ownerName,
  onClose,
  onRefresh,
  onToast,
}: {
  file: DriveFile
  shares: DriveShare[]
  ownerName: string
  onClose: () => void
  onRefresh: () => Promise<void>
  onToast: (text: string, error: boolean) => void
}) {
  const [expiry, setExpiry] = useState('7')
  const [busy, setBusy] = useState('')
  const [copied, setCopied] = useState(false)
  const [friends, setFriends] = useState<Friend[]>([])
  const [friendsLoading, setFriendsLoading] = useState(true)
  const [friendUid, setFriendUid] = useState('')
  const [sending, setSending] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    const user = currentSession()
    if (!user) {
      setFriendsLoading(false)
      return
    }
    setFriendsLoading(true)
    listFriends(user.uid)
      .then((list) => {
        if (alive) setFriends(list)
      })
      .catch(() => {
        if (alive) setFriends([])
      })
      .finally(() => {
        if (alive) setFriendsLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  const selectedFriendUid =
    friendUid && friends.some((friend) => friend.uid === friendUid) ? friendUid : friends[0]?.uid ?? ''
  const selectedFriend = friends.find((friend) => friend.uid === selectedFriendUid) ?? null

  async function sendToFriend() {
    if (!selectedFriend || sending) return
    setSending(true)
    try {
      await sendDriveFileToFriend({ file, friendUid: selectedFriend.uid })
      onToast(`Shared with ${selectedFriend.name || `@${selectedFriend.handle}`} in chat.`, false)
    } catch (err) {
      onToast(errorText(err, 'Could not send the file.'), true)
    } finally {
      setSending(false)
    }
  }

  const now = Date.now()
  const activeShare =
    shares
      .filter(
        (share) =>
          share.fileDocId === file.id &&
          !share.revoked &&
          (share.expiresAt === 0 || share.expiresAt > now),
      )
      .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null
  const link = activeShare ? buildDriveShareLink(activeShare.token, file.key, file.iv) : ''

  async function create() {
    if (busy) return
    setBusy('create')
    try {
      const expiresAt = expiry === 'never' ? 0 : Date.now() + Number(expiry) * 86_400_000
      await createDriveShare(file, ownerName, expiresAt)
      await onRefresh()
      onToast('Share link created.', false)
    } catch (err) {
      onToast(errorText(err, 'Could not create the share link.'), true)
    } finally {
      setBusy('')
    }
  }

  async function revoke() {
    if (!activeShare || busy) return
    setBusy('revoke')
    try {
      await revokeDriveShare(activeShare.token)
      await onRefresh()
      onToast('Share link revoked.', false)
    } catch (err) {
      onToast(errorText(err, 'Could not revoke the share link.'), true)
    } finally {
      setBusy('')
    }
  }

  async function copy() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      inputRef.current?.select()
      onToast('Could not copy. Select the link and copy it by hand.', true)
    }
  }

  return (
    <Modal className="drive-modal drive-modal--small" label={`Share ${file.name}`} onClose={onClose}>
      <div className="drive-dialog">
        <div className="drive-dialog__head">
          <div className="drive-dialog__heading">
            <h3 className="drive-dialog__title">Share file</h3>
            <p className="drive-dialog__meta">{file.name}</p>
          </div>
          <button type="button" className="drive-dialog__close" onClick={onClose} aria-label="Close share">
            ×
          </button>
        </div>

        {activeShare ? (
          <>
            <label className="drive-field">
              <span className="drive-field__label">read-only link</span>
              <div className="drive-share-row">
                <input
                  ref={inputRef}
                  className="drive-input"
                  type="text"
                  readOnly
                  value={link}
                  onFocus={(event) => event.target.select()}
                />
                <button type="button" className="drive-btn drive-btn--primary" onClick={() => void copy()}>
                  {copied ? 'copied' : 'copy'}
                </button>
              </div>
            </label>
            <p className="drive-dialog__note">
              {activeShare.expiresAt === 0 ? 'This link does not expire.' : `This link expires ${formatDate(activeShare.expiresAt)}.`}
            </p>
            <div className="drive-dialog__actions">
              <button type="button" className="drive-btn drive-btn--danger" onClick={() => void revoke()} disabled={busy === 'revoke'}>
                {busy === 'revoke' ? 'revoking…' : 'revoke link'}
              </button>
              <button type="button" className="drive-btn" onClick={onClose}>
                close
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="drive-field">
              <span className="drive-field__label">link expires</span>
              <DriveSelect value={expiry} options={EXPIRY_OPTIONS} onChange={setExpiry} label="Link expires" />
            </div>
            <p className="drive-dialog__note">
              Anyone with the link must sign in to view and download this file. The file key stays in the link.
            </p>
            <div className="drive-dialog__actions">
              <button
                type="button"
                className="drive-btn drive-btn--primary"
                onClick={() => void create()}
                disabled={busy === 'create'}
              >
                {busy === 'create' ? 'creating…' : 'create link'}
              </button>
              <button type="button" className="drive-btn" onClick={onClose}>
                cancel
              </button>
            </div>
          </>
        )}

        <div className="drive-share-friends">
          <span className="drive-field__label">send to friend</span>
          {friendsLoading ? (
            <p className="drive-dialog__note">Loading friends…</p>
          ) : friends.length === 0 ? (
            <p className="drive-dialog__note">No friends yet. Add a friend in Members first.</p>
          ) : (
            <>
              <div className="drive-share-row">
                <DriveSelect
                  value={selectedFriendUid}
                  options={friends.map((friend) => ({
                    value: friend.uid,
                    label: friend.name || friend.handle || 'Friend',
                    note: friend.handle ? `@${friend.handle}` : undefined,
                  }))}
                  onChange={setFriendUid}
                  label="Friend to send the file to"
                />
                <button
                  type="button"
                  className="drive-btn drive-btn--primary"
                  onClick={() => void sendToFriend()}
                  disabled={sending || !selectedFriend}
                >
                  {sending ? 'sending…' : 'send'}
                </button>
              </div>
              <p className="drive-dialog__note">
                The file is encrypted again and sent as a chat file message.
              </p>
            </>
          )}
        </div>

        <p className="drive-dialog__note">
          Revoking blocks the share page. Anyone who already downloaded the file keeps their copy.
        </p>
      </div>
    </Modal>
  )
}

function SharedFilePanel({ share, creds }: { share: DriveShare; creds: { key: string; iv: string } }) {
  const preview = useBlobPreview(
    () => getSharedDriveBlob(share, creds.key, creds.iv),
    `share:${share.token}`,
    share.name,
    share.mime,
  )

  return (
    <div className="drive-page__share">
      <div className="drive-share-panel">
        <div className="drive-dialog__head">
          <div className="drive-dialog__heading">
            <p className="drive-share-panel__eyebrow">shared file</p>
            <h2 className="drive-dialog__title">{share.name}</h2>
            <p className="drive-dialog__meta">
              {formatBytes(share.size)} · shared by {share.ownerName}
              {share.expiresAt > 0 ? ` · expires ${formatDate(share.expiresAt)}` : ''}
            </p>
          </div>
        </div>

        <DrivePreviewStage file={share} state={preview} />

        <div className="drive-dialog__actions">
          <button
            type="button"
            className="drive-btn drive-btn--primary"
            disabled={preview.status !== 'ready' || !preview.url}
            onClick={() => preview.url && downloadUrl(preview.url, share.name)}
          >
            download
          </button>
          <button
            type="button"
            className="drive-btn"
            onClick={() => window.dispatchEvent(new CustomEvent('plu:navigate', { detail: 'pluto://drive' }))}
          >
            open drive
          </button>
        </div>

        <p className="drive-dialog__note">This link is read-only. The file is decrypted in your browser.</p>
      </div>
    </div>
  )
}

function DriveShareView({ token, shareHash }: { token: string; shareHash: string }) {
  const [signedIn, setSignedIn] = useState(isSignedIn())
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading')
  const [error, setError] = useState('')
  const [share, setShare] = useState<DriveShare | null>(null)
  const [creds, setCreds] = useState<{ key: string; iv: string } | null>(null)

  useEffect(() => onAuthChange((user) => setSignedIn(!!user)), [])

  useEffect(() => {
    if (!signedIn) return
    const parsed = parseDriveShareHash(shareHash)
    if (!parsed) {
      setError('This share link is missing or has a broken file key.')
      setStatus('error')
      return
    }
    setCreds(parsed)
    let alive = true
    setStatus('loading')
    getDriveShare(token)
      .then((next) => {
        if (!alive) return
        if (!next) throw new Error('This share link is invalid or was revoked.')
        if (next.revoked) throw new Error('This share link was revoked.')
        if (next.expiresAt > 0 && Date.now() > next.expiresAt) throw new Error('This share link has expired.')
        setShare(next)
        setStatus('ready')
      })
      .catch((err: unknown) => {
        if (!alive) return
        setError(errorText(err, 'Could not open this shared file.'))
        setStatus('error')
      })
    return () => {
      alive = false
    }
  }, [signedIn, token, shareHash])

  if (!signedIn) {
    return (
      <div className="drive-page">
        <div className="drive-page__share">
          <div className="drive-empty">
            <span className="drive-empty__icon" aria-hidden="true">
              <CloudIcon />
            </span>
            <h3>Sign in to open this file</h3>
            <p>Shared Drive files are encrypted. Sign in to your Plutonium account to download and decrypt this file.</p>
            <button
              type="button"
              className="drive-btn drive-btn--primary"
              onClick={() => window.dispatchEvent(new CustomEvent('plu:open-account'))}
            >
              sign in
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (status === 'loading') {
    return (
      <div className="drive-page">
        <div className="drive-page__share">
          <p className="drive-page__note drive-page__note--loading">
            <img className="drive-page__spinner drive-page__spinner--lg" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
            Opening shared file…
          </p>
        </div>
      </div>
    )
  }

  if (status === 'error' || !share || !creds) {
    return (
      <div className="drive-page">
        <div className="drive-page__share">
          <div className="drive-empty">
            <span className="drive-empty__icon" aria-hidden="true">
              <CloudIcon />
            </span>
            <h3>This link cannot open</h3>
            <p>{error || 'This shared file is unavailable.'}</p>
            <button
              type="button"
              className="drive-btn drive-btn--primary"
              onClick={() => window.dispatchEvent(new CustomEvent('plu:navigate', { detail: 'pluto://drive' }))}
            >
              open drive
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="drive-page">
      <SharedFilePanel share={share} creds={creds} />
    </div>
  )
}

function DriveHome({ initialQuery = '' }: { initialQuery?: string }) {
  const [signedIn, setSignedIn] = useState(isSignedIn())
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [folders, setFolders] = useState<DriveFolder[]>([])
  const [files, setFiles] = useState<DriveFile[]>([])
  const [shares, setShares] = useState<DriveShare[]>([])
  const [query, setQuery] = useState(initialQuery)
  const [sort, setSort] = useState<Sort>('name')
  const [view, setView] = useState<ViewMode>('grid')
  const [section, setSection] = useState<DriveSection>('files')
  const [other, setOther] = useState<OtherStorage | null>(null)
  const [otherLoading, setOtherLoading] = useState(false)
  const [allData, setAllData] = useState<AllUserData | null>(null)
  const [allLoading, setAllLoading] = useState(false)
  const [allGroup, setAllGroup] = useState('')
  const [allView, setAllView] = useState<{ groupId: string; docId: string } | null>(null)
  const [allDelete, setAllDelete] = useState<{ groupId: string; docId?: string; name: string; warning?: string } | null>(null)
  const [allBusy, setAllBusy] = useState('')
  const [currentFolderId, setCurrentFolderId] = useState('')
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [otherPreviewId, setOtherPreviewId] = useState<string | null>(null)
  const [shareId, setShareId] = useState<string | null>(null)
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [renameTarget, setRenameTarget] = useState<{ kind: 'file' | 'folder'; id: string; name: string } | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'file' | 'folder'; id: string; name: string } | null>(null)
  const [busy, setBusy] = useState('')
  const [uploading, setUploading] = useState<{ done: number; total: number; name: string } | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const showToast = useCallback((text: string, error = false) => {
    setToast({ text, error })
  }, [])

  useEffect(() => {
    setQuery(initialQuery)
  }, [initialQuery])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), 3600)
    return () => window.clearTimeout(id)
  }, [toast])

  const reload = useCallback(async () => {
    if (!isSignedIn()) {
      setFolders([])
      setFiles([])
      setShares([])
      return
    }
    try {
      const data = await listDrive()
      const shareList = await listDriveShares().catch(() => [] as DriveShare[])
      setFolders(data.folders)
      setFiles(data.files)
      setShares(shareList)
      setStatus('ready')
    } catch {
      setStatus('error')
    }
  }, [])

  const reloadOther = useCallback(async () => {
    if (!isSignedIn()) {
      setOther(null)
      setOtherLoading(false)
      return
    }
    setOtherLoading(true)
    try {
      setOther(await loadOtherStorage())
    } catch {
      setOther(null)
    } finally {
      setOtherLoading(false)
    }
  }, [])

  const reloadAll = useCallback(async () => {
    if (!isSignedIn()) {
      setAllData(null)
      setAllLoading(false)
      return
    }
    setAllLoading(true)
    try {
      const data = await loadAllUserData()
      setAllData(data)
      setAllGroup((current) => {
        if (current && data.groups.some((group) => group.id === current)) return current
        return data.groups.find((group) => group.items.length > 0)?.id ?? data.groups[0]?.id ?? ''
      })
    } catch {
      setAllData(null)
    } finally {
      setAllLoading(false)
    }
  }, [])

  useEffect(() => {
    const offAuth = onAuthChange((user) => {
      setSignedIn(!!user)
      setCurrentFolderId('')
      setPreviewId(null)
      setOtherPreviewId(null)
      setShareId(null)
      setSection('files')
      setAllView(null)
      setAllDelete(null)
      setAllData(null)
      if (user) {
        setStatus('loading')
        void reload()
        void reloadOther()
      } else {
        setOther(null)
        setOtherLoading(false)
        setAllLoading(false)
      }
    })
    const offDrive = subscribeDrive(() => {
      if (isSignedIn()) void reload()
    })
    const onFocus = () => {
      if (document.visibilityState === 'visible' && isSignedIn()) {
        void reload()
        void reloadOther()
      }
    }
    window.addEventListener('focus', onFocus)
    return () => {
      offAuth()
      offDrive()
      window.removeEventListener('focus', onFocus)
    }
  }, [reload, reloadOther])

  useEffect(() => {
    if (currentFolderId && !folders.some((folder) => folder.id === currentFolderId)) {
      setCurrentFolderId('')
    }
  }, [folders, currentFolderId])

  useEffect(() => {
    if (!newFolderOpen && !renameTarget && !deleteTarget && !shareId && !previewId && !otherPreviewId && !allView && !allDelete) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (newFolderOpen) setNewFolderOpen(false)
      else if (renameTarget) setRenameTarget(null)
      else if (deleteTarget) setDeleteTarget(null)
      else if (shareId) setShareId(null)
      else if (previewId) setPreviewId(null)
      else if (otherPreviewId) setOtherPreviewId(null)
      else if (allDelete) setAllDelete(null)
      else if (allView) setAllView(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [newFolderOpen, renameTarget, deleteTarget, shareId, previewId, otherPreviewId, allView, allDelete])

  const refreshShares = useCallback(async () => {
    try {
      setShares(await listDriveShares())
    } catch {
      /* Keep the current list if the refresh fails. */
    }
  }, [])

  const breadcrumbs = useMemo(() => {
    const chain: DriveFolder[] = []
    const seen = new Set<string>()
    let id = currentFolderId
    while (id && !seen.has(id)) {
      seen.add(id)
      const folder = folders.find((item) => item.id === id)
      if (!folder) break
      chain.unshift(folder)
      id = folder.parentId
    }
    return chain
  }, [folders, currentFolderId])

  const currentFolder = folders.find((folder) => folder.id === currentFolderId) ?? null

  const compare = useCallback(
    (a: { name: string; createdAt: number; size: number }, b: { name: string; createdAt: number; size: number }) => {
      if (sort === 'newest') return b.createdAt - a.createdAt
      if (sort === 'oldest') return a.createdAt - b.createdAt
      if (sort === 'size') return b.size - a.size || a.name.localeCompare(b.name)
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    },
    [sort],
  )

  const visibleFolders = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return folders
      .filter((folder) => folder.parentId === currentFolderId)
      .filter((folder) => !needle || folder.name.toLowerCase().includes(needle))
      .sort((a, b) => compare({ ...a, size: 0 }, { ...b, size: 0 }))
  }, [folders, currentFolderId, query, compare])

  const visibleFiles = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return files
      .filter((file) => file.folderId === currentFolderId)
      .filter((file) => !needle || file.name.toLowerCase().includes(needle))
      .sort(compare)
  }, [files, currentFolderId, query, compare])

  const sectionData = section === 'clips' ? other?.clips : section === 'ai' ? other?.ai : section === 'chat' ? other?.chat : null
  const sectionCopy = section === 'files' || section === 'all' ? null : SECTION_COPY[section]

  const visibleOther = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const items: StorageItem[] = sectionData?.items ?? []
    const filtered = needle
      ? items.filter((item) => `${item.name} ${item.detail ?? ''}`.toLowerCase().includes(needle))
      : items
    return [...filtered].sort(compare)
  }, [sectionData, query, compare])

  const allRows = useMemo(() => {
    if (!allData) return []
    const needle = query.trim().toLowerCase()
    if (needle) {
      const rows = allData.groups.flatMap((group) =>
        group.items
          .filter((item) => `${group.label} ${item.name} ${item.detail ?? ''} ${item.id}`.toLowerCase().includes(needle))
          .map((item) => ({ ...item, groupId: group.id, groupLabel: group.label, warning: group.warning })),
      )
      return [...rows].sort(compare)
    }
    const group = allData.groups.find((entry) => entry.id === allGroup)
    if (!group) return []
    return group.items
      .map((item) => ({ ...item, groupId: group.id, groupLabel: group.label, warning: group.warning }))
      .sort(compare)
  }, [allData, allGroup, query, compare])

  const allGroupOptions = useMemo(
    () =>
      (allData?.groups ?? []).map((group) => ({
        value: group.id,
        label: group.label,
        note: String(group.items.length),
      })),
    [allData],
  )
  const selectedAllGroup = allData?.groups.find((group) => group.id === allGroup) ?? null
  const viewAllGroup = allView ? allData?.groups.find((group) => group.id === allView.groupId) ?? null : null
  const viewAllDoc = allView && viewAllGroup ? viewAllGroup.items.find((item) => item.id === allView.docId) ?? null : null

  const driveBytes = useMemo(() => driveUsage(files), [files])
  const otherBytes = (other?.clips.bytes ?? 0) + (other?.ai.bytes ?? 0) + (other?.chat.bytes ?? 0)
  const totalUsed = driveBytes + otherBytes
  const usedPercent = Math.min(100, DRIVE_QUOTA_BYTES > 0 ? (totalUsed / DRIVE_QUOTA_BYTES) * 100 : 0)
  const previewFile = previewId ? files.find((file) => file.id === previewId) ?? null : null
  const previewOther = otherPreviewId ? sectionData?.items.find((item) => item.id === otherPreviewId) ?? null : null
  const shareFile = shareId ? files.find((file) => file.id === shareId) ?? null : null
  const ownerName = currentSession()?.displayName || 'Plutonium member'
  const visibleCount = visibleFolders.length + visibleFiles.length
  const totalCount = folders.length + files.length

  function openFolder(folder: DriveFolder) {
    setCurrentFolderId(folder.id)
    setQuery('')
  }

  function selectSection(next: DriveSection) {
    if (next === section) return
    setSection(next)
    setOtherPreviewId(null)
    setQuery('')
    if (next === 'all') {
      if (signedIn) void reloadAll()
    } else if (next !== 'files' && signedIn) {
      void reloadOther()
    }
  }

  function goTo(href: string) {
    window.dispatchEvent(new CustomEvent('plu:navigate', { detail: href }))
  }

  function sectionBytes(id: DriveSection) {
    if (id === 'files') return driveBytes
    if (id === 'clips') return other?.clips.bytes ?? 0
    if (id === 'ai') return other?.ai.bytes ?? 0
    if (id === 'chat') return other?.chat.bytes ?? 0
    return allData?.bytes ?? 0
  }

  function sectionCount(id: DriveSection) {
    if (id === 'files') return files.length
    if (id === 'clips') return other?.clips.items.length ?? 0
    if (id === 'ai') return other?.ai.items.length ?? 0
    if (id === 'chat') return other?.chat.items.length ?? 0
    return allData?.items ?? 0
  }

  function openRename(kind: 'file' | 'folder', item: { id: string; name: string }) {
    setRenameTarget({ kind, id: item.id, name: item.name })
    setRenameValue(item.name)
  }

  function applyFiles(list: FileList | File[]) {
    const selected = Array.from(list)
    if (!selected.length || uploading || !signedIn || section !== 'files') return
    void uploadFiles(selected)
  }

  async function uploadFiles(selected: File[]) {
    const folderId = currentFolderId
    setUploading({ done: 0, total: selected.length, name: selected[0].name })
    const errors: string[] = []
    let uploaded = 0
    for (let index = 0; index < selected.length; index += 1) {
      const file = selected[index]
      setUploading({ done: index, total: selected.length, name: file.name })
      try {
        await uploadDriveFile(file, folderId)
        uploaded += 1
      } catch (err) {
        errors.push(`${file.name}: ${errorText(err, 'Upload failed.')}`)
      }
    }
    setUploading(null)
    await reload()
    if (errors.length) {
      showToast(errors[0] + (errors.length > 1 ? ` (+${errors.length - 1} more)` : ''), true)
    } else if (uploaded) {
      showToast(`Uploaded ${uploaded} file${uploaded === 1 ? '' : 's'}.`)
    }
  }

  async function submitNewFolder(event: FormEvent) {
    event.preventDefault()
    const name = newFolderName.trim()
    if (!name) {
      showToast('Enter a folder name.', true)
      return
    }
    if (busy) return
    setBusy('folder')
    try {
      await createDriveFolder(name, currentFolderId)
      setNewFolderOpen(false)
      setNewFolderName('')
      showToast(`Created folder “${name}”.`)
      await reload()
    } catch (err) {
      showToast(errorText(err, 'Could not create the folder.'), true)
    } finally {
      setBusy('')
    }
  }

  async function submitRename(event: FormEvent) {
    event.preventDefault()
    if (!renameTarget) return
    const name = renameValue.trim()
    if (!name) {
      showToast('Enter a name.', true)
      return
    }
    if (busy) return
    setBusy('rename')
    try {
      if (renameTarget.kind === 'folder') await renameDriveFolder(renameTarget.id, name)
      else await renameDriveFile(renameTarget.id, name)
      setRenameTarget(null)
      showToast('Renamed.')
      await reload()
    } catch (err) {
      showToast(errorText(err, 'Could not rename that item.'), true)
    } finally {
      setBusy('')
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || busy) return
    setBusy('delete')
    try {
      if (deleteTarget.kind === 'folder') await deleteDriveFolder(deleteTarget.id)
      else await deleteDriveFile(deleteTarget.id)
      if (deleteTarget.kind === 'file' && previewId === deleteTarget.id) setPreviewId(null)
      if (deleteTarget.kind === 'file' && shareId === deleteTarget.id) setShareId(null)
      setDeleteTarget(null)
      showToast('Deleted.')
      await reload()
    } catch (err) {
      showToast(errorText(err, 'Could not delete that item.'), true)
    } finally {
      setBusy('')
    }
  }

  async function confirmAllDelete() {
    if (!allDelete || allBusy) return
    const target = allDelete
    setAllBusy('delete')
    try {
      if (target.docId) await deleteAllUserDataDoc(target.groupId, target.docId)
      else await deleteAllUserDataGroup(target.groupId)
      if (allView && target.docId && allView.groupId === target.groupId && allView.docId === target.docId) {
        setAllView(null)
      }
      setAllDelete(null)
      showToast(target.docId ? 'Deleted.' : 'Collection cleared.')
      await reloadAll()
      void reload()
      void reloadOther()
    } catch (err) {
      showToast(errorText(err, 'Could not delete that data.'), true)
    } finally {
      setAllBusy('')
    }
  }

  if (!signedIn) {
    return (
      <div className="drive-page">
        <div className="drive-page__share">
          <div className="drive-empty">
            <span className="drive-empty__icon" aria-hidden="true">
              <CloudIcon />
            </span>
            <h3>Sign in to use Drive</h3>
            <p>Save files in folders, preview them on any device, and share read-only links. Files are encrypted and stored through Stelena.</p>
            <button
              type="button"
              className="drive-btn drive-btn--primary"
              onClick={() => window.dispatchEvent(new CustomEvent('plu:open-account'))}
            >
              sign in
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="drive-page">
      <div className="drive-page__top">
        <label className="drive-page__search">
          <span className="drive-page__search-icon" aria-hidden="true">
            <SearchIcon />
          </span>
          <input
            type="search"
            value={query}
            placeholder={section === 'files' ? 'search drive…' : section === 'all' ? 'search all account data…' : `search ${section}…`}
            aria-label={section === 'files' ? 'Search Drive' : section === 'all' ? 'Search all account data' : `Search ${section}`}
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

      <div className="drive-page__body">
        <aside className="drive-page__rail">
          <p className="drive-page__label">storage</p>
          <div className="drive-usage">
            <div className="drive-usage__text">
              <span>{formatBytes(totalUsed)}</span>
              <span>of {formatBytes(DRIVE_QUOTA_BYTES)}</span>
            </div>
            <div className="drive-usage__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(usedPercent)}>
              <span style={{ width: `${usedPercent}%` }} />
            </div>
          </div>

          <div className="drive-field drive-sort">
            <span className="drive-page__label">sections</span>
            <DriveSelect
              value={section}
              options={SECTION_OPTIONS.map((option) => ({
                value: option.id,
                label: option.label,
                note:
                  option.id === 'all'
                    ? allLoading && !allData
                      ? '…'
                      : allData
                        ? `${allData.items} items`
                        : '—'
                    : option.id !== 'files' && otherLoading && !other
                      ? '…'
                      : formatBytes(sectionBytes(option.id)),
              }))}
              onChange={(next) => selectSection(next as DriveSection)}
              label="Storage sections"
            />
          </div>

          <div className="drive-field drive-sort">
            <span className="drive-page__label">sort</span>
            <DriveSelect
              value={sort}
              options={SORTS.map((option) => ({ value: option.value, label: option.label }))}
              onChange={(next) => setSort(next as Sort)}
              label="Sort drive items"
            />
          </div>

          <div className="drive-field drive-sort">
            <span className="drive-page__label">view</span>
            <DriveSelect
              value={view}
              options={VIEW_OPTIONS}
              onChange={(next) => setView(next as ViewMode)}
              label="Drive layout"
            />
          </div>

          <p className="drive-page__label">library</p>
          <div className="drive-page__stats">
            {section === 'files' ? (
              <>
                <span>{files.length} file{files.length === 1 ? '' : 's'}</span>
                <span>{folders.length} folder{folders.length === 1 ? '' : 's'}</span>
              </>
            ) : section === 'all' ? (
              <>
                <span>{allData?.items ?? 0} item{(allData?.items ?? 0) === 1 ? '' : 's'}</span>
                <span>
                  {allData?.groups.filter((group) => group.items.length > 0).length ?? 0} collection{(allData?.groups.filter((group) => group.items.length > 0).length ?? 0) === 1 ? '' : 's'}
                </span>
              </>
            ) : (
              <>
                <span>
                  {section === 'chat' && sectionData?.locked
                    ? 'locked'
                    : `${sectionCount(section)} item${sectionCount(section) === 1 ? '' : 's'}`}
                </span>
                <span>{formatBytes(sectionBytes(section))} counted</span>
              </>
            )}
          </div>
        </aside>

        <main
          className={`drive-page__main${dragOver ? ' is-dragging' : ''}`}
          onDragOver={(event) => {
            event.preventDefault()
            if (signedIn && !uploading && section === 'files') setDragOver(true)
          }}
          onDragLeave={(event) => {
            const next = event.relatedTarget as Node | null
            if (!next || !event.currentTarget.contains(next)) setDragOver(false)
          }}
          onDrop={(event) => {
            event.preventDefault()
            setDragOver(false)
            if (section === 'files' && event.dataTransfer?.files?.length) applyFiles(event.dataTransfer.files)
          }}
        >
          {dragOver && (
            <div className="drive-page__drop" aria-hidden="true">
              Drop files to upload to {currentFolder ? currentFolder.name : 'drive'}
            </div>
          )}

          <div className="drive-page__head">
            <div className="drive-page__heading">
              <h2>{section === 'files' ? 'drive' : section === 'all' ? 'all data' : section}</h2>
              <span className="drive-page__count">
                {section === 'files' && status === 'loading'
                  ? 'loading…'
                  : section === 'files'
                    ? query.trim()
                      ? `${visibleCount} of ${totalCount} in this folder`
                      : `${visibleCount} item${visibleCount === 1 ? '' : 's'}`
                    : section === 'all'
                      ? allLoading && !allData
                        ? 'loading…'
                        : query.trim()
                          ? `${allRows.length} match${allRows.length === 1 ? '' : 'es'} in every collection`
                          : `${allData?.items ?? 0} item${(allData?.items ?? 0) === 1 ? '' : 's'} in ${allData?.groups.filter((group) => group.items.length > 0).length ?? 0} collection${(allData?.groups.filter((group) => group.items.length > 0).length ?? 0) === 1 ? '' : 's'}`
                      : otherLoading && !sectionData
                        ? 'loading…'
                        : query.trim()
                          ? `${visibleOther.length} of ${sectionData?.items.length ?? 0}`
                          : `${visibleOther.length} item${visibleOther.length === 1 ? '' : 's'}`}
              </span>
            </div>
            <div className="drive-page__actions">
              {section === 'files' ? (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    hidden
                    onChange={(event) => {
                      if (event.target.files?.length) applyFiles(event.target.files)
                      event.target.value = ''
                    }}
                  />
                  <button
                    type="button"
                    className="drive-btn drive-btn--primary"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={Boolean(uploading) || totalUsed >= DRIVE_QUOTA_BYTES}
                  >
                    <UploadIcon />
                    upload
                  </button>
                  <button type="button" className="drive-btn" onClick={() => setNewFolderOpen(true)} disabled={Boolean(uploading)}>
                    <PlusIcon />
                    new folder
                  </button>
                </>
              ) : section === 'all' ? (
                <>
                  <button type="button" className="drive-btn" onClick={() => void reloadAll()} disabled={allLoading}>
                    {allLoading ? 'loading…' : 'refresh'}
                  </button>
                  {selectedAllGroup && selectedAllGroup.items.length > 0 && !query.trim() && (
                    <button
                      type="button"
                      className="drive-btn drive-btn--danger"
                      onClick={() =>
                        setAllDelete({
                          groupId: selectedAllGroup.id,
                          name: selectedAllGroup.label,
                          warning: selectedAllGroup.warning,
                        })
                      }
                      disabled={Boolean(allBusy)}
                    >
                      clear collection
                    </button>
                  )}
                </>
              ) : sectionCopy ? (
                <button type="button" className="drive-btn" onClick={() => goTo(sectionCopy.href)}>
                  {sectionCopy.action}
                </button>
              ) : null}
            </div>
          </div>

          {section === 'files' && (
            <nav className="drive-crumbs" aria-label="Folder path">
              <button
                type="button"
                className={!currentFolderId ? 'is-current' : ''}
                onClick={() => {
                  setCurrentFolderId('')
                  setQuery('')
                }}
              >
                drive
              </button>
              {breadcrumbs.map((folder) => (
                <Fragment key={folder.id}>
                  <span className="drive-crumbs__sep" aria-hidden="true">
                    /
                  </span>
                  <button
                    type="button"
                    className={folder.id === currentFolderId ? 'is-current' : ''}
                    onClick={() => {
                      setCurrentFolderId(folder.id)
                      setQuery('')
                    }}
                  >
                    {folder.name}
                  </button>
                </Fragment>
              ))}
            </nav>
          )}

          {uploading && section === 'files' && (
            <p className="drive-page__note drive-page__note--loading">
              <img className="drive-page__spinner drive-page__spinner--sm" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
              Uploading {uploading.name} ({Math.min(uploading.done + 1, uploading.total)} of {uploading.total})…
            </p>
          )}

          {section === 'files' ? (
            <p className="drive-page__hint">
              Files can be up to {formatBytes(DRIVE_MAX_FILE_BYTES)} each. Drop files here to upload them into this folder.
            </p>
          ) : section === 'all' ? (
            <p className="drive-page__hint">
              Every saved collection for this account across the app. View any item, or delete it. Deleting keys or chats can break that feature.
            </p>
          ) : section === 'chat' && sectionData?.locked ? (
            <p className="drive-page__hint">Chat files are locked. Open chat in Social to unlock and count them.</p>
          ) : (
            <p className="drive-page__hint">{sectionCopy?.hint}</p>
          )}

          {section === 'files' && status === 'loading' && (
            <p className="drive-page__note drive-page__note--loading">
              <img className="drive-page__spinner drive-page__spinner--lg" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
              Loading drive…
            </p>
          )}

          {section === 'files' && status === 'error' && (
            <div className="drive-empty">
              <span className="drive-empty__icon" aria-hidden="true">
                <CloudIcon />
              </span>
              <h3>Drive could not load</h3>
              <p>Stelena or Firestore did not answer. Reload to try again.</p>
            </div>
          )}

          {section === 'files' && status === 'ready' && totalCount === 0 && !query.trim() && (
            <div className="drive-empty">
              <span className="drive-empty__icon" aria-hidden="true">
                <CloudIcon />
              </span>
              <h3>No files yet</h3>
              <p>Upload a file or make a folder. Files are encrypted in your browser and saved to your account.</p>
              <button
                type="button"
                className="drive-btn drive-btn--primary"
                onClick={() => fileInputRef.current?.click()}
                disabled={Boolean(uploading)}
              >
                upload files
              </button>
            </div>
          )}

          {section === 'files' && status === 'ready' && visibleCount === 0 && (totalCount > 0 || query.trim().length > 0) && (
            <p className="drive-page__note">
              {query.trim() ? `Nothing matches “${query.trim()}”.` : 'This folder is empty.'}
            </p>
          )}

          {section === 'files' && status === 'ready' && visibleCount > 0 && (
            <div className={`drive-grid${view === 'list' ? ' drive-grid--list' : ''}`}>
              {visibleFolders.map((folder) => {
                const childCount =
                  folders.filter((item) => item.parentId === folder.id).length +
                  files.filter((file) => file.folderId === folder.id).length
                return (
                  <article className="drive-card" key={`folder-${folder.id}`}>
                    <button type="button" className="drive-card__open" onClick={() => openFolder(folder)}>
                      <span className="drive-card__icon drive-card__icon--folder" aria-hidden="true">
                        <FolderIcon />
                      </span>
                      <span className="drive-card__copy">
                        <span className="drive-card__name">{folder.name}</span>
                        <span className="drive-card__meta">
                          {childCount} item{childCount === 1 ? '' : 's'}
                        </span>
                      </span>
                    </button>
                    <div className="drive-card__actions">
                      <button type="button" onClick={() => openRename('folder', folder)}>
                        rename
                      </button>
                      <button type="button" onClick={() => setDeleteTarget({ kind: 'folder', id: folder.id, name: folder.name })}>
                        delete
                      </button>
                    </div>
                  </article>
                )
              })}

              {visibleFiles.map((file) => (
                <article className="drive-card drive-card--file" key={`file-${file.id}`}>
                  <button type="button" className="drive-card__open" onClick={() => setPreviewId(file.id)}>
                    <DriveCardThumb
                      itemKey={`file-${file.id}`}
                      name={file.name}
                      mime={file.mime}
                      badge={extOf(file.name)}
                      load={() => getDriveFileBlob(file)}
                    />
                    <span className="drive-card__copy">
                      <span className="drive-card__name">{file.name}</span>
                      <span className="drive-card__meta">
                        {formatBytes(file.size)} · {formatDate(file.updatedAt || file.createdAt)}
                      </span>
                    </span>
                  </button>
                  <div className="drive-card__actions">
                    <button type="button" onClick={() => setShareId(file.id)}>
                      share
                    </button>
                    <button type="button" onClick={() => openRename('file', file)}>
                      rename
                    </button>
                    <button type="button" onClick={() => setDeleteTarget({ kind: 'file', id: file.id, name: file.name })}>
                      delete
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {section !== 'files' && section !== 'all' && (
            otherLoading && !sectionData ? (
              <p className="drive-page__note drive-page__note--loading">
                <img className="drive-page__spinner drive-page__spinner--lg" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                Counting {section} storage…
              </p>
            ) : section === 'chat' && sectionData?.locked ? (
              <div className="drive-empty">
                <span className="drive-empty__icon" aria-hidden="true">
                  <CloudIcon />
                </span>
                <h3>Chat files are locked</h3>
                <p>Open chat in Social to unlock your chat keys. Your chat files count toward the {formatBytes(DRIVE_QUOTA_BYTES)} limit once unlocked.</p>
                <button type="button" className="drive-btn drive-btn--primary" onClick={() => goTo(SECTION_COPY.chat.href)}>
                  open chat
                </button>
              </div>
            ) : visibleOther.length === 0 ? (
              query.trim() ? (
                <p className="drive-page__note">Nothing matches “{query.trim()}”.</p>
              ) : sectionCopy ? (
                <div className="drive-empty">
                  <span className="drive-empty__icon" aria-hidden="true">
                    <CloudIcon />
                  </span>
                  <h3>{sectionCopy.emptyTitle}</h3>
                  <p>{sectionCopy.emptyText}</p>
                  <button type="button" className="drive-btn drive-btn--primary" onClick={() => goTo(sectionCopy.href)}>
                    {sectionCopy.action}
                  </button>
                </div>
              ) : null
            ) : (
              <div className={`drive-grid${view === 'list' ? ' drive-grid--list' : ''}`}>
                {visibleOther.map((item) => (
                  <article className="drive-card drive-card--file" key={item.id}>
                    <button
                      type="button"
                      className="drive-card__open"
                      onClick={() => {
                        if (item.load) setOtherPreviewId(item.id)
                        else if (item.href) goTo(item.href)
                      }}
                    >
                      <DriveCardThumb
                        itemKey={item.id}
                        name={item.name}
                        mime={item.mime}
                        badge={item.badge}
                        thumb={item.thumb}
                        load={item.load}
                      />
                      <span className="drive-card__copy">
                        <span className="drive-card__name">{item.name}</span>
                        <span className="drive-card__meta">
                          {item.detail ? `${item.detail} · ` : ''}
                          {formatBytes(item.size)}
                          {item.createdAt > 0 ? ` · ${formatDate(item.createdAt)}` : ''}
                        </span>
                      </span>
                    </button>
                    <div className="drive-card__actions">
                      {item.href && (
                        <button type="button" onClick={() => goTo(item.href!)}>
                          {section === 'chat' ? 'open chat' : section === 'clips' ? 'open clips' : 'open ai'}
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )
          )}

          {section === 'all' && (
            allLoading && !allData ? (
              <p className="drive-page__note drive-page__note--loading">
                <img className="drive-page__spinner drive-page__spinner--lg" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                Reading account data…
              </p>
            ) : !allData ? (
              <div className="drive-empty">
                <span className="drive-empty__icon" aria-hidden="true">
                  <CloudIcon />
                </span>
                <h3>Account data could not load</h3>
                <p>Firestore did not answer. Try refresh to load your data again.</p>
                <button type="button" className="drive-btn drive-btn--primary" onClick={() => void reloadAll()}>
                  retry
                </button>
              </div>
            ) : (
              <>
                <div className="drive-all__controls">
                  <div className="drive-field drive-sort drive-all__group">
                    <span className="drive-page__label">collection</span>
                    <DriveSelect
                      value={allGroup}
                      options={allGroupOptions}
                      onChange={(next) => {
                        setAllGroup(next)
                        setQuery('')
                      }}
                      label="Data collection"
                    />
                  </div>
                  {selectedAllGroup && (
                    <p className="drive-page__note drive-all__desc">
                      {selectedAllGroup.description}
                      {selectedAllGroup.href && (
                        <button type="button" className="drive-all__link" onClick={() => goTo(selectedAllGroup.href!)}>
                          {selectedAllGroup.action || 'open'}
                        </button>
                      )}
                    </p>
                  )}
                  {selectedAllGroup?.warning && !query.trim() && (
                    <p className="drive-page__note drive-all__warning">{selectedAllGroup.warning}</p>
                  )}
                </div>

                {query.trim().length > 0 && (
                  <p className="drive-page__note">Showing matches from every collection.</p>
                )}

                {allRows.length === 0 ? (
                  <p className="drive-page__note">
                    {query.trim() ? `Nothing matches “${query.trim()}”.` : 'This collection is empty.'}
                  </p>
                ) : (
                  <div className={`drive-grid${view === 'list' ? ' drive-grid--list' : ''}`}>
                    {allRows.map((item) => (
                      <article className="drive-card drive-card--file" key={`${item.groupId}-${item.id}`}>
                        <button
                          type="button"
                          className="drive-card__open"
                          onClick={() => setAllView({ groupId: item.groupId, docId: item.id })}
                        >
                          <span className="drive-card__icon" aria-hidden="true">
                            <span className="drive-card__ext">{item.badge}</span>
                          </span>
                          <span className="drive-card__copy">
                            <span className="drive-card__name">{item.name}</span>
                            <span className="drive-card__meta">
                              {query.trim() ? `${item.groupLabel} · ` : ''}
                              {item.detail ? `${item.detail} · ` : ''}
                              {formatBytes(item.size)}
                              {item.createdAt > 0 ? ` · ${formatDate(item.createdAt)}` : ''}
                            </span>
                          </span>
                        </button>
                        <div className="drive-card__actions">
                          <button type="button" onClick={() => setAllView({ groupId: item.groupId, docId: item.id })}>
                            view
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setAllDelete({
                                groupId: item.groupId,
                                docId: item.id,
                                name: item.name,
                                warning: item.warning,
                              })
                            }
                          >
                            delete
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </>
            )
          )}
        </main>
      </div>

      {newFolderOpen && (
        <Modal className="drive-modal drive-modal--small" label="New folder" onClose={() => setNewFolderOpen(false)}>
          <form className="drive-dialog" onSubmit={(event) => void submitNewFolder(event)}>
            <div className="drive-dialog__head">
              <div className="drive-dialog__heading">
                <h3 className="drive-dialog__title">New folder</h3>
                <p className="drive-dialog__meta">in {currentFolder ? currentFolder.name : 'drive'}</p>
              </div>
              <button type="button" className="drive-dialog__close" onClick={() => setNewFolderOpen(false)} aria-label="Close">
                ×
              </button>
            </div>
            <label className="drive-field">
              <span className="drive-field__label">folder name</span>
              <input
                className="drive-input"
                type="text"
                autoFocus
                maxLength={80}
                value={newFolderName}
                placeholder="e.g. school"
                onChange={(event) => setNewFolderName(event.target.value)}
              />
            </label>
            <div className="drive-dialog__actions">
              <button type="submit" className="drive-btn drive-btn--primary" disabled={busy === 'folder'}>
                {busy === 'folder' ? 'creating…' : 'create'}
              </button>
              <button type="button" className="drive-btn" onClick={() => setNewFolderOpen(false)}>
                cancel
              </button>
            </div>
          </form>
        </Modal>
      )}

      {renameTarget && (
        <Modal className="drive-modal drive-modal--small" label="Rename" onClose={() => setRenameTarget(null)}>
          <form className="drive-dialog" onSubmit={(event) => void submitRename(event)}>
            <div className="drive-dialog__head">
              <div className="drive-dialog__heading">
                <h3 className="drive-dialog__title">Rename {renameTarget.kind}</h3>
              </div>
              <button type="button" className="drive-dialog__close" onClick={() => setRenameTarget(null)} aria-label="Close">
                ×
              </button>
            </div>
            <label className="drive-field">
              <span className="drive-field__label">name</span>
              <input
                className="drive-input"
                type="text"
                autoFocus
                value={renameValue}
                onChange={(event) => setRenameValue(event.target.value)}
              />
            </label>
            <div className="drive-dialog__actions">
              <button type="submit" className="drive-btn drive-btn--primary" disabled={busy === 'rename'}>
                {busy === 'rename' ? 'saving…' : 'save'}
              </button>
              <button type="button" className="drive-btn" onClick={() => setRenameTarget(null)}>
                cancel
              </button>
            </div>
          </form>
        </Modal>
      )}

      {deleteTarget && (
        <Modal className="drive-modal drive-modal--small" label="Delete item" onClose={() => setDeleteTarget(null)}>
          <div className="drive-dialog">
            <div className="drive-dialog__head">
              <div className="drive-dialog__heading">
                <h3 className="drive-dialog__title">Delete {deleteTarget.kind}</h3>
              </div>
              <button type="button" className="drive-dialog__close" onClick={() => setDeleteTarget(null)} aria-label="Close">
                ×
              </button>
            </div>
            <p className="drive-dialog__note">
              Delete “{deleteTarget.name}”?
              {deleteTarget.kind === 'folder' ? ' All files and folders inside it are deleted too.' : ' Any share links for it stop working.'}
            </p>
            <div className="drive-dialog__actions">
              <button
                type="button"
                className="drive-btn drive-btn--primary"
                onClick={() => void confirmDelete()}
                disabled={busy === 'delete'}
              >
                {busy === 'delete' ? 'deleting…' : 'delete'}
              </button>
              <button type="button" className="drive-btn" onClick={() => setDeleteTarget(null)}>
                cancel
              </button>
            </div>
          </div>
        </Modal>
      )}

      {previewFile && (
        <DrivePreviewModal
          key={previewFile.id}
          file={previewFile}
          onClose={() => setPreviewId(null)}
          onShare={() => {
            setPreviewId(null)
            setShareId(previewFile.id)
          }}
          onRename={() => {
            setPreviewId(null)
            openRename('file', previewFile)
          }}
          onDelete={() => {
            setPreviewId(null)
            setDeleteTarget({ kind: 'file', id: previewFile.id, name: previewFile.name })
          }}
        />
      )}

      {previewOther && (section === 'clips' || section === 'ai' || section === 'chat') && (
        <OtherPreviewModal
          key={previewOther.id}
          item={previewOther}
          section={section}
          onClose={() => setOtherPreviewId(null)}
        />
      )}

      {allView && viewAllGroup && viewAllDoc && (
        <AllDocModal
          key={`${allView.groupId}-${allView.docId}`}
          group={viewAllGroup}
          doc={viewAllDoc}
          onClose={() => setAllView(null)}
          onNavigate={goTo}
          onDelete={() => {
            setAllView(null)
            setAllDelete({
              groupId: viewAllGroup.id,
              docId: viewAllDoc.id,
              name: viewAllDoc.name,
              warning: viewAllGroup.warning,
            })
          }}
        />
      )}

      {allDelete && (
        <Modal className="drive-modal drive-modal--small" label="Delete account data" onClose={() => setAllDelete(null)}>
          <div className="drive-dialog">
            <div className="drive-dialog__head">
              <div className="drive-dialog__heading">
                <h3 className="drive-dialog__title">Delete {allDelete.docId ? 'item' : 'collection'}</h3>
              </div>
              <button type="button" className="drive-dialog__close" onClick={() => setAllDelete(null)} aria-label="Close">
                ×
              </button>
            </div>
            <p className="drive-dialog__note">
              {allDelete.docId
                ? `Delete “${allDelete.name}”? This removes it from your account.`
                : `Delete every item in “${allDelete.name}”? This removes the whole collection from your account.`}
            </p>
            {allDelete.warning && <p className="drive-dialog__note drive-all__warning">{allDelete.warning}</p>}
            <div className="drive-dialog__actions">
              <button
                type="button"
                className="drive-btn drive-btn--primary"
                onClick={() => void confirmAllDelete()}
                disabled={allBusy === 'delete'}
              >
                {allBusy === 'delete' ? 'deleting…' : 'delete'}
              </button>
              <button type="button" className="drive-btn" onClick={() => setAllDelete(null)}>
                cancel
              </button>
            </div>
          </div>
        </Modal>
      )}

      {shareFile && (
        <DriveShareModal
          key={shareFile.id}
          file={shareFile}
          shares={shares}
          ownerName={ownerName}
          onClose={() => setShareId(null)}
          onRefresh={refreshShares}
          onToast={showToast}
        />
      )}

      {toast && (
        <div className={`drive-page__toast${toast.error ? ' is-error' : ''}`} role="status" aria-live="polite">
          {toast.text}
        </div>
      )}
    </div>
  )
}

export default function DrivePage({
  initialQuery = '',
  shareToken = '',
  shareHash = '',
}: {
  initialQuery?: string
  shareToken?: string
  shareHash?: string
}) {
  if (shareToken) return <DriveShareView token={shareToken} shareHash={shareHash} />
  return <DriveHome initialQuery={initialQuery} />
}
