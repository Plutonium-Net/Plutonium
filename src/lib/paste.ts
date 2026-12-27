/* Client for the pastebin service, served by the Plutonium API Worker at /paste. */
import { getAuthHeader } from './cloud-store'

export type PasteLanguage =
  | 'text'
  | 'json'
  | 'javascript'
  | 'typescript'
  | 'html'
  | 'css'
  | 'markdown'
  | 'python'
  | 'bash'

export type PasteVisibility = 'unlisted' | 'private'
export type PasteExpiry = 'never' | '1h' | '1d' | '7d' | '30d'

export const PASTE_LANGUAGES: { id: PasteLanguage; label: string }[] = [
  { id: 'text', label: 'Plain text' },
  { id: 'json', label: 'JSON' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'html', label: 'HTML' },
  { id: 'css', label: 'CSS' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'python', label: 'Python' },
  { id: 'bash', label: 'Shell' },
]

export const PASTE_EXPIRIES: { id: PasteExpiry; label: string }[] = [
  { id: 'never', label: 'Never' },
  { id: '1h', label: '1 hour' },
  { id: '1d', label: '1 day' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
]

export type PasteSummary = {
  id: string
  title: string
  language: PasteLanguage
  visibility: PasteVisibility
  createdAt: number
  updatedAt: number
  expiresAt: number | null
  burn: boolean
  currentVersion: number
  size: number
}

export type PasteView = {
  paste: PasteSummary
  version: number
  versionCount: number
  title: string
  language: PasteLanguage
  content: string
  isOwner: boolean
  burned: boolean
}

export type PasteVersion = {
  version: number
  title: string
  language: PasteLanguage
  size: number
  createdAt: number
}

export type PasteVersionContent = PasteVersion & { content: string }

export type CreatePasteInput = {
  title?: string
  content: string
  language: PasteLanguage
  visibility: PasteVisibility
  expiresIn: PasteExpiry
  burn?: boolean
  id?: string
}

export type UpdatePasteInput = {
  title?: string
  content?: string
  language?: PasteLanguage
  visibility?: PasteVisibility
}

const API_BASE = (
  (import.meta.env.VITE_PASTE_API as string | undefined)?.trim() || 'https://api.plutoniumnet.work/paste'
).replace(/\/+$/, '')

export class PasteError extends Error {
  code: string
  status: number
  constructor(message: string, code = '', status = 0) {
    super(message)
    this.name = 'PasteError'
    this.code = code
    this.status = status
  }
}

export function pasteLink(id: string): string {
  return `https://plul.ink/p/${id}`
}

async function optionalAuth(): Promise<Record<string, string>> {
  try {
    return await getAuthHeader()
  } catch {
    return {}
  }
}

async function request<T>(path: string, init: RequestInit = {}, auth: 'required' | 'optional' | 'none' = 'required'): Promise<T> {
  let headers: Record<string, string> = {}
  if (auth === 'required') {
    try {
      headers = await getAuthHeader()
    } catch {
      throw new PasteError('Sign in to manage your pastes.', 'NOT_SIGNED_IN', 401)
    }
  } else if (auth === 'optional') {
    headers = await optionalAuth()
  }

  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers as Record<string, string> | undefined),
        ...headers,
      },
    })
  } catch {
    throw new PasteError('Cannot reach the paste service. Check your connection.', 'NETWORK')
  }

  const data = (await res.json().catch(() => null)) as (T & { error?: string; code?: string }) | null
  if (!res.ok || !data) {
    if (res.status === 401) throw new PasteError('Sign in to manage your pastes.', 'UNAUTHORIZED', 401)
    if (res.status === 429) {
      throw new PasteError(data?.error || 'Too many pastes in one hour. Try again later.', 'RATE_LIMITED', 429)
    }
    throw new PasteError(
      data?.error || `The request failed (${res.status}).`,
      data?.code || `HTTP_${res.status}`,
      res.status,
    )
  }
  return data as T
}

export async function listMyPastes(): Promise<PasteSummary[]> {
  const data = await request<{ pastes?: PasteSummary[] }>('/mine')
  return Array.isArray(data.pastes) ? data.pastes : []
}

export async function createPaste(input: CreatePasteInput): Promise<PasteSummary> {
  const data = await request<{ paste: PasteSummary }>('/', { method: 'POST', body: JSON.stringify(input) })
  return data.paste
}

export async function getPaste(id: string, version?: number): Promise<PasteView> {
  const query = version && version > 0 ? `?v=${version}` : ''
  return request<PasteView>(`/${encodeURIComponent(id)}${query}`, {}, 'optional')
}

export async function updatePaste(id: string, input: UpdatePasteInput): Promise<PasteSummary> {
  const data = await request<{ paste: PasteSummary }>(`/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  })
  return data.paste
}

export async function deletePaste(id: string): Promise<void> {
  await request<{ ok: boolean }>(`/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function listVersions(id: string): Promise<{ currentVersion: number; versions: PasteVersion[] }> {
  const data = await request<{ currentVersion?: number; versions?: PasteVersion[] }>(`/${encodeURIComponent(id)}/versions`)
  return {
    currentVersion: data.currentVersion || 1,
    versions: Array.isArray(data.versions) ? data.versions : [],
  }
}

export async function getVersion(id: string, version: number): Promise<PasteVersionContent> {
  return request<PasteVersionContent>(`/${encodeURIComponent(id)}/versions/${version}`)
}

export async function restoreVersion(id: string, version: number): Promise<PasteSummary> {
  const data = await request<{ paste: PasteSummary }>(`/${encodeURIComponent(id)}/restore`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  })
  return data.paste
}

export async function reportPaste(id: string, reason = ''): Promise<void> {
  await request<{ ok: boolean }>('/report', { method: 'POST', body: JSON.stringify({ id, reason }) }, 'none')
}
