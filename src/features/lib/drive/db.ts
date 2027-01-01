import {
  currentSession,
  deletePathDoc,
  getPathDoc,
  listPathDocs,
  runQuery,
  setPathDoc,
} from '@/lib/cloud-store'
import { downloadEncryptedFile, MAX_FILE_BYTES, uploadEncryptedFile } from '@/features/lib/pchat/files'
import { bytesToB64u } from '@/features/lib/pchat/crypto'
import { decryptDriveBytes, encryptDriveBytes } from './crypto'
import { loadOtherStorageUsage } from './storage'

export const DRIVE_MAX_FILE_BYTES = MAX_FILE_BYTES
export const DRIVE_QUOTA_BYTES = 256 * 1024 * 1024 * 1024

export type DriveFolder = {
  id: string
  name: string
  parentId: string
  createdAt: number
  updatedAt: number
}

export type DriveFile = {
  id: string
  name: string
  folderId: string
  size: number
  mime: string
  blobId: string
  key: string
  iv: string
  createdAt: number
  updatedAt: number
}

export type DriveShare = {
  token: string
  ownerUid: string
  ownerName: string
  fileDocId: string
  blobId: string
  name: string
  size: number
  mime: string
  createdAt: number
  expiresAt: number
  revoked: boolean
}

const listeners = new Set<() => void>()

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

function requireUid(): string {
  const user = currentSession()
  if (!user) throw new Error('Sign in to use Drive.')
  return user.uid
}

function foldersPath(uid: string, id?: string) {
  return id ? `users/${uid}/drive_folders/${encodeURIComponent(id)}` : `users/${uid}/drive_folders`
}

function filesPath(uid: string, id?: string) {
  return id ? `users/${uid}/drive_files/${encodeURIComponent(id)}` : `users/${uid}/drive_files`
}

function sharePath(token: string) {
  return `drive_shares/${encodeURIComponent(token)}`
}

function cleanName(value: string, fallback: string) {
  const clean = value.trim().replace(/\s+/g, ' ').slice(0, 160)
  return clean || fallback
}

function toFolder(doc: Record<string, unknown>): DriveFolder | null {
  const id = text(doc.id)
  if (!id) return null
  return {
    id,
    name: text(doc.name) || 'Untitled folder',
    parentId: text(doc.parentId),
    createdAt: num(doc.createdAt),
    updatedAt: num(doc.updatedAt),
  }
}

function toFile(doc: Record<string, unknown>): DriveFile | null {
  const id = text(doc.id)
  const blobId = text(doc.blobId)
  const key = text(doc.key)
  const iv = text(doc.iv)
  if (!id || !blobId || !key || !iv) return null
  return {
    id,
    name: text(doc.name) || 'Untitled file',
    folderId: text(doc.folderId),
    size: num(doc.size),
    mime: text(doc.mime) || 'application/octet-stream',
    blobId,
    key,
    iv,
    createdAt: num(doc.createdAt),
    updatedAt: num(doc.updatedAt),
  }
}

function toShare(doc: Record<string, unknown>): DriveShare | null {
  const token = text(doc.token) || text(doc.id)
  const ownerUid = text(doc.ownerUid)
  const fileDocId = text(doc.fileDocId)
  const blobId = text(doc.blobId)
  if (!token || !ownerUid || !fileDocId || !blobId) return null
  return {
    token,
    ownerUid,
    ownerName: text(doc.ownerName) || 'Plutonium member',
    fileDocId,
    blobId,
    name: text(doc.name) || 'Shared file',
    size: num(doc.size),
    mime: text(doc.mime) || 'application/octet-stream',
    createdAt: num(doc.createdAt),
    expiresAt: num(doc.expiresAt),
    revoked: doc.revoked === true,
  }
}

function emit() {
  for (const listener of listeners) listener()
}

