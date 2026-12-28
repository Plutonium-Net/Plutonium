/* Page title service. The API Worker reads a page's title and caches it at
   the edge. Local dev can point this at another server with VITE_TITLE_API. */
const TITLE_API =
  (import.meta.env.VITE_TITLE_API as string | undefined)?.trim() ||
  'https://api.plutoniumnet.work/title'

/* Real page title for a web URL, or null when the page has none. */
export async function fetchPageTitle(url: string, timeoutMs = 8000): Promise<string | null> {
  if (!/^https?:\/\//i.test(url)) return null
  try {
    const res = await fetch(`${TITLE_API}?url=${encodeURIComponent(url)}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    const data = (await res.json()) as { title?: unknown }
    const title = typeof data?.title === 'string' ? data.title.trim() : ''
    return title || null
  } catch {
    return null
  }
}
