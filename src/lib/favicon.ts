/* Favicon service. The API Worker finds a website's icon and caches it at
   the edge. Local dev can point this at another server with VITE_FAVICON_API. */
const FAVICON_API =
  (import.meta.env.VITE_FAVICON_API as string | undefined)?.trim() ||
  'https://api.plutoniumnet.work/favicon'

/* Icon URL for a web page, or empty for shell pages and non-web tabs. */
export function faviconUrl(url: string) {
  if (!/^https?:\/\//i.test(url)) return ''
  try {
    return `${FAVICON_API}?url=${encodeURIComponent(new URL(url).origin)}`
  } catch {
    return ''
  }
}
