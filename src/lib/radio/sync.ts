import { getDoc, isSignedIn, onAuthChange, setDoc } from '@/lib/cloud-store'
import type { RadioChannel } from './api'
import { getRadioPlayer, restoreRadio, subscribeRadioPlayer } from './player'

const DOC = 'radio_player'
const WRITE_DELAY_MS = 1200

let syncedUid: string | null | undefined
let hydrated = false
let dirty = false
let lastPushed = ''
let timer: number | null = null

function payload() {
  const player = getRadioPlayer()
  return {
    channel: player.channel,
    base: player.base,
    volume: player.volume,
    muted: player.muted,
    playing: player.state === 'playing',
  }
}

function schedulePush() {
  if (!hydrated) {
    dirty = true
    return
  }
  if (timer !== null) window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    timer = null
    void push()
  }, WRITE_DELAY_MS)
}

async function push() {
  if (!isSignedIn()) return
  const next = payload()
  const hash = JSON.stringify(next)
  if (hash === lastPushed) return
  lastPushed = hash
  try {
    await setDoc(DOC, { ...next, lastSync: new Date() })
  } catch (err) {
    console.warn('[radio] Cloud push failed:', err)
  }
}

function channelFrom(raw: unknown): RadioChannel | null {
  if (!raw || typeof raw !== 'object') return null
  const channel = raw as Partial<RadioChannel>
  if (typeof channel.id !== 'string' || !channel.id) return null
  if (typeof channel.streamUrl !== 'string' || !channel.streamUrl) return null

  return {
    id: channel.id,
    name: typeof channel.name === 'string' ? channel.name : channel.id,
    provider: typeof channel.provider === 'string' ? channel.provider : '',
    providerLabel: typeof channel.providerLabel === 'string' ? channel.providerLabel : '',
    genre: typeof channel.genre === 'string' ? channel.genre : '',
    tags: Array.isArray(channel.tags) ? channel.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    codec: typeof channel.codec === 'string' ? channel.codec : null,
    bitrate: typeof channel.bitrate === 'number' ? channel.bitrate : null,
    healthy: channel.healthy !== false,
    image: typeof channel.image === 'string' ? channel.image : null,
    streamUrl: channel.streamUrl,
    eventsUrl: typeof channel.eventsUrl === 'string' ? channel.eventsUrl : '',
    nowPlayingUrl: typeof channel.nowPlayingUrl === 'string' ? channel.nowPlayingUrl : '',
  }
}

async function hydrate() {
  try {
    const doc = await getDoc(DOC)
    const local = getRadioPlayer()
    if (doc && !local.channel) {
      const base = typeof doc.base === 'string' ? doc.base : ''
      const channel = channelFrom(doc.channel)
      const volume = typeof doc.volume === 'number' ? doc.volume : local.volume
      const muted = doc.muted === true
      restoreRadio({ channel, base, playing: doc.playing === true, volume, muted })
      lastPushed = JSON.stringify(payload())
    }
  } catch (err) {
    console.warn('[radio] Cloud pull failed:', err)
  }

  hydrated = true
  if (dirty) {
    dirty = false
    schedulePush()
  }
}

onAuthChange((user) => {
  const uid = user?.uid ?? null
  if (uid === syncedUid) return
  syncedUid = uid
  dirty = false
  lastPushed = ''
  hydrated = uid === null
  if (uid) void hydrate()
})

subscribeRadioPlayer(() => schedulePush())
