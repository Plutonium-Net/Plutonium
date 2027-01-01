import {
  currentSession,
  deletePathDoc,
  getPathDoc,
  listPathDocs,
  setPathDoc,
} from '@/lib/cloud-store'
import { downloadEncryptedFile, uploadEncryptedFile } from '@/features/lib/pchat/files'
import { b64uToBytes, bytesToB64u } from '@/features/lib/pchat/crypto'

export type ClipSource = 'game' | 'tab'

export type ClipMeta = {
  id: string
  title: string
  createdAt: number
  duration: number
  width: number
  height: number
  size: number
  mime: string
  thumb: string
  favorite: boolean
  source: ClipSource
}

type StoredClip = ClipMeta & {
  /** Discord message id returned by Stelena for the encrypted video. */
  fileId: string
  /** Base64url AES-GCM key for the encrypted video. */
  key: string
  /** Base64url AES-GCM IV for the encrypted video. */
  iv: string
}

const listeners = new Set<() => void>()
const enc = new TextEncoder()
const subtle = crypto.subtle
const bytes = (value: Uint8Array): BufferSource => value as unknown as BufferSource

function clipAad(id: string) {
  return enc.encode(`clips/v1|video|${id}`)
}

function clipsPath(uid: string, id?: string) {
  return id ? `users/${uid}/clips/${encodeURIComponent(id)}` : `users/${uid}/clips`
}

function requireUid(): string {
  const user = currentSession()
  if (!user) throw new Error('Sign in to save clips online.')
  return user.uid
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

function toMeta(doc: Record<string, unknown>): ClipMeta {
  return {
    id: text(doc.id),
    title: text(doc.title) || 'Untitled clip',
    createdAt: num(doc.createdAt),
    duration: num(doc.duration),
    width: num(doc.width),
    height: num(doc.height),
    size: num(doc.size),
    mime: text(doc.mime) || 'video/webm',
    thumb: text(doc.thumb),
    favorite: doc.favorite === true,
    source: doc.source === 'game' ? 'game' : 'tab',
  }
}

function toStored(doc: Record<string, unknown>): StoredClip | null {
  const meta = toMeta(doc)
  const fileId = text(doc.fileId)
  const key = text(doc.key)
  const iv = text(doc.iv)
  if (!meta.id || !fileId || !key || !iv) return null
  return { ...meta, fileId, key, iv }
}

function emit() {
  for (const listener of listeners) listener()
}

export async function listClips(): Promise<ClipMeta[]> {
  const uid = requireUid()
  const docs = await listPathDocs(clipsPath(uid))
  return docs
    .map(toMeta)
    .filter((clip) => clip.id)
    .sort((a, b) => b.createdAt - a.createdAt)
}

export async function getClipBlob(id: string): Promise<Blob | null> {
  const uid = requireUid()
  const doc = await getPathDoc(clipsPath(uid, id))
  const stored = doc ? toStored(doc) : null
  if (!stored) return null

  const ciphertext = await downloadEncryptedFile(stored.fileId)
  const key = await subtle.importKey('raw', bytes(b64uToBytes(stored.key)), { name: 'AES-GCM' }, false, [
    'decrypt',
  ])
  const plain = await subtle.decrypt(
    { name: 'AES-GCM', iv: bytes(b64uToBytes(stored.iv)), additionalData: bytes(clipAad(stored.id)) },
    key,
    bytes(ciphertext),
  )
  return new Blob([plain], { type: stored.mime || 'video/webm' })
}

export async function addClip(meta: ClipMeta, blob: Blob): Promise<void> {
  const uid = requireUid()
  const raw = new Uint8Array(await blob.arrayBuffer())
  const keyBytes = crypto.getRandomValues(new Uint8Array(32))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await subtle.importKey('raw', bytes(keyBytes), { name: 'AES-GCM' }, false, ['encrypt'])
  const ciphertext = await subtle.encrypt(
    { name: 'AES-GCM', iv: bytes(iv), additionalData: bytes(clipAad(meta.id)) },
    key,
    bytes(raw),
  )
  const { id: fileId } = await uploadEncryptedFile(new Uint8Array(ciphertext))

  const stored: StoredClip = {
    ...meta,
    size: blob.size,
    mime: blob.type || meta.mime,
    fileId,
    key: bytesToB64u(keyBytes),
    iv: bytesToB64u(iv),
  }
  await setPathDoc(clipsPath(uid, meta.id), stored as unknown as Record<string, unknown>)
  emit()
}

export async function updateClip(id: string, patch: Partial<Omit<ClipMeta, 'id'>>): Promise<ClipMeta | null> {
  const uid = requireUid()
  const doc = await getPathDoc(clipsPath(uid, id))
  const stored = doc ? toStored(doc) : null
  if (!stored) return null
  const next: StoredClip = { ...stored, ...patch, id }
  await setPathDoc(clipsPath(uid, id), next as unknown as Record<string, unknown>)
  emit()
  return toMeta(next as unknown as Record<string, unknown>)
}

export async function deleteClip(id: string): Promise<void> {
  const uid = requireUid()
  await deletePathDoc(clipsPath(uid, id))
  emit()
}

export function subscribeClips(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
