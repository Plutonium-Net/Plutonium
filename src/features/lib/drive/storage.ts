import { currentSession, listPathDocs } from '@/lib/cloud-store'
import { downloadEncryptedFile, decryptFile } from '@/features/lib/pchat/files'
import * as pchat from '@/features/lib/pchat/api'
import { conversationKey, importIdentity, openBlob, unwrapVault, type VaultDoc } from '@/features/lib/pchat/crypto'
import { loadImageBlob, type ImageAttachment } from '@/features/lib/ai-images'
import { loadAiFile, type AiFileAttachment } from '@/features/lib/ai-files'
import { getClipBlob } from '@/features/lib/clips/db'

export type StorageItem = {
  id: string
  name: string
  size: number
  mime: string
  createdAt: number
  detail?: string
  badge: string
  thumb?: string
  href?: string
  /** Decrypts the file in the browser for preview and download. */
  load?: () => Promise<Blob>
}

export type StorageSectionData = {
  items: StorageItem[]
  bytes: number
  locked?: boolean
}

export type OtherStorage = {
  clips: StorageSectionData
  ai: StorageSectionData
  chat: StorageSectionData
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

function extBadge(name: string) {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return 'FILE'
  return name.slice(dot + 1).toUpperCase().slice(0, 4)
}

function section(items: StorageItem[]): StorageSectionData {
  const sorted = [...items].sort((a, b) => b.createdAt - a.createdAt)
  return { items: sorted, bytes: sorted.reduce((sum, item) => sum + item.size, 0) }
}

/* ---------------------------------------------------------------- clips */

async function loadClips(uid: string): Promise<StorageSectionData> {
  const docs = await listPathDocs(`users/${uid}/clips`).catch(() => [])
  const items: StorageItem[] = []
  for (const doc of docs) {
    const id = text(doc.id)
    if (!id) continue
    const title = text(doc.title) || 'Untitled clip'
    items.push({
      id: `clip-${id}`,
      name: title,
      size: num(doc.size),
      mime: text(doc.mime) || 'video/webm',
      createdAt: num(doc.createdAt) || num(doc.updatedAt),
      detail: 'Clip',
      badge: 'CLIP',
      thumb: text(doc.thumb) || undefined,
      href: 'pluto://clips',
      load: async () => {
        const blob = await getClipBlob(id)
        if (!blob) throw new Error('Could not load this clip.')
        return blob
      },
    })
  }
  return section(items)
}

/* ------------------------------------------------------------------- AI */

const imageSizeCache = new Map<string, Promise<number>>()

function imageSize(image: ImageAttachment): Promise<number> {
  if (typeof image.size === 'number' && Number.isFinite(image.size)) return Promise.resolve(image.size)
  if (!image.id) return Promise.resolve(0)
  let pending = imageSizeCache.get(image.id)
  if (!pending) {
    pending = downloadEncryptedFile(image.id)
      .then((bytes) => Math.max(0, bytes.byteLength - 16))
      .catch(() => 0)
    imageSizeCache.set(image.id, pending)
  }
  return pending
}

type ImageEntry = {
  id: string
  name: string
  mime: string
  createdAt: number
  detail: string
  image: ImageAttachment
}

function isImageAttachment(value: unknown): value is ImageAttachment {
  if (!value || typeof value !== 'object') return false
  const image = value as Record<string, unknown>
  return typeof image.id === 'string' && image.id.length > 0
}

function isFileAttachment(value: unknown): value is AiFileAttachment {
  if (!value || typeof value !== 'object') return false
  const file = value as Record<string, unknown>
  return typeof file.id === 'string' && file.id.length > 0 && typeof file.name === 'string'
}

async function loadAi(uid: string): Promise<StorageSectionData> {
  const [conversations, legacyChats] = await Promise.all([
    listPathDocs(`users/${uid}/ai_conversations`).catch(() => []),
    listPathDocs(`users/${uid}/ai_chats`).catch(() => []),
  ])

  type Source = { title: string; at: number; messages: unknown }
  const sources: Source[] = []
  for (const doc of conversations) {
    sources.push({
      title: text(doc.title) || 'AI chat',
      at: num(doc.updatedAt) || num(doc.createdAt),
      messages: doc.messages,
    })
  }
  for (const doc of legacyChats) {
    sources.push({
      title: 'AI chat',
      at: num(doc.updatedAt) || num(doc.createdAt),
      messages: doc.messages,
    })
  }

  const seenImages = new Set<string>()
  const seenFiles = new Set<string>()
  const images: ImageEntry[] = []
  const items: StorageItem[] = []

  for (const source of sources) {
    if (!Array.isArray(source.messages)) continue
    for (const entry of source.messages) {
      if (!entry || typeof entry !== 'object') continue
      const message = entry as { at?: unknown; image?: unknown; file?: unknown }
      const createdAt = num(message.at) || source.at

      if (isImageAttachment(message.image) && !seenImages.has(message.image.id)) {
        seenImages.add(message.image.id)
        const chatLabel = source.title === 'AI chat' ? '' : ` from “${source.title}”`
        images.push({
          id: `ai-image-${message.image.id}`,
          name: `Generated photo${chatLabel}`,
          mime: 'image/jpeg',
          createdAt,
          detail: 'AI photo',
          image: message.image,
        })
      }

      if (isFileAttachment(message.file) && !seenFiles.has(message.file.id)) {
        seenFiles.add(message.file.id)
        items.push({
          id: `ai-file-${message.file.id}`,
          name: message.file.name || 'AI file',
          size: typeof message.file.size === 'number' && Number.isFinite(message.file.size) ? message.file.size : 0,
          mime: message.file.type || 'application/octet-stream',
          createdAt,
          detail: source.title === 'AI chat' ? 'AI file' : `AI file · ${source.title}`,
          badge: extBadge(message.file.name || 'AI file'),
          href: 'pluto://ai',
          load:
            typeof message.file.key === 'string' && message.file.key && typeof message.file.iv === 'string' && message.file.iv
              ? () => loadAiFile(message.file as AiFileAttachment)
              : undefined,
        })
      }
    }
  }

  const sizedImages = await Promise.all(
    images.map(async (entry) => ({
      id: entry.id,
      name: entry.name,
      size: await imageSize(entry.image),
      mime: entry.mime,
      createdAt: entry.createdAt,
      detail: entry.detail,
      badge: 'IMG',
      href: 'pluto://ai',
      load:
        typeof entry.image.key === 'string' && entry.image.key && typeof entry.image.iv === 'string' && entry.image.iv
          ? () => loadImageBlob(entry.image)
          : undefined,
    })),
  )

  return section([...sizedImages, ...items])
}

/* ----------------------------------------------------------------- chat */

const EXT_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  pdf: 'application/pdf',
  txt: 'text/plain',
}

