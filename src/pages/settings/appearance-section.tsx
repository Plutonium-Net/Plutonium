import { useSyncExternalStore } from 'react'
import Icon from '@/ui/icon'
import SchemePicker from '@/ui/scheme-picker'
import Switch from '@/ui/switch'
import { schemeById, useScheme } from '@/lib/scheme'
import { setUiPref, useUiPrefs } from '@/lib/ui-prefs'
import { pushToast } from '@/lib/toast'
import { clearCurrentWallpaper, getWallpaperEngineState, subscribeWallpaperEngine } from '@/lib/wallpaper-engine'

export default function AppearanceSection() {
  const prefs = useUiPrefs()
  const scheme = schemeById(useScheme())
  const engine = useSyncExternalStore(subscribeWallpaperEngine, getWallpaperEngineState, getWallpaperEngineState)
  const wallpaperTheme = engine.wallpaperUrl ? engine.theme : null

  return (
    <>
      <div className="settings__header">
        <h1>Appearance</h1>
        <p>Preset colour schemes and the effects that shape the Caelestia look.</p>
      </div>

      <section className="settings-card glass">
        <div className="settings-card__head">
          <h2 className="settings-card__title">Colour scheme</h2>
          <button
            type="button"
            className="btn btn--outlined settings-card__action"
            disabled={!wallpaperTheme}
            title="Disable the Wallpaper Engine wallpaper and use the selected theme"
            onClick={() => {
              void clearCurrentWallpaper()
              pushToast(`Wallpaper Engine wallpaper disabled. Using the ${scheme.name} theme.`, 'palette')
            }}
          >
            <Icon name="palette" />
            Use theme
          </button>
        </div>
        <p className="settings-card__desc">
          {wallpaperTheme
            ? `Wallpaper Engine wallpaper (${wallpaperTheme.name}) is active. Its colours set every surface, text colour, accent and the wallpaper tint behind the shell.`
            : `${scheme.name} is active. The scheme sets every surface, text colour, accent and the wallpaper tint behind the shell.`}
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
        <div className="setting-row">
          <div>
            <div className="setting-row__title">Custom cursor</div>
            <div className="setting-row__desc">
              A theme-coloured arrow pointer. It turns off in games, video players and VM sessions.
            </div>
          </div>
          <div className="setting-row__control">
            <span className="setting-row__value">{prefs.customCursor ? 'On' : 'Off'}</span>
            <Switch
              label="Custom cursor"
              checked={prefs.customCursor}
              onChange={(next) => setUiPref('customCursor', next)}
            />
          </div>
        </div>
      </section>
    </>
  )
}
