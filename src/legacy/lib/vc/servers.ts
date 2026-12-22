/**
 * Voice call signaling servers. The caller probes every server's /health
 * endpoint, ranks the online ones by latency and call load, and connects to
 * the best one. The chosen server is placed inside the encrypted call invite
 * so both sides use the same signaling server.
 */

export type VcServerStatus = {
  server: string
  label: string
  host: string
  online: boolean
  latencyMs: number
  activeCalls: number
  region: string
  version: string
}

const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env

const DEFAULT_SERVERS = [
  'https://vcapi-asia.plutoniumnet.work',
  'https://vcapi-europe.plutoniumnet.work',
  'https://vcapi-us-west.plutoniumnet.work',
  'https://vcapi-us-east-1.plutoniumnet.work',
  'https://vcapi-us-east-2.plutoniumnet.work',
]

const NAMES: Record<string, string> = {
  'vcapi-asia.plutoniumnet.work': 'Asia',
  'vcapi-europe.plutoniumnet.work': 'Europe',
  'vcapi-us-west.plutoniumnet.work': 'US West',
  'vcapi-us-east-1.plutoniumnet.work': 'US East 1',
  'vcapi-us-east-2.plutoniumnet.work': 'US East 2',
}

function normalizeServerUrl(value: string): string {
  const raw = value.trim()
  if (!raw) return ''
  const withScheme = /^[a-z]+:\/\//i.test(raw) ? raw : `wss://${raw}`
  try {
    const url = new URL(withScheme)
    if (url.protocol === 'http:') url.protocol = 'ws:'
    else if (url.protocol === 'https:') url.protocol = 'wss:'
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return ''
    const path = url.pathname.replace(/\/+$/, '')
    return `${url.protocol}//${url.host}${path}`
  } catch {
    return ''
  }
}

export const VC_SERVERS: string[] = (env?.VITE_VC_SERVERS || DEFAULT_SERVERS.join(','))
  .split(',')
  .map(normalizeServerUrl)
  .filter(Boolean)

export function vcServerHost(server: string): string {
  try {
    return new URL(normalizeServerUrl(server) || server).host || server
  } catch {
    return server
  }
}

export function vcServerLabel(server: string): string {
  return NAMES[vcServerHost(server)] ?? vcServerHost(server)
}

export function vcHtmlBase(server: string): string {
  return (normalizeServerUrl(server) || server)
    .replace(/^ws:/i, 'http:')
    .replace(/^wss:/i, 'https:')
    .replace(/\/+$/, '')
}

export function vcHealthUrl(server: string): string {
  return `${vcHtmlBase(server)}/health`
}

export function vcWsUrl(server: string): string {
  const base = (normalizeServerUrl(server) || server)
    .replace(/^http:/i, 'ws:')
    .replace(/^https:/i, 'wss:')
    .replace(/\/+$/, '')
  return `${base}/ws`
}

export async function probeVcServer(server: string, timeoutMs = 2500): Promise<VcServerStatus> {
  const started = performance.now()
  const offline: VcServerStatus = {
    server,
    label: vcServerLabel(server),
    host: vcServerHost(server),
    online: false,
    latencyMs: 0,
    activeCalls: 0,
    region: '',
    version: '',
  }
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(vcHealthUrl(server), {
      signal: controller.signal,
      cache: 'no-store',
    })
    if (!response.ok) return { ...offline, latencyMs: Math.round(performance.now() - started) }
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || body.ok !== true) {
      return { ...offline, latencyMs: Math.round(performance.now() - started) }
    }
    return {
      server,
      label: vcServerLabel(server),
      host: vcServerHost(server),
      online: true,
      latencyMs: Math.round(performance.now() - started),
      activeCalls: Number(body.activeCalls) || 0,
      region: typeof body.region === 'string' ? body.region : '',
      version: typeof body.version === 'string' ? body.version : '',
    }
  } catch {
    return { ...offline, latencyMs: Math.round(performance.now() - started) }
  } finally {
    window.clearTimeout(timer)
  }
}

export async function rankedVcServers(): Promise<VcServerStatus[]> {
  const results = await Promise.all(VC_SERVERS.map((server) => probeVcServer(server)))
  return results
    .map((result, index) => ({ result, index }))
    .sort((a, b) => {
      if (a.result.online !== b.result.online) return a.result.online ? -1 : 1
      if (!a.result.online) return a.index - b.index
      const aScore = a.result.latencyMs + a.result.activeCalls * 30
      const bScore = b.result.latencyMs + b.result.activeCalls * 30
      return aScore - bScore || a.index - b.index
    })
    .map(({ result }) => result)
}