function mimeFor(name: string, type: string) {
  if (type && type !== 'application/octet-stream') return type
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  return EXT_MIME[ext] ?? (type || 'application/octet-stream')
}

type DecodedChatFile = {
  id: string
  name: string
  size: number
  type: string
  key: string
  iv: string
}

function decodeChatFile(raw: string): DecodedChatFile | null {
  if (!raw.startsWith('{')) return null
  try {
    const parsed = JSON.parse(raw) as { __pchat?: unknown; file?: unknown }
    if (parsed.__pchat !== 2 || !parsed.file || typeof parsed.file !== 'object') return null
    const file = parsed.file as Record<string, unknown>
    if (typeof file.id !== 'string' || !file.id || typeof file.name !== 'string') return null
    return {
      id: file.id,
      name: file.name,
      size: typeof file.size === 'number' && Number.isFinite(file.size) && file.size >= 0 ? file.size : 0,
      type: mimeFor(file.name, typeof file.type === 'string' ? file.type : ''),
      key: typeof file.key === 'string' ? file.key : '',
      iv: typeof file.iv === 'string' ? file.iv : '',
    }
  } catch {
    return null
  }
}

async function loadChat(uid: string): Promise<StorageSectionData> {
  const vault = ((await pchat.loadVault(uid).catch(() => null)) as VaultDoc | null) ?? null
  if (!vault || typeof vault.pass !== 'string' || !vault.pass) {
    return { items: [], bytes: 0, locked: true }
  }

  let identity
  try {
    const parsed = await unwrapVault(uid, vault.pass, vault)
    identity = await importIdentity(parsed)
  } catch {
    return { items: [], bytes: 0, locked: true }
  }

  const conversations = await pchat.listConversations(uid).catch(() => [] as pchat.Conversation[])
  const items: StorageItem[] = []
  const seen = new Set<string>()

  for (const conversation of conversations) {
    const peerUid = pchat.peerUidOf(uid, conversation.members)
    if (!peerUid) continue
    const peer = await pchat.loadAccount(peerUid).catch(() => null)
    if (!peer?.encPub) continue

    const [mineKey, peerKey] = await Promise.all([
      conversationKey(identity.encPrivate, peer.encPub, conversation.id, peerUid),
      conversationKey(identity.encPrivate, peer.encPub, conversation.id, uid),
    ])
    const rows = await pchat.loadMessages(uid, conversation.id, 0).catch(() => [])
    const peerName = peer.name || (peer.handle ? `@${peer.handle}` : 'member')

    for (const row of rows) {
      const writerIsMe = row.from === uid
      const key = writerIsMe ? mineKey : peerKey
      let raw = ''
      for (const blob of [writerIsMe ? row.self : row.peer, row.peer, row.self]) {
        if (!blob) continue
        try {
          raw = await openBlob(key, conversation.id, row.from, row.at, blob)
          break
        } catch {
          // Try the other copy.
        }
      }
      const file = decodeChatFile(raw)
      if (!file || seen.has(file.id)) continue
      seen.add(file.id)
      items.push({
        id: `chat-file-${file.id}`,
        name: file.name,
        size: file.size,
        mime: file.type,
        createdAt: row.at,
        detail: `Chat with ${peerName}`,
        badge: extBadge(file.name),
        href: `pluto://social?section=chats&conv=${encodeURIComponent(conversation.id)}`,
        load: file.key && file.iv
          ? async () => {
              const ciphertext = await downloadEncryptedFile(file.id)
              const plain = await decryptFile(
                { id: file.id, name: file.name, size: file.size, type: file.type, key: file.key, iv: file.iv },
                ciphertext,
                conversation.id,
              )
              return new Blob([plain as unknown as BlobPart], { type: file.type || 'application/octet-stream' })
            }
          : undefined,
      })
    }
  }

  return section(items)
}

/* -------------------------------------------------------------- exports */

export async function loadOtherStorage(): Promise<OtherStorage> {
  const user = currentSession()
  if (!user) throw new Error('Sign in to use Drive.')
  const [clips, ai, chat] = await Promise.all([loadClips(user.uid), loadAi(user.uid), loadChat(user.uid)])
  return { clips, ai, chat }
}

export async function loadOtherStorageUsage(): Promise<number> {
  if (!currentSession()) return 0
  try {
    const other = await loadOtherStorage()
    return other.clips.bytes + other.ai.bytes + other.chat.bytes
  } catch {
    return 0
  }
}
