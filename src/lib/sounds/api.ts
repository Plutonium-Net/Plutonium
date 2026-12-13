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

/** The one forwarded button every pad wears: its markup and its stylesheet. */
export type PadTemplate = {
  /** The upstream stylesheet the button markup needs. */
  css: string
  /** The upstream button element, with its inline red background. */
  html: string
}

/*
 * Both of these are red upstream (ff0000). One request asks for both and the
 * first that comes back wins, so a sound upstream drops does not cost the
 * board its pads.
 */
const TEMPLATE_SLUGS = ['app', 'jogo-do-botao']

let templateRequest: Promise<PadTemplate | null> | null = null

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
 * The button every pad uses, fetched once for the whole board. The Worker
 * forwards one upstream button instead of one per sound. A failed load is not
 * kept, so the next board can ask again.
 */
export function loadPadTemplate(): Promise<PadTemplate | null> {
  if (!templateRequest) {
    templateRequest = requestPadTemplate().catch(() => {
      templateRequest = null
      return null
    })
  }
  return templateRequest
}

async function requestPadTemplate(): Promise<PadTemplate | null> {
  const params = new URLSearchParams({ slugs: TEMPLATE_SLUGS.join(',') })
  const response = await fetch(`${SOUNDBOARD_API}/buttons?${params.toString()}`)
  if (!response.ok) throw new Error(`Soundboard answered ${response.status}`)

  const body = (await response.json()) as { css?: unknown; buttons?: unknown }
  const raw = Array.isArray(body.buttons) ? (body.buttons as Record<string, unknown>[]) : []
  const css = typeof body.css === 'string' ? body.css : ''

  for (const slug of TEMPLATE_SLUGS) {
    const entry = raw.find((item) => item?.slug === slug)
    const html = typeof entry?.html === 'string' ? entry.html : ''
    if (html) return { css, html }
  }

  return null
}
