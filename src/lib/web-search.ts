/* Web search through the API Worker, which reads DuckDuckGo Lite. Local dev
   can point this at another server with VITE_SEARCH_API. */
const SEARCH_API =
  (import.meta.env.VITE_SEARCH_API as string | undefined)?.trim() ||
  'https://api.plutoniumnet.work/search'

export type SearchResult = {
  title: string
  url: string
  snippet: string
  site: string
}

export type SearchAnswer = {
  results: SearchResult[]
  hasMore: boolean
}

export async function searchWeb(query: string, page = 1): Promise<SearchAnswer> {
  const res = await fetch(`${SEARCH_API}?q=${encodeURIComponent(query)}&page=${page}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  })
  const data = (await res.json().catch(() => null)) as
    | { results?: unknown; hasMore?: unknown; error?: unknown }
    | null

  if (!res.ok) {
    const message = data && typeof data.error === 'string' && data.error ? data.error : 'Search failed'
    throw new Error(message)
  }

  const results: SearchResult[] = Array.isArray(data?.results)
    ? data.results
        .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
        .map((item) => ({
          title: typeof item.title === 'string' ? item.title : '',
          url: typeof item.url === 'string' ? item.url : '',
          snippet: typeof item.snippet === 'string' ? item.snippet : '',
          site: typeof item.site === 'string' ? item.site : '',
        }))
        .filter((item) => item.title && item.url)
    : []

  return { results, hasMore: !!data?.hasMore }
}

/* Stream a short Stelena answer built from the search results. The Worker
   route has no sign-in check and no rate limit. */
export async function askStelena({
  query,
  results,
  signal,
  onToken,
}: {
  query: string
  results: SearchResult[]
  signal?: AbortSignal
  onToken: (token: string) => void
}): Promise<string> {
  const response = await fetch(`${SEARCH_API}/answer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({
      query,
      results: results.slice(0, 8).map(({ title, url, snippet }) => ({ title, url, snippet })),
    }),
    signal,
  })

  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string }
    throw new Error(data.error || `Stelena answered ${response.status}`)
  }

  const contentType = (response.headers.get('Content-Type') || '').toLowerCase()
  if (!contentType.includes('text/event-stream') || !response.body) {
    const data = (await response.json().catch(() => ({}))) as { content?: string }
    const content = data.content || ''
    if (content) onToken(content)
    return content
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let reply = ''

  const consume = (line: string) => {
    if (!line.startsWith('data:')) return
    const payload = line.slice(5).trim()
    if (!payload || payload === '[DONE]') return
    let chunk: { choices?: { delta?: { content?: string } }[] }
    try {
      chunk = JSON.parse(payload)
    } catch {
      return
    }
    const token = chunk.choices?.[0]?.delta?.content
    if (!token) return
    reply += token
    onToken(token)
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) consume(line)
  }
  if (buffer) consume(buffer)
  return reply
}
