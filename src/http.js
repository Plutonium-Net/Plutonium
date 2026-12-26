import { config } from './config.js'
import { sleep } from './util.js'

export class UpstreamError extends Error {
  constructor(message, { status = 502, detail = null, retryAfter = null } = {}) {
    super(message)
    this.name = 'UpstreamError'
    this.status = status
    this.detail = detail
    this.retryAfter = retryAfter
  }
}

/* JSON request with a timeout. Retries once on 429/503 and honors Retry-After
   (capped so one slow upstream cannot hold a search forever). */
export async function fetchJson(
  url,
  {
    provider = 'upstream',
    method = 'GET',
    headers = {},
    body,
    timeoutMs = config.timeouts.provider,
    retries = 1,
  } = {},
) {
  let attempt = 0
  for (;;) {
    let response
    try {
      response = await fetch(url, {
        method,
        headers: { accept: 'application/json', 'user-agent': config.userAgent, ...headers },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      throw new UpstreamError(`${provider} did not answer`, {
        detail: error?.name === 'TimeoutError' ? 'timeout' : String(error?.message || error),
      })
    }

    if (response.ok) {
      try {
        return await response.json()
      } catch {
        throw new UpstreamError(`${provider} sent invalid JSON`)
      }
    }

    const text = await response.text().catch(() => '')
    const retryAfter = Number(response.headers.get('retry-after'))
    const retryable = (response.status === 429 || response.status === 503) && attempt < retries
    if (retryable) {
      attempt += 1
      const waitMs =
        Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : 800 * attempt
      await sleep(waitMs)
      continue
    }

    throw new UpstreamError(`${provider} responded ${response.status}`, {
      status: response.status === 404 ? 404 : 502,
      detail: text.slice(0, 300) || null,
      retryAfter: Number.isFinite(retryAfter) ? retryAfter : null,
    })
  }
}
