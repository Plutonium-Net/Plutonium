import { useEffect, useState } from 'react'
import Icon from '@/ui/icon'
import { useNet } from '@/hooks/use-net'
import { useMusicServer } from '@/features/hooks/use-music-server'
import { useBookServer } from '@/features/hooks/use-book-server'
import {
  MUSIC_SERVERS,
  autoSelectMusicServer,
  probeMusicServers,
  setMusicServerPreference,
  type MusicServerPing,
} from '@/features/lib/music/api'
import {
  BOOK_SERVERS,
  autoSelectBooksServer,
  probeBooksServers,
  setBooksServerPreference,
  type BookServerPing,
} from '@/features/lib/books/api'
import { ENGINES, familyFor, type EngineId } from '@/lib/net/engines'
import { serversFor, type RegionFamily } from '@/lib/net/regions'

const STATUS_TEXT: Record<string, string> = {
  idle: 'No session yet. It starts on the first proxied tab.',
  connecting: 'Connecting…',
  ok: 'Connected.',
  error: 'Could not connect.',
}

function StatusLine({ status, error }: { status: string; error: string | null }) {
  return (
    <div className="status-line">
      <span className="status-dot" data-status={status} />
      <span>{error || STATUS_TEXT[status] || status}</span>
    </div>
  )
}

const MUSIC_LOGO: Record<string, { location: string; flag: string }> = {
  'us-east-1': { location: 'Virginia, USA', flag: '/img/flags/us.png' },
  'us-east-2': { location: 'Ohio, USA', flag: '/img/flags/us.png' },
  'us-west': { location: 'Oregon, USA', flag: '/img/flags/us.png' },
  europe: { location: 'Frankfurt, Germany', flag: '/img/flags/eu.png' },
  asia: { location: 'Singapore', flag: '/img/flags/sg.png' },
}

const BOOK_LOGO = MUSIC_LOGO

function LiteratureServersCard() {
  const server = useBookServer()
  const [pings, setPings] = useState<Record<string, BookServerPing>>({})
  const [probing, setProbing] = useState(false)

  useEffect(() => {
    void autoSelectBooksServer()
  }, [])

  const runProbe = async () => {
    setProbing(true)
    try {
      setPings(await probeBooksServers())
    } finally {
      setProbing(false)
    }
  }

  const active = BOOK_SERVERS.find((item) => item.id === server.id)

  return (
    <section className="settings-card glass">
      <h2 className="settings-card__title">Literature servers</h2>
      <p className="settings-card__desc">
        The BAPI server that serves books and manga. Auto probes all five and keeps the fastest reachable one.
      </p>
      <div className="region-grid">
        <button
          type="button"
          className={`region-card${server.preference === 'auto' ? ' is-active' : ''}`}
          onClick={() => setBooksServerPreference('auto')}
        >
          <img src="/img/flags/cf.png" alt="" draggable={false} />
          <span style={{ minWidth: 0 }}>
            <span className="region-card__name" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              Auto
            </span>
            <span className="region-card__loc" style={{ display: 'block' }}>
              Fastest now: {active?.label ?? 'US East 1'}
            </span>
          </span>
          <Icon name="check_circle" fill className="region-card__check" />
        </button>
        {BOOK_SERVERS.map((item) => {
          const on = server.preference === item.id
          const meta = BOOK_LOGO[item.id]
          const ping = pings[item.id]
          return (
            <button
              key={item.id}
              type="button"
              className={`region-card${on ? ' is-active' : ''}`}
              onClick={() => setBooksServerPreference(item.id)}
            >
              <img src={meta?.flag ?? '/img/flags/cf.png'} alt="" draggable={false} />
              <span style={{ minWidth: 0 }}>
                <span className="region-card__name" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {item.label}
                  {server.id === item.id && <span className="chip chip--primary" style={{ height: 19, padding: '0 7px', fontSize: 10 }}>live</span>}
                </span>
                <span className="region-card__loc" style={{ display: 'block' }}>
                  {meta?.location ?? item.base}
                  {ping ? (ping.ok && ping.latency !== null ? ` · ${ping.latency} ms` : ' · down') : ''}
                </span>
              </span>
              <Icon name="check_circle" fill className="region-card__check" />
            </button>
          )
        })}
      </div>
      <div className="auth-row" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn--outlined" onClick={() => void runProbe()} disabled={probing}>
          <Icon name="speed" />
          {probing ? 'Probing…' : 'Probe latency'}
        </button>
      </div>
    </section>
  )
}