export function subscribeDrive(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

async function listFolders(uid: string): Promise<DriveFolder[]> {
  const docs = await listPathDocs(foldersPath(uid))
  return docs.map(toFolder).filter((folder): folder is DriveFolder => folder !== null)
}

async function listFiles(uid: string): Promise<DriveFile[]> {
  const docs = await listPathDocs(filesPath(uid))
  return docs.map(toFile).filter((file): file is DriveFile => file !== null)
}

export async function listDrive(): Promise<{ folders: DriveFolder[]; files: DriveFile[] }> {
  const uid = requireUid()
  const [folders, files] = await Promise.all([listFolders(uid), listFiles(uid)])
  return { folders, files }
}

export function driveUsage(files: DriveFile[]): number {
  return files.reduce((sum, file) => sum + file.size, 0)
}

export async function createDriveFolder(name: string, parentId = ''): Promise<DriveFolder> {
  const uid = requireUid()
  const clean = cleanName(name, 'Untitled folder')
  if (clean.length > 80) throw new Error('Folder names can be up to 80 characters.')
  if (parentId) {
    const parent = await getPathDoc(foldersPath(uid, parentId))
    if (!parent) throw new Error('That folder no longer exists.')
  }
  const now = Date.now()
  const folder: DriveFolder = {
    id: crypto.randomUUID(),
    name: clean,
    parentId,
    createdAt: now,
    updatedAt: now,
  }
  await setPathDoc(foldersPath(uid, folder.id), folder as unknown as Record<string, unknown>)
  emit()
  return folder
}

export async function renameDriveFolder(id: string, name: string): Promise<void> {
  const uid = requireUid()
  const clean = cleanName(name, 'Untitled folder')
  if (clean.length > 80) throw new Error('Folder names can be up to 80 characters.')
  const doc = await getPathDoc(foldersPath(uid, id))
  if (!doc) throw new Error('That folder no longer exists.')
  await setPathDoc(foldersPath(uid, id), {
    ...doc,
    id,
    name: clean,
    updatedAt: Date.now(),
  })
  emit()
}

export async function uploadDriveFile(file: File, folderId = ''): Promise<DriveFile> {
  const uid = requireUid()
  if (!file.size) throw new Error('That file is empty.')
  if (file.size > DRIVE_MAX_FILE_BYTES) throw new Error('Files can be up to 10 MB.')
  if (folderId) {
    const parent = await getPathDoc(foldersPath(uid, folderId))
    if (!parent) throw new Error('That folder no longer exists.')
  }

  const existing = await listFiles(uid)
  const used = driveUsage(existing)
  const otherBytes = await loadOtherStorageUsage()
  if (used + otherBytes + file.size > DRIVE_QUOTA_BYTES) {
    throw new Error('Storage is full. Delete files to free space.')
  }

  const id = crypto.randomUUID()
  const raw = new Uint8Array(await file.arrayBuffer())
  const encrypted = await encryptDriveBytes(id, raw)
  const { id: blobId } = await uploadEncryptedFile(encrypted.ciphertext)
  const now = Date.now()
  const record: DriveFile = {
    id,
    name: cleanName(file.name, 'Untitled file'),
    folderId,
    size: file.size,
    mime: file.type || 'application/octet-stream',
    blobId,
    key: encrypted.key,
    iv: encrypted.iv,
    createdAt: now,
    updatedAt: now,
  }
  await setPathDoc(filesPath(uid, id), record as unknown as Record<string, unknown>)
  emit()
  return record
}

export async function renameDriveFile(id: string, name: string): Promise<void> {
  const uid = requireUid()
  const clean = cleanName(name, 'Untitled file')
  const doc = await getPathDoc(filesPath(uid, id))
  if (!doc) throw new Error('That file no longer exists.')
  await setPathDoc(filesPath(uid, id), {
    ...doc,
    id,
    name: clean,
    updatedAt: Date.now(),
  })
  emit()
}

export async function getDriveFileBlob(file: DriveFile): Promise<Blob> {
  requireUid()
  const ciphertext = await downloadEncryptedFile(file.blobId)
  const plain = await decryptDriveBytes(file.id, ciphertext, file.key, file.iv)
  return new Blob([plain], { type: file.mime || 'application/octet-stream' })
}

async function removeSharesForFiles(fileIds: Set<string>): Promise<void> {
  if (!fileIds.size) return
  const shares = await listDriveShares().catch(() => [] as DriveShare[])
  const stale = shares.filter((share) => fileIds.has(share.fileDocId))
  await Promise.all(stale.map((share) => deletePathDoc(sharePath(share.token)).catch(() => undefined)))
}

export async function deleteDriveFile(id: string): Promise<void> {
  const uid = requireUid()
  await removeSharesForFiles(new Set([id]))
  await deletePathDoc(filesPath(uid, id))
  emit()
}

export async function deleteDriveFolder(id: string): Promise<void> {
  const uid = requireUid()
  const { folders, files } = await listDrive()
  const ids = new Set<string>([id])
  let grew = true
  while (grew) {
    grew = false
    for (const folder of folders) {
      if (folder.parentId && ids.has(folder.parentId) && !ids.has(folder.id)) {
        ids.add(folder.id)
        grew = true
      }
    }
  }
  const removedFiles = files.filter((file) => ids.has(file.folderId))
  await removeSharesForFiles(new Set(removedFiles.map((file) => file.id)))
  await Promise.all(removedFiles.map((file) => deletePathDoc(filesPath(uid, file.id))))
  await Promise.all([...ids].map((folderId) => deletePathDoc(foldersPath(uid, folderId))))
  emit()
}

export async function listDriveShares(): Promise<DriveShare[]> {
  const uid = requireUid()
  const rows = await runQuery('', {
    from: [{ collectionId: 'drive_shares' }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'ownerUid' },
        op: 'EQUAL',
        value: { stringValue: uid },
      },
    },
  })
  return rows
    .map((row) => toShare({ ...row, token: text(row.token) || text(row.id) }))
    .filter((share): share is DriveShare => share !== null && share.ownerUid === uid)
    .sort((a, b) => b.createdAt - a.createdAt)
}

