export type PresenceKind =
  | 'html-game'
  | 'specialty-game'
  | 'playable'
  | 'cloud-game'
  | 'vm'
  | 'radio'
  | 'music'
  | 'media'

export type PresenceActivityInput =
  | { kind: 'html-game'; id: string; title: string; source?: 'pgcdn' | 'lumin' }
  | { kind: 'specialty-game'; id: string; title: string }
  | { kind: 'playable'; id: string; title: string }
  | { kind: 'cloud-game'; id: string; title: string; region?: string }
  | { kind: 'vm'; id: string; title: string; role: 'host' | 'guest'; hostHandle?: string }
  | { kind: 'radio'; id: string; title: string; artist?: string; song?: string }
  | { kind: 'music'; id: string; title: string; artist?: string; album?: string; source?: string }
  | {
      kind: 'media'
      id: string
      title: string
      mediaKind: 'movie' | 'tv' | 'anime'
      season?: number
      episode?: number
    }

type WithStartedAt<T> = T extends unknown ? T & { startedAt: number } : never

export type PresenceActivity = WithStartedAt<PresenceActivityInput>

export type PresencePayload = {
  uid: string
  updatedAt: number
  visibleTo?: Record<string, true>
  activity?: PresenceActivity
}

/** How often the owner refreshes their presence while sharing is on. */
export const PRESENCE_HEARTBEAT_MS = 15_000

/** A record older than this is treated as offline. */
export const PRESENCE_STALE_MS = 45_000

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const optionalText = (value: unknown, max: number) => text(value, max) || undefined
const optionalPositiveInt = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.trunc(value) : undefined

function normalizeFromRecord(raw: Record<string, unknown>): PresenceActivityInput | null {
  const kind = text(raw.kind, 32)
  const id = text(raw.id, 128)
  const title = text(raw.title, 160)
  if (!id || !title) return null

  switch (kind) {
    case 'html-game': {
      const source = raw.source === 'lumin' || raw.source === 'pgcdn' ? raw.source : undefined
      return { kind: 'html-game', id, title, ...(source ? { source } : {}) }
    }
    case 'specialty-game':
      return { kind: 'specialty-game', id, title }
    case 'playable':
      return { kind: 'playable', id, title }
    case 'cloud-game': {
      const region = optionalText(raw.region, 64)
      return { kind: 'cloud-game', id, title, ...(region ? { region } : {}) }
    }
    case 'vm': {
      const role = raw.role === 'host' || raw.role === 'guest' ? raw.role : null
      if (!role) return null
      const hostHandle = optionalText(raw.hostHandle, 64)
      return { kind: 'vm', id, title, role, ...(hostHandle ? { hostHandle } : {}) }
    }
    case 'radio': {
      const artist = optionalText(raw.artist, 160)
      const song = optionalText(raw.song, 160)
      return {
        kind: 'radio',
        id,
        title,
        ...(artist ? { artist } : {}),
        ...(song ? { song } : {}),
      }
    }
    case 'music': {
      const artist = optionalText(raw.artist, 160)
      const album = optionalText(raw.album, 160)
      const source = optionalText(raw.source, 32)
      return {
        kind: 'music',
        id,
        title,
        ...(artist ? { artist } : {}),
        ...(album ? { album } : {}),
        ...(source ? { source } : {}),
      }
    }
    case 'media': {
      const mediaKind =
        raw.mediaKind === 'movie' || raw.mediaKind === 'tv' || raw.mediaKind === 'anime' ? raw.mediaKind : null
      if (!mediaKind) return null
      const season = optionalPositiveInt(raw.season)
      const episode = optionalPositiveInt(raw.episode)
      return {
        kind: 'media',
        id,
        title,
        mediaKind,
        ...(season ? { season } : {}),
        ...(episode ? { episode } : {}),
      }
    }
    default:
      return null
  }
}

export function normalizeActivityInput(
  value: PresenceActivityInput | null | undefined,
): PresenceActivityInput | null {
  if (!value || typeof value !== 'object') return null
  return normalizeFromRecord(value as Record<string, unknown>)
}

export function normalizeActivity(value: unknown): PresenceActivity | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const startedAt =
    typeof raw.startedAt === 'number' && Number.isFinite(raw.startedAt) && raw.startedAt > 0
      ? raw.startedAt
      : 0
  if (!startedAt) return null

  const input = normalizeFromRecord(raw)
  return input ? ({ ...input, startedAt } as PresenceActivity) : null
}
