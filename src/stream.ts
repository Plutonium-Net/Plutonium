import { Readable } from 'node:stream'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { TtlCache } from './cache'
import type { ResolvedStream, Source, StreamMeta } from './types'
import { BROWSER_UA, errMessage, pickBest, positiveNumber } from './util'
import { audiusSearch, audiusStreamUrl, isAudiusId } from './providers/audius'
import { deezerPreviewUrl } from './providers/deezer'
import { neteaseSearch, resolveNeteaseUrl } from './providers/netease'

const SOURCES: ReadonlySet<string> = new Set<Source>(['netease', 'audius', 'deezer', 'tidal'])
const resolved = new TtlCache<ResolvedStream>(500)

export function streamCacheSize(): number {
  return resolved.size
}

export function isStreamCached(source: string, id: string): boolean {
  return resolved.has(`${source}:${id}`)
}

export function normaliseSource(source: string | undefined, id: string): Source {
  const value = (source || '').toLowerCase()
  if (SOURCES.has(value)) return value as Source
  return /^\d+$/.test(id) ? 'netease' : 'audius'
}

async function matchNetease(meta: StreamMeta): Promise<ResolvedStream | null> {
  if (!meta.title || !meta.artist) return null
  try {
    const bundle = await neteaseSearch(`${meta.artist} ${meta.title}`, 10)
    const ranked = pickBest(bundle.tracks, {
      title: meta.title,
      artist: meta.artist,
      duration: meta.duration,
    }).slice(0, 3)
    for (const candidate of ranked) {
      const url = await resolveNeteaseUrl(candidate.id)
      if (url) return { url, source: 'netease', mimeType: 'audio/mpeg' }
    }
  } catch {
    // Fall through to the next provider.
  }
  return null
}

async function matchAudius(meta: StreamMeta): Promise<ResolvedStream | null> {
  if (!meta.title || !meta.artist) return null
  try {
    const bundle = await audiusSearch(`${meta.artist} ${meta.title}`, 10)
    const best = pickBest(bundle.tracks, {
      title: meta.title,
      artist: meta.artist,
      duration: meta.duration,
    })[0]
    if (best && isAudiusId(best.id)) {
      return { url: audiusStreamUrl(best.id), source: 'audius', mimeType: 'audio/mpeg' }
    }
  } catch {
    // Fall through.
  }
  return null
}

export type StreamRequest = {
  id: string
  source?: string
  title?: string
  artist?: string
  duration?: number
}

export async function resolveStream(request: StreamRequest): Promise<ResolvedStream> {
  const source = normaliseSource(request.source, request.id)
  const cacheKey = `${source}:${request.id}`
  const hit = resolved.get(cacheKey)
  if (hit) return hit

  const meta: StreamMeta = {
    title: request.title?.trim() || undefined,
    artist: request.artist?.trim() || undefined,
    duration: positiveNumber(request.duration),
  }
  const reasons: string[] = []
  let result: ResolvedStream | null = null

  if (source === 'netease') {
    const url = await resolveNeteaseUrl(request.id)
    if (url) result = { url, source: 'netease', mimeType: 'audio/mpeg' }
    else reasons.push('NetEase returned no playable URL for this track')
  } else if (source === 'audius') {
    if (isAudiusId(request.id)) {
      result = { url: audiusStreamUrl(request.id), source: 'audius', mimeType: 'audio/mpeg' }
    } else {
      reasons.push('Invalid Audius track id')
    }
  }

  if (!result && meta.title && meta.artist) {
    if (source === 'audius') {
      result = await matchNetease(meta)
    } else {
      // A missing NetEase URL, or a Deezer/TIDAL track, is matched by name on
      // NetEase first and then Audius.
      result = (await matchNetease(meta)) ?? (await matchAudius(meta))
    }
    if (!result) reasons.push('No matching track on NetEase or Audius')
  }

  if (!result && source === 'deezer') {
    const preview = await deezerPreviewUrl(request.id)
    if (preview) result = { url: preview, source: 'deezer', mimeType: 'audio/mpeg' }
    else reasons.push('No Deezer preview available')
  }

  if (!result) throw new Error(reasons.join('; ') || 'No playable stream found')

  const ttl = result.source === 'netease' || result.source === 'deezer' ? 120_000 : 300_000
  resolved.set(cacheKey, result, ttl)
  return result
}

function sendError(reply: FastifyReply, status: number, message: string, detail?: string) {
  return reply.code(status).send(detail ? { error: message, detail } : { error: message })
}

/** Stream the resolved audio upstream to the client, passing Range through. */
export async function proxyAudio(
  req: FastifyRequest,
  reply: FastifyReply,
  target: ResolvedStream,
): Promise<unknown> {
  const headers: Record<string, string> = { accept: '*/*', 'user-agent': BROWSER_UA }
  if (typeof req.headers.range === 'string') headers.range = req.headers.range

  const controller = new AbortController()
  reply.raw.once('close', () => {
    if (!reply.raw.writableFinished) controller.abort()
  })

  let upstream: Response
  try {
    upstream = await fetch(target.url, {
      method: 'GET',
      headers,
      redirect: 'follow',
      signal: controller.signal,
    })
  } catch (err) {
    if (controller.signal.aborted) return reply
    return sendError(reply, 502, 'Audio fetch failed', errMessage(err))
  }

  if (upstream.status === 416) {
    const contentRange = upstream.headers.get('content-range')
    upstream.body?.cancel().catch(() => {})
    reply.header('accept-ranges', 'bytes')
    if (contentRange) reply.header('content-range', contentRange)
    reply.header('access-control-allow-origin', '*')
    return reply.code(416).send()
  }

  if (!upstream.ok || !upstream.body) {
    const status = upstream.status
    upstream.body?.cancel().catch(() => {})
    return sendError(reply, 502, 'Audio fetch failed', `${target.source} answered ${status}`)
  }

  const upstreamType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  reply.code(upstream.status)
  reply.header('content-type', upstreamType.startsWith('audio/') ? upstreamType : target.mimeType)
  reply.header('accept-ranges', upstream.headers.get('accept-ranges') || 'bytes')
  const contentRange = upstream.headers.get('content-range')
  if (contentRange) reply.header('content-range', contentRange)
  const contentLength = upstream.headers.get('content-length')
  if (contentLength) reply.header('content-length', contentLength)
  reply.header('cache-control', 'no-store')
  reply.header('access-control-allow-origin', '*')
  reply.header('access-control-expose-headers', 'Content-Length, Content-Range, Accept-Ranges')

  const stream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0])
  stream.on('error', () => {
    try {
      reply.raw.destroy()
    } catch {
      // The client is already gone.
    }
  })
  return reply.send(stream)
}
