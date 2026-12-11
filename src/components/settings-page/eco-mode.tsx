import { setEcoShimmer } from '@/lib/eco'
import { useEco } from '@/hooks/use-eco'
import Toggle from '@/components/settings-page/toggle'

/* Eco mode: the effects that cost power, each behind one switch. */
export default function EcoMode() {
  const eco = useEco()

  return (
    <div className="settings-page__grid">
      <section className="settings-page__row settings-page__row--wide">
        <h2 className="settings-page__row-title">welcome shimmer</h2>
        <p className="settings-page__row-desc">
          the shine that runs across the welcome text. turn it off to save power.
        </p>
        <div className="settings-page__control">
          <span className="settings-page__control-text">{eco.shimmer ? 'On' : 'Off'}</span>
          <Toggle label="Welcome text shimmer" on={eco.shimmer} onChange={setEcoShimmer} />
        </div>
      </section>
    </div>
  )
}
