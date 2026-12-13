/*
 * Cloud sync for extensions.
 *
 * The package bytes go to the signed-in account's own tree in Firestore, one
 * document per 512 KB slice, and a small manifest lists what is there. The
 * manifest is the only thing the browser reads on login; the slices are only
 * fetched for an extension this device does not have yet.
 */
import { currentSession, getDoc, getPathDoc, isSignedIn, setDoc, setPathDoc } from '@/lib/cloud-store'
import { listStored, saveStored, type StoredExtension } from './store'

const CHUNK_CHARS = 512 * 1024

type SyncEntry = {
  id: string
  name: string
  version: string
  filename: string
  size: number
  parts: number
  installedAt: number
}

function userPath(path: string) {
  const uid = currentSession()?.uid
  if (!uid) throw new Error('Sign in to sync extensions')
  return `users/${uid}/${path}`
}

function chunkPath(id: string, index: number) {
  return userPath(`extension_files/${id}_${index}`)
}

function toBase64(bytes: ArrayBuffer) {
  const view = new Uint8Array(bytes)
  let binary = ''
  for (let start = 0; start < view.length; start += 0x8000) {
    binary += String.fromCharCode(...view.subarray(start, start + 0x8000))
  }
  return btoa(binary)
}

function fromBase64(text: string) {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

/** Uploads every extension this device has. Returns how many were sent. */
export async function pushExtensions(): Promise<number> {
  if (!isSignedIn()) throw new Error('Sign in to sync extensions')

  const stored = await listStored()
  const list: SyncEntry[] = []

  for (const ext of stored) {
    const base64 = toBase64(ext.bytes)
    const parts = Math.max(1, Math.ceil(base64.length / CHUNK_CHARS))
    for (let index = 0; index < parts; index += 1) {
      const slice = base64.slice(index * CHUNK_CHARS, (index + 1) * CHUNK_CHARS)
      await setPathDoc(chunkPath(ext.id, index), { data: slice })
    }
    list.push({
      id: ext.id,
      name: ext.name,
      version: ext.version,
      filename: ext.filename,
      size: ext.bytes.byteLength,
      parts,
      installedAt: ext.installedAt,
    })
  }

  await setDoc('extensions', { list, lastSync: new Date() })
  return list.length
}

/** Downloads the extensions this device is missing. Returns how many came in. */
export async function pullExtensions(): Promise<number> {
  if (!isSignedIn()) throw new Error('Sign in to sync extensions')

  const doc = await getDoc('extensions')
  const list = Array.isArray(doc?.list) ? (doc.list as SyncEntry[]) : []
  const have = new Set((await listStored()).map((entry) => entry.id))
  let added = 0

  for (const entry of list) {
    if (!entry || typeof entry.id !== 'string' || have.has(entry.id)) continue
    let base64 = ''
    for (let index = 0; index < (entry.parts || 0); index += 1) {
      const part = await getPathDoc(chunkPath(entry.id, index))
      if (typeof part?.data !== 'string') {
        base64 = ''
        break
      }
      base64 += part.data
    }
    if (!base64) continue

    const stored: StoredExtension = {
      id: entry.id,
      name: entry.name || entry.id,
      version: entry.version || '',
      filename: entry.filename || 'extension.crx',
      bytes: fromBase64(base64),
      installedAt: entry.installedAt || Date.now(),
    }
    await saveStored(stored)
    added += 1
  }

  return added
}

/** When the account last had extensions pushed from any device. */
export async function lastSyncedAt(): Promise<Date | null> {
  if (!isSignedIn()) return null
  try {
    const doc = await getDoc('extensions')
    return doc?.lastSync instanceof Date ? doc.lastSync : null
  } catch {
    return null
  }
}
