import Icon from '@/ui/icon'
import { useNet } from '@/hooks/use-net'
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
