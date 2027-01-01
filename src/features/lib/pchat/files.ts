/**
 * pChat file uploads.
 *
 * Files are encrypted in the browser with a random AES-GCM key. Stelena only
 * receives the ciphertext and stores it in a private Discord channel. The key,
 * IV and original file details travel inside the encrypted pChat message.
 */

import { getAuthHeader, getPathDoc, setPathDoc } from '@/lib/cloud-store'
import { b64uToBytes, bytesToB64u } from '@/features/lib/pchat/crypto'

export const PCHAT_FILES_ENDPOINT = 'https://stelena.plutoniumnet.work/pchat/files'
export const MAX_FILE_BYTES = 10 * 1024 * 1024

export type FileAttachment = {
  /** Discord message id returned by Stelena. */
  id: string
  name: string
  size: number
  type: string
  /** Base64url AES-GCM key. */
  key: string
  /** Base64url AES-GCM IV. */
  iv: string
}

const enc = new TextEncoder()
const subtle = crypto.subtle
const bytes = (value: Uint8Array): BufferSource => value as unknown as BufferSource

function fileAad(convId: string) {
  return enc.encode(`pchat/v1|file|${convId}`)
}

export async function encryptFile(
  file: File,
  convId: string,
): Promise<{ bytes: Uint8Array; key: string; iv: string }> {
  const raw = new Uint8Array(await file.arrayBuffer())
  const keyBytes = crypto.getRandomValues(new Uint8Array(32))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await subtle.importKey('raw', bytes(keyBytes), { name: 'AES-GCM' }, false, ['encrypt'])
  const ciphertext = await subtle.encrypt(
    { name: 'AES-GCM', iv: bytes(iv), additionalData: bytes(fileAad(convId)) },
    key,
    bytes(raw),
  )
  return { bytes: new Uint8Array(ciphertext), key: bytesToB64u(keyBytes), iv: bytesToB64u(iv) }
}

export async function decryptFile(
  file: FileAttachment,
  ciphertext: Uint8Array,
  convId: string,
): Promise<Uint8Array> {
  const key = await subtle.importKey('raw', bytes(b64uToBytes(file.key)), { name: 'AES-GCM' }, false, ['decrypt'])
  const plain = await subtle.decrypt(
    { name: 'AES-GCM', iv: bytes(b64uToBytes(file.iv)), additionalData: bytes(fileAad(convId)) },
    key,
    bytes(ciphertext),
  )
  return new Uint8Array(plain)
}

export async function uploadEncryptedFile(ciphertext: Uint8Array): Promise<{ id: string }> {
  const auth = await getAuthHeader()
  const res = await fetch(PCHAT_FILES_ENDPOINT, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/octet-stream' },
    body: ciphertext as unknown as BodyInit,
  })
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean
    id?: string
    message?: string
  }
  if (!res.ok || !data.ok || typeof data.id !== 'string') {
    throw new Error(data.message || 'Could not upload that file.')
  }
  return { id: data.id }
}

export async function downloadEncryptedFile(id: string): Promise<Uint8Array> {
  const auth = await getAuthHeader()
  const res = await fetch(`${PCHAT_FILES_ENDPOINT}/${encodeURIComponent(id)}`, {
    headers: auth,
    cache: 'no-store',
  })
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { message?: string }
    throw new Error(data.message || 'Could not load that file.')
  }
  return new Uint8Array(await res.arrayBuffer())
}

/** The first-use notice is stored per account, so it follows the user. */
export async function loadFilesNotice(uid: string): Promise<boolean> {
  const doc = await getPathDoc(`users/${uid}/pchat_files_notice/_default`).catch(() => null)
  return typeof doc?.acceptedAt === 'number' && doc.acceptedAt > 0
}

export async function acceptFilesNotice(uid: string): Promise<void> {
  await setPathDoc(`users/${uid}/pchat_files_notice/_default`, { acceptedAt: Date.now() })
}

export function isImageFile(file: { name: string; type: string }): boolean {
  if (file.type.startsWith('image/')) return true
  return /\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i.test(file.name)
}

export function formatFileSize(size: number): string {
  if (!Number.isFinite(size) || size < 0) return '0 B'
  if (size < 1024) return `${Math.round(size)} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(size < 10 * 1024 ? 1 : 0)} KB`
  return `${(size / (1024 * 1024)).toFixed(size < 10 * 1024 * 1024 ? 1 : 0)} MB`
}
