/*
 * Extensions that ship with Plutonium and install themselves on first run.
 *
 * Add an entry here and put the file in public/extensions/. It is fetched once,
 * saved with the other packages, and installed into Sapphire like any other.
 * Each file is seeded only once per browser, so removing it stays removed.
 */
export type DefaultExtension = {
  /** File name inside public/extensions/. */
  file: string
  /** Label used in the console and when the manifest has no name. */
  name: string
}

export const DEFAULT_EXTENSIONS: DefaultExtension[] = [
  { file: 'ublock.crx', name: 'uBlock Origin' },
]

const SEEDED_KEY = 'pluExtSeeded'

function readSeeded(): string[] {
  try {
    const raw = localStorage.getItem(SEEDED_KEY)
    const list = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function markSeeded(file: string) {
  try {
    const list = readSeeded()
    if (!list.includes(file)) localStorage.setItem(SEEDED_KEY, JSON.stringify([...list, file]))
  } catch {
  }
}

export async function seedDefaults(install: (bytes: ArrayBuffer, filename: string) => Promise<string>) {
  const seeded = readSeeded()

  for (const entry of DEFAULT_EXTENSIONS) {
    if (seeded.includes(entry.file)) continue
    try {
      const response = await fetch(`/extensions/${entry.file}`)
      if (!response.ok) {
        console.warn(`[extensions] default ${entry.name} is missing from public/extensions/`)
        continue
      }
      await install(await response.arrayBuffer(), entry.file)
      markSeeded(entry.file)
      console.info(`[extensions] installed the default ${entry.name}`)
    } catch (error) {
      console.warn(`[extensions] default ${entry.name} failed to install:`, error)
    }
  }
}
