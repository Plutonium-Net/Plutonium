/**
 * Generated Stelena images.
 *
 * Images are encrypted in the browser with a random AES-GCM key, like pChat
 * files. Stelena only receives the ciphertext and stores it in the same
 * private Discord channel through /pchat/files. The key and IV travel in the
 * chat message, so the stored image stays private.
 */

import { downloadEncryptedFile, uploadEncryptedFile } from '@/features/lib/pchat/files'
import { b64uToBytes, bytesToB64u } from '@/features/lib/pchat/crypto'

export type ImageAttachment = {
  /** Discord message id returned by Stelena. */
  id: string
  /** Base64url AES-GCM key. */
  key: string
  /** Base64url AES-GCM IV. */
  iv: string
  /** Plain image size in bytes. Missing on older saved images. */
  size?: number
}

const enc = new TextEncoder()
const subtle = crypto.subtle
const aad = enc.encode('ai/v1|image')
const bytes = (value: Uint8Array): BufferSource => value as unknown as BufferSource

function dataUriToBytes(dataUri: string): Uint8Array {
  const comma = dataUri.indexOf(',')
  const binary = atob(comma >= 0 ? dataUri.slice(comma + 1) : dataUri)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

export async function saveImage(dataUri: string): Promise<ImageAttachment> {
  const raw = dataUriToBytes(dataUri)
  const keyBytes = crypto.getRandomValues(new Uint8Array(32))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await subtle.importKey('raw', bytes(keyBytes), { name: 'AES-GCM' }, false, ['encrypt'])
  const ciphertext = await subtle.encrypt(
    { name: 'AES-GCM', iv: bytes(iv), additionalData: bytes(aad) },
    key,
    bytes(raw),
  )
  const { id } = await uploadEncryptedFile(new Uint8Array(ciphertext))
  return { id, key: bytesToB64u(keyBytes), iv: bytesToB64u(iv), size: raw.length }
}

export async function loadImageBlob(image: ImageAttachment): Promise<Blob> {
  const ciphertext = await downloadEncryptedFile(image.id)
  const key = await subtle.importKey('raw', bytes(b64uToBytes(image.key)), { name: 'AES-GCM' }, false, ['decrypt'])
  const plain = await subtle.decrypt(
    { name: 'AES-GCM', iv: bytes(b64uToBytes(image.iv)), additionalData: bytes(aad) },
    key,
    bytes(ciphertext),
  )
  return new Blob([plain], { type: 'image/jpeg' })
}

export async function loadImage(image: ImageAttachment): Promise<string> {
  return URL.createObjectURL(await loadImageBlob(image))
}