function MusicServersCard() {
  const server = useMusicServer()
  const [pings, setPings] = useState<Record<string, MusicServerPing>>({})
  const [probing, setProbing] = useState(false)

  useEffect(() => {
    void autoSelectMusicServer()
  }, [])

  const runProbe = async () => {
    setProbing(true)
    try {
      setPings(await probeMusicServers())
    } finally {
      setProbing(false)
    }
  }

  const active = MUSIC_SERVERS.find((item) => item.id === server.id)

  return (
    <section className="settings-card glass">
      <h2 className="settings-card__title">Music servers</h2>
      <p className="settings-card__desc">
        The MAPI server that streams music. Auto probes all five and keeps the fastest reachable one.
      </p>
      <div className="region-grid">
        <button
          type="button"
          className={`region-card${server.preference === 'auto' ? ' is-active' : ''}`}
          onClick={() => setMusicServerPreference('auto')}
        >
          <img src="/img/flags/cf.png" alt="" draggable={false} />
          <span style={{ minWidth: 0 }}>
            <span className="region-card__name" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              Auto
            </span>
            <span className="region-card__loc" style={{ display: 'block' }}>
              Fastest now: {active?.label ?? 'US East 1'}
            </span>
          </span>
          <Icon name="check_circle" fill className="region-card__check" />
        </button>
        {MUSIC_SERVERS.map((item) => {
          const on = server.preference === item.id
          const meta = MUSIC_LOGO[item.id]
          const ping = pings[item.id]
          return (
            <button
              key={item.id}
              type="button"
              className={`region-card${on ? ' is-active' : ''}`}
              onClick={() => setMusicServerPreference(item.id)}
            >
              <img src={meta?.flag ?? '/img/flags/cf.png'} alt="" draggable={false} />
              <span style={{ minWidth: 0 }}>
                <span className="region-card__name" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {item.label}
                  {server.id === item.id && <span className="chip chip--primary" style={{ height: 19, padding: '0 7px', fontSize: 10 }}>live</span>}
                </span>
                <span className="region-card__loc" style={{ display: 'block' }}>
                  {meta?.location ?? item.base}
                  {ping ? (ping.ok && ping.latency !== null ? ` · ${ping.latency} ms` : ' · down') : ''}
                </span>
              </span>
              <Icon name="check_circle" fill className="region-card__check" />
            </button>
          )
        })}
      </div>
      <div className="auth-row" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn--outlined" onClick={() => void runProbe()} disabled={probing}>
          <Icon name="speed" />
          {probing ? 'Probing…' : 'Probe latency'}
        </button>
      </div>
    </section>
  )
}

export function GlobalServersSection() {
  const net = useNet()
  const family = familyFor(net.engine)
  const engine = ENGINES.find((option) => option.id === net.engine)

  if (!family) {
    return (
      <>
        <div className="settings__header">
          <h1>Global server config</h1>
          <p>Relay regions for the current proxy engine.</p>
        </div>
        <section className="settings-card glass">
          <h2 className="settings-card__title">No relay family</h2>
          <p className="settings-card__desc" style={{ marginBottom: 0 }}>
            {engine?.label ?? 'This engine'} opens remote sessions and does not use Wisp relays or Compaxy servers.
          </p>
        </section>
        <MusicServersCard />
        <LiteratureServersCard />
      </>
    )
  }

  const servers = serversFor(family)
  const active = net.regions[family]
  const pings = net.pings[family]

  return (
    <>
      <div className="settings__header">
        <h1>Global server config</h1>
        <p>Pick the relay region for {engine?.label ?? net.engine}. Leave it alone and the fastest reachable one wins.</p>
      </div>
      <section className="settings-card glass">
        <h2 className="settings-card__title">{family === 'wisp' ? 'Wisp relays' : 'Compaxy servers'}</h2>
        <p className="settings-card__desc">
          A region you pick is tried first. If it is down, the next reachable region takes over.
        </p>
        <div className="region-grid">
          {servers.map((server) => {
            const on = server.id === active
            const ping = pings?.[server.id]
            return (
              <button
                key={server.id}
                type="button"
                className={`region-card${on ? ' is-active' : ''}`}
                onClick={() => void net.setRegion(family as RegionFamily, server.id)}
              >
                <img src={server.flag} alt="" draggable={false} />
                <span style={{ minWidth: 0 }}>
                  <span className="region-card__name" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {server.label}
                    {server.recommended && <span className="chip chip--primary" style={{ height: 19, padding: '0 7px', fontSize: 10 }}>best</span>}
                  </span>
                  <span className="region-card__loc" style={{ display: 'block' }}>
                    {server.location}
                    {ping?.ok && ping.latency !== null ? ` · ${ping.latency} ms` : ''}
                  </span>
                </span>
                <Icon name="check_circle" fill className="region-card__check" />
              </button>
            )
          })}
        </div>
        <StatusLine status={net.status} error={net.error} />
        <div className="auth-row" style={{ marginTop: 12 }}>
          <button type="button" className="btn btn--outlined" onClick={() => void net.probeRegions(family as RegionFamily)}>
            <Icon name="speed" />
            Probe latency
          </button>
        </div>
      </section>
      <MusicServersCard />
      <LiteratureServersCard />
    </>
  )
}

export function ProxyEngineSection() {
  const net = useNet()

  return (
    <>
      <div className="settings__header">
        <h1>Proxy engine</h1>
        <p>The engine that opens web pages in a tab.</p>
      </div>
      <section className="settings-card glass">
        <h2 className="settings-card__title">Engine</h2>
        <p className="settings-card__desc">Switching engines reconnects on the next proxied tab. Chrome extensions run on Scramjet V2 only.</p>
        <div className="engine-grid" role="radiogroup" aria-label="Proxy engine">
          {ENGINES.map((option) => {
            const on = option.id === net.engine
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={on}
                className={`engine-card${on ? ' is-active' : ''}`}
                onClick={() => void net.setEngine(option.id as EngineId)}
              >
                <img src={option.logo} alt="" draggable={false} />
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span className="engine-card__name" style={{ display: 'block' }}>
                    {option.label}
                  </span>
                  <span className="engine-card__hint">{option.hint}</span>
                </span>
                {on && <Icon name="check_circle" fill style={{ color: 'var(--primary)', fontSize: 19 }} />}
              </button>
            )
          })}
        </div>
        <StatusLine status={net.status} error={net.error} />
      </section>
    </>
  )
}
