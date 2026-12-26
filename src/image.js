import { Readable, Transform } from 'node:stream'
import { config } from './config.js'
import { UpstreamError } from './http.js'

/* Hosts the image proxy may read from. Only https and only these hosts, so the
   proxy cannot be used to reach internal addresses. */
const DEFAULT_HOSTS = [
  'uploads.mangadex.org',
  'mangadex.network',
  'anilist.co',
  'myanimelist.net',
  'anisearch.com',
]
const REDIRECTS = new Set([301, 302, 303, 307, 308])

export function allowedImageHosts(extra = config.imageHosts) {
  return [...DEFAULT_HOSTS, ...extra.map((host) => host.toLowerCase())]
}

export function isAllowedImageUrl(raw, extra = config.imageHosts) {
  let url
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol !== 'https:') return false
  if (url.username || url.password) return false
  const host = url.hostname.toLowerCase()
  if (!host) return false
  return allowedImageHosts(extra).some((base) => host === base || host.endsWith(`.${base}`))
}

export async function fetchImage(
  raw,
  {
    fetchImpl = fetch,
    maxBytes = config.imageMaxBytes,
    timeoutMs = config.timeouts.image,
    extraHosts = config.imageHosts,
  } = {},
) {
  let current = raw
  for (let hop = 0; hop <= 3; hop += 1) {
    if (!isAllowedImageUrl(current, extraHosts)) {
      throw new UpstreamError('image host is not allowed', { status: 403 })
    }
    let response
    try {
      response = await fetchImpl(current, {
        headers: { accept: 'image/*', 'user-agent': config.userAgent },
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      throw new UpstreamError('image host did not answer', {
        detail: error?.name === 'TimeoutError' ? 'timeout' : String(error?.message || error),
      })
    }

    if (REDIRECTS.has(response.status)) {
      const location = response.headers.get('location')
      response.body?.cancel?.().catch(() => {})
      if (!location) throw new UpstreamError('image redirect has no location')
      try {
        current = new URL(location, current).href
      } catch {
        throw new UpstreamError('image redirect is invalid')
      }
      continue
    }

    if (!response.ok) {
      response.body?.cancel?.().catch(() => {})
      throw new UpstreamError(`image host responded ${response.status}`, {
        status: response.status === 404 ? 404 : 502,
      })
    }

    const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (!type.startsWith('image/')) {
      response.body?.cancel?.().catch(() => {})
      throw new UpstreamError('upstream is not an image', { status: 415 })
    }

    const length = Number(response.headers.get('content-length'))
    if (Number.isFinite(length) && length > maxBytes) {
      response.body?.cancel?.().catch(() => {})
      throw new UpstreamError('image is too large', { status: 413 })
    }

    return {
      body: response.body,
      contentType: type,
      contentLength: Number.isFinite(length) ? length : null,
      maxBytes,
    }
  }
  throw new UpstreamError('too many image redirects')
}

export function sendImage(res, image, maxBytes = image.maxBytes ?? config.imageMaxBytes) {
  res.writeHead(200, {
    'content-type': image.contentType,
    'cache-control': 'public, max-age=86400',
    ...(image.contentLength ? { 'content-length': String(image.contentLength) } : {}),
  })
  if (!image.body) {
    res.end()
    return
  }

  let seen = 0
  const source = Readable.fromWeb(image.body)
  const limiter = new Transform({
    transform(chunk, _encoding, callback) {
      seen += chunk.length
      if (seen > maxBytes) {
        callback(new UpstreamError('image is too large', { status: 413 }))
        return
      }
      callback(null, chunk)
    },
  })
  source.on('error', () => res.destroy())
  limiter.on('error', () => res.destroy())
  source.pipe(limiter).pipe(res)
}
