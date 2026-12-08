/*
 * Client for the soundboard proxy on our Worker. The Worker asks myinstants
 * for the catalogue and hands back clip URLs that stream back through it, so
 * the browser never fetches their media directly.
 *
 * Point the app at a local Worker with VITE_SOUNDBOARD_API, e.g.
 *   VITE_SOUNDBOARD_API=http://127.0.0.1:8787/soundboard
 */
const configured = (import.meta.env.VITE_SOUNDBOARD_API as string | undefined)?.trim()

export const SOUNDBOARD_API = (configured || 'https://api.plutoniumnet.work/soundboard').replace(/\/+$/, '')

/* The Worker fans out over the upstream's ten-a-page API, so a page here can
 * be a whole board's worth of buttons instead of ten. */
export const PAGE_SIZE = 100

/*
 * Each slug is one upstream embed fetch inside the Worker, so a board asks for
 * a quarter of it at a time: a batch that fails costs its own pads instead of
 * leaving the whole board on the plain fallback.
 */
const SLUGS_PER_REQUEST = 25

export type InstantSound = {
  id: string
  name: string
  slug: string
  sound: string
  color: string | null
  image: string | null
}

export type InstantPage = {
  page: number
  count: number
  /** The next page number, or null at the end of the catalogue. */
  next: number | null
  sounds: InstantSound[]
}

/** One forwarded button: its markup, its clip and the stylesheet both use. */
export type SoundButton = {
  slug: string
  name: string
  html: string
  audio: string | null
  color: string | null
}

export type ButtonBundle = {
  /** The upstream stylesheet, shared by every button in the answer. */
  css: string
  buttons: Map<string, SoundButton>
}

type RawInstant = {
  name?: unknown
  slug?: unknown
  sound?: unknown
  color?: unknown
  image?: unknown
}

export async function loadInstants(page = 1, name = '', signal?: AbortSignal): Promise<InstantPage> {
  const params = new URLSearchParams({ page: String(page), take: String(PAGE_SIZE) })
  const needle = name.trim()
  if (needle) params.set('name', needle)

  const response = await fetch(`${SOUNDBOARD_API}/instants?${params.toString()}`, { signal })
  if (!response.ok) throw new Error(`Soundboard answered ${response.status}`)

  const body = (await response.json()) as { page?: unknown; count?: unknown; next?: unknown; results?: unknown }
  const results = Array.isArray(body.results) ? (body.results as RawInstant[]) : []

  const sounds: InstantSound[] = []
  results.forEach((entry, index) => {
    const label = typeof entry?.name === 'string' ? entry.name.trim() : ''
    const sound = typeof entry?.sound === 'string' ? entry.sound : ''
    const slug = typeof entry?.slug === 'string' ? entry.slug.trim() : ''
    if (!label || !sound || !slug) return
    sounds.push({
      id: `${slug}-${index}`,
      name: label,
      slug,
      sound,
      color: typeof entry.color === 'string' && entry.color ? entry.color : null,
      image: typeof entry.image === 'string' && entry.image ? entry.image : null,
    })
  })

  return {
    page: typeof body.page === 'number' ? body.page : page,
    count: typeof body.count === 'number' ? body.count : 0,
    next: typeof body.next === 'number' ? body.next : null,
    sounds,
  }
}

/**
 * The buttons for a page of sounds, keyed by slug. The Worker forwards their
 * markup instead of a rewritten document per sound, so the board can paint all
 * of them from one answer. Slugs that no longer exist upstream are simply
 * missing from the map.
 */
export async function loadButtons(slugs: string[], signal?: AbortSignal): Promise<ButtonBundle> {
  const unique = [...new Set(slugs.map((slug) => slug.trim()).filter(Boolean))]
  const batches: string[][] = []
  for (let start = 0; start < unique.length; start += SLUGS_PER_REQUEST) {
    batches.push(unique.slice(start, start + SLUGS_PER_REQUEST))
  }

  const pages = await Promise.all(
    batches.map((batch) =>
      requestButtons(batch, signal).catch(() => ({ css: '', buttons: [] as SoundButton[] })),
    ),
  )

  const buttons = new Map<string, SoundButton>()
  let css = ''
  pages.forEach((page) => {
    if (!css && page.css) css = page.css
    page.buttons.forEach((button) => buttons.set(button.slug, button))
  })

  return { css, buttons }
}

async function requestButtons(
  slugs: string[],
  signal?: AbortSignal,
): Promise<{ css: string; buttons: SoundButton[] }> {
  if (!slugs.length) return { css: '', buttons: [] }

  const params = new URLSearchParams({ slugs: slugs.join(',') })
  const response = await fetch(`${SOUNDBOARD_API}/buttons?${params.toString()}`, { signal })
  if (!response.ok) throw new Error(`Soundboard answered ${response.status}`)

  const body = (await response.json()) as { css?: unknown; buttons?: unknown }
  const raw = Array.isArray(body.buttons) ? (body.buttons as Record<string, unknown>[]) : []

  const buttons: SoundButton[] = []
  raw.forEach((entry) => {
    const slug = typeof entry?.slug === 'string' ? entry.slug.trim() : ''
    const html = typeof entry?.html === 'string' ? entry.html : ''
    if (!slug || !html) return
    const name = typeof entry.name === 'string' ? entry.name.trim() : ''
    buttons.push({
      slug,
      name: name || slug,
      html,
      audio: typeof entry.audio === 'string' && entry.audio ? entry.audio : null,
      color: typeof entry.color === 'string' && entry.color ? entry.color : null,
    })
  })

  return { css: typeof body.css === 'string' ? body.css : '', buttons }
}
