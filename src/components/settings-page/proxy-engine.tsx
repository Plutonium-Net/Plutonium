import { useNet } from '@/hooks/use-net'
import { ENGINES } from '@/lib/net/engines'

/* The proxy engine picker: one switch with every engine, the open one lit. */
export default function ProxyEngine() {
  const { engine, setEngine, status } = useNet()

  return (
    <div className="settings-page__account">
      <div className="settings-page__grid">
        <section className="settings-page__row settings-page__row--wide">
          <h2 className="settings-page__row-title">proxy engine</h2>
          <p className="settings-page__row-desc">the engine that opens proxied pages in a tab.</p>
          <div className="settings-page__switch" role="radiogroup" aria-label="Proxy engine">
            {ENGINES.map((option) => {
              const on = option.id === engine
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={`settings-page__segment${on ? ' is-on' : ''}`}
                  onClick={() => setEngine(option.id)}
                >
                  <img className="settings-page__segment-logo" src={option.logo} alt="" draggable={false} />
                  <span className="settings-page__segment-text">{option.label}</span>
                </button>
              )
            })}
          </div>
          <p className="settings-page__row-desc">
            {status === 'connecting'
              ? 'connecting…'
              : status === 'ok'
                ? 'connected.'
                : status === 'error'
                  ? 'could not connect.'
                  : 'picked engine loads on the next proxied tab.'}
          </p>
        </section>
      </div>
    </div>
  )
}
