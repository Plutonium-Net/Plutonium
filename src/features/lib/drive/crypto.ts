import { b64uToBytes, bytesToB64u } from '@/features/lib/pchat/crypto'

const enc = new TextEncoder()
const subtle = crypto.subtle
const bytes = (value: Uint8Array): BufferSource => value as unknown as BufferSource

function driveAad(id: string) {
  return enc.encode(`drive/v1|file|${id}`)
}

export async function encryptDriveBytes(
  id: string,
  raw: Uint8Array,
): Promise<{ ciphertext: Uint8Array; key: string; iv: string }> {
  const keyBytes = crypto.getRandomValues(new Uint8Array(32))
  const ivBytes = crypto.getRandomValues(new Uint8Array(12))
  const key = await subtle.importKey('raw', bytes(keyBytes), { name: 'AES-GCM' }, false, ['encrypt'])
  const ciphertext = await subtle.encrypt(
    { name: 'AES-GCM', iv: bytes(ivBytes), additionalData: bytes(driveAad(id)) },
    key,
    bytes(raw),
  )
  return {
    ciphertext: new Uint8Array(ciphertext),
    key: bytesToB64u(keyBytes),
    iv: bytesToB64u(ivBytes),
  }
}

export async function decryptDriveBytes(
  id: string,
  ciphertext: Uint8Array,
  keyValue: string,
  ivValue: string,
): Promise<ArrayBuffer> {
  const keyBytes = b64uToBytes(keyValue)
  const ivBytes = b64uToBytes(ivValue)
  const key = await subtle.importKey('raw', bytes(keyBytes), { name: 'AES-GCM' }, false, ['decrypt'])
  return subtle.decrypt(
    { name: 'AES-GCM', iv: bytes(ivBytes), additionalData: bytes(driveAad(id)) },
    key,
    bytes(ciphertext),
  )
}