export async function createDriveShare(
  file: DriveFile,
  ownerName: string,
  expiresAt: number,
): Promise<DriveShare> {
  const uid = requireUid()
  const existing = await listDriveShares().catch(() => [] as DriveShare[])
  await Promise.all(
    existing
      .filter((share) => share.fileDocId === file.id)
      .map((share) => deletePathDoc(sharePath(share.token)).catch(() => undefined)),
  )

  const random = crypto.getRandomValues(new Uint8Array(18))
  const token = bytesToB64u(random)
  const share: DriveShare = {
    token,
    ownerUid: uid,
    ownerName: cleanName(ownerName, 'Plutonium member').slice(0, 64),
    fileDocId: file.id,
    blobId: file.blobId,
    name: cleanName(file.name, 'Shared file').slice(0, 200),
    size: file.size,
    mime: file.mime.slice(0, 120),
    createdAt: Date.now(),
    expiresAt: expiresAt > 0 ? expiresAt : 0,
    revoked: false,
  }
  await setPathDoc(sharePath(token), share as unknown as Record<string, unknown>)
  emit()
  return share
}

export async function revokeDriveShare(token: string): Promise<void> {
  requireUid()
  await deletePathDoc(sharePath(token))
  emit()
}

export async function getDriveShare(token: string): Promise<DriveShare | null> {
  if (!token) return null
  const doc = await getPathDoc(sharePath(token)).catch(() => null)
  return doc ? toShare({ ...doc, token: text(doc.token) || token }) : null
}

export async function getSharedDriveBlob(
  share: DriveShare,
  key: string,
  iv: string,
): Promise<Blob> {
  const ciphertext = await downloadEncryptedFile(share.blobId)
  const plain = await decryptDriveBytes(share.fileDocId, ciphertext, key, iv)
  return new Blob([plain], { type: share.mime || 'application/octet-stream' })
}

export function buildDriveShareLink(token: string, key: string, iv: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  return `${origin}/?drive=${encodeURIComponent(token)}#${key}.${iv}`
}

export function parseDriveShareHash(hash: string): { key: string; iv: string } | null {
  const clean = hash.replace(/^#/, '').trim()
  const dot = clean.indexOf('.')
  if (dot <= 0 || dot >= clean.length - 1) return null
  const key = clean.slice(0, dot)
  const iv = clean.slice(dot + 1)
  if (!/^[A-Za-z0-9_-]+$/.test(key) || !/^[A-Za-z0-9_-]+$/.test(iv)) return null
  return { key, iv }
}
