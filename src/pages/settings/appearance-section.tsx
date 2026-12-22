import SchemePicker from '@/ui/scheme-picker'
import Switch from '@/ui/switch'
import { schemeById, useScheme } from '@/lib/scheme'
import { setUiPref, useUiPrefs } from '@/lib/ui-prefs'

export default function AppearanceSection() {
  const prefs = useUiPrefs()
  const scheme = schemeById(useScheme())

  return (
    <>
      <div className="settings__header">
        <h1>Appearance</h1>
        <p>Preset colour schemes and the effects that shape the Caelestia look.</p>
      </div>

      <section className="settings-card glass">
        <h2 className="settings-card__title">Colour scheme</h2>
        <p className="settings-card__desc">
          {scheme.name} is active. The scheme sets every surface, text colour, accent and the wallpaper tint behind
          the shell.
        </p>
        <SchemePicker />
      </section>

      <section className="settings-card glass">
        <h2 className="settings-card__title">Effects</h2>
        <div className="setting-row">
          <div>
            <div className="setting-row__title">Blur and transparency</div>
            <div className="setting-row__desc">
              Floating bars, cards, the launcher and the dashboard blur the wallpaper behind them.
            </div>
          </div>
          <div className="setting-row__control">
            <span className="setting-row__value">{prefs.blur && !prefs.eco ? 'On' : 'Off'}</span>
            <Switch label="Blur and transparency" checked={prefs.blur && !prefs.eco} onChange={(next) => setUiPref('blur', next)} />
          </div>
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-row__title">UI animations</div>
            <div className="setting-row__desc">Page transitions, panel morphs and hover lifts.</div>
          </div>
          <div className="setting-row__control">
            <span className="setting-row__value">{prefs.motion ? 'On' : 'Off'}</span>
            <Switch label="UI animations" checked={prefs.motion} onChange={(next) => setUiPref('motion', next)} />
          </div>
        </div>
      </section>
    </>
  )
}
