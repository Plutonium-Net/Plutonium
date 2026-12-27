/* Client for the short link service on plul.ink (the SURL Worker). */
import { getAuthHeader } from './cloud-store'

export type ShortLink = {
  code: string
  shortUrl: string
  target: string
  createdAt: number
  expiresAt: number | null
  warning: boolean
}

export type CreateLinkInput = {
  url: string
  code?: string
  expiresIn?: 'never' | '1d' | '7d' | '30d'
  warning?: boolean
}

const API_BASE = (
  (import.meta.env.VITE_SURL_API as string | undefined)?.trim() || 'https://plul.ink'
).replace(/\/+$/, '')

export class SurlError extends Error {
  code: string
  constructor(message: string, code = '') {
    super(message)
    this.name = 'SurlError'
    this.code = code
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let auth: Record<string, string>
  try {
    auth = await getAuthHeader()
  } catch {
    throw new SurlError('Sign in to make and manage short links.', 'NOT_SIGNED_IN')
  }

  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers as Record<string, string> | undefined),
        ...auth,
      },
    })
  } catch {
    throw new SurlError('Cannot reach the short link service. Check your connection.', 'NETWORK')
  }

  const data = (await res.json().catch(() => null)) as (T & { error?: string; code?: string }) | null
  if (!res.ok || !data) {
    if (res.status === 401) throw new SurlError('Sign in to make and manage short links.', 'UNAUTHORIZED')
    if (res.status === 429) {
      throw new SurlError(data?.error || 'Too many links in one hour. Try again later.', 'RATE_LIMITED')
    }
    throw new SurlError(data?.error || `The request failed (${res.status}).`, data?.code || `HTTP_${res.status}`)
  }
  return data as T
}

export async function listLinks(): Promise<ShortLink[]> {
  const data = await request<{ links?: ShortLink[] }>('/api/links')
  return Array.isArray(data.links) ? data.links : []
}

export async function createLink(input: CreateLinkInput): Promise<ShortLink> {
  const data = await request<{ link: ShortLink }>('/api/links', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return data.link
}

export async function deleteLink(code: string): Promise<void> {
  await request<{ ok: boolean }>(`/api/links/${encodeURIComponent(code)}`, { method: 'DELETE' })
}
