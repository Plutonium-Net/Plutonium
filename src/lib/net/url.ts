import { getUiPrefs } from '@/lib/ui-prefs'

export type NormalizedInput = { url: string; type: 'web' | 'search' }

export const SEARCH_ENGINES = [
  { id: 'plutonium', name: 'Plutonium', url: '' },
  { id: 'duckduckgo', name: 'DuckDuckGo', url: 'https://www.duckduckgo.com/search?q=' },
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=' },
  { id: 'bing', name: 'Bing', url: 'https://www.bing.com/search?q=' },
  { id: 'brave', name: 'Brave', url: 'https://search.brave.com/search?q=' },
  { id: 'ecosia', name: 'Ecosia', url: 'https://www.ecosia.org/search?q=' },
]

export function engineById(id: string) {
  return SEARCH_ENGINES.find((engine) => engine.id === id) ?? SEARCH_ENGINES[0]
}

export function normalizeInput(raw: string): NormalizedInput | null {
  const input = raw.trim()
  if (!input) return null
  // A shell page is not a web address. Never hand one to the proxy or the
  // search engine, even when the page does not exist.
  if (/^pluto:/i.test(input)) return null

  if (/^https?:\/\//i.test(input)) return { url: input, type: 'web' }
  if (/^about:/i.test(input)) return { url: input, type: 'web' }

  if (input.includes('.') && !/\s/.test(input)) return { url: `https://${input}`, type: 'web' }

  const engine = engineById(getUiPrefs().searchEngine)
  if (engine.id === 'plutonium') {
    return { url: `pluto://search?q=${encodeURIComponent(input)}`, type: 'search' }
  }
  return { url: engine.url + encodeURIComponent(input), type: 'search' }
}

export function titleFor(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '')
    if (host) return host
  } catch {
  }
  if (url === 'newtab') return 'New Tab'
  return url.replace(/^https?:\/\//i, '').replace(/\/$/, '') || 'New Tab'
}

export function isWebUrl(url: string) {
  return /^https?:\/\//i.test(url)
}
