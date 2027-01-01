/**
 * Stelena chat files.
 *
 * A user can attach one text file that the AI can read. The file is encrypted
 * in the browser with a random AES-GCM key and stored in the same private
 * Discord channel through /pchat/files, like Stelena images. The key, IV, name
 * and the text the AI reads travel in the chat message.
 */

import { downloadEncryptedFile, formatFileSize, uploadEncryptedFile } from '@/features/lib/pchat/files'
import { b64uToBytes, bytesToB64u } from '@/features/lib/pchat/crypto'

export { formatFileSize }

export const MAX_AI_FILE_BYTES = 10 * 1024 * 1024
export const MAX_AI_FILE_CHARS = 12000

export type AiFileAttachment = {
  /** Discord message id returned by Stelena. */
  id: string
  name: string
  size: number
  type: string
  /** Base64url AES-GCM key. */
  key: string
  /** Base64url AES-GCM IV. */
  iv: string
  /** Plain text the AI reads. Cut to MAX_AI_FILE_CHARS. */
  text: string
}

/** Text and code files the AI can read. The worker takes text only. */
const READABLE_EXTENSIONS = [
  'txt', 'md', 'markdown', 'rst', 'json', 'jsonl', 'csv', 'tsv', 'xml', 'yaml', 'yml',
  'html', 'htm', 'css', 'scss', 'less', 'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'py',
  'java', 'c', 'h', 'cpp', 'hpp', 'cs', 'go', 'rs', 'rb', 'php', 'sh', 'bash', 'zsh',
  'sql', 'log', 'ini', 'toml', 'cfg', 'conf', 'env', 'srt', 'vtt', 'tex',
]

const EXTENSIONS = new Set(READABLE_EXTENSIONS)

export const AI_FILE_ACCEPT = [...READABLE_EXTENSIONS.map((ext) => `.${ext}`), 'text/*'].join(',')

export function isReadableAiFile(file: { name: string; type: string }): boolean {
  const dot = file.name.lastIndexOf('.')
  const ext = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : ''
  if (EXTENSIONS.has(ext)) return true
  return file.type.startsWith('text/') && !file.type.startsWith('image/')
}

export function aiFileError(file: { name: string; type: string; size: number }): string {
  if (!isReadableAiFile(file)) {
    return 'Only text files the AI can read are allowed. Try .txt, .md, .csv, .json or code files.'
  }
  if (!file.size) return 'That file is empty.'
  if (file.size > MAX_AI_FILE_BYTES) return 'Files can be up to 10 MB.'
  return ''
}

const enc = new TextEncoder()
const subtle = crypto.subtle
const aad = enc.encode('ai/v1|file')
const bytes = (value: Uint8Array): BufferSource => value as unknown as BufferSource

export async function saveAiFile(file: File): Promise<AiFileAttachment> {
  const raw = new Uint8Array(await file.arrayBuffer())
  const full = new TextDecoder().decode(raw)
  const cut = full.length > MAX_AI_FILE_CHARS
  const text = cut
    ? `${full.slice(0, MAX_AI_FILE_CHARS)}\n\n[File cut after ${MAX_AI_FILE_CHARS} characters]`
    : full

  const keyBytes = crypto.getRandomValues(new Uint8Array(32))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await subtle.importKey('raw', bytes(keyBytes), { name: 'AES-GCM' }, false, ['encrypt'])
  const ciphertext = await subtle.encrypt(
    { name: 'AES-GCM', iv: bytes(iv), additionalData: bytes(aad) },
    key,
    bytes(raw),
  )
  const { id } = await uploadEncryptedFile(new Uint8Array(ciphertext))
  return {
    id,
    name: file.name,
    size: file.size,
    type: file.type || 'text/plain',
    key: bytesToB64u(keyBytes),
    iv: bytesToB64u(iv),
    text,
  }
}

export async function loadAiFile(file: AiFileAttachment): Promise<Blob> {
  const ciphertext = await downloadEncryptedFile(file.id)
  const key = await subtle.importKey('raw', bytes(b64uToBytes(file.key)), { name: 'AES-GCM' }, false, ['decrypt'])
  const plain = await subtle.decrypt(
    { name: 'AES-GCM', iv: bytes(b64uToBytes(file.iv)), additionalData: bytes(aad) },
    key,
    bytes(ciphertext),
  )
  return new Blob([plain], { type: file.type || 'application/octet-stream' })
}

/** Message text sent to the AI, with any attached file text in front. */
export function aiContentForMessage(message: { content: string; file?: AiFileAttachment }): string {
  if (!message.file) return message.content
  const block = `[File: ${message.file.name}]\n${message.file.text}`
  return message.content.trim() ? `${message.content}\n\n${block}` : block
}
