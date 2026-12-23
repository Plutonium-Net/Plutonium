import { useSyncExternalStore } from 'react'
import Icon from '@/ui/icon'
import { SCHEMES, setScheme, useScheme } from '@/lib/scheme'
import { getWallpaperEngineState, subscribeWallpaperEngine } from '@/lib/wallpaper-engine'

export default function SchemePicker() {
  const active = useScheme()
  const engine = useSyncExternalStore(subscribeWallpaperEngine, getWallpaperEngineState, getWallpaperEngineState)
  const wallpaperTheme = engine.theme
  // When a Wallpaper Engine wallpaper is in use, its generated theme is the
  // active colour scheme instead of a preset.
  const wallpaperActive = Boolean(wallpaperTheme && engine.wallpaperUrl)
  const emptySwatches: [string, string, string, string, string] = ['', '', '', '', '']

  return (
    <div className="scheme-grid" role="radiogroup" aria-label="Colour scheme">
      {SCHEMES.map((scheme) => {
        const on = !wallpaperActive && scheme.id === active
        return (
          <button
            key={scheme.id}
            type="button"
            role="radio"
            aria-checked={on}
            className={`scheme-card${on ? ' is-active' : ''}`}
            onClick={() => setScheme(scheme.id)}
          >
            <span className="scheme-card__swatches">
              {scheme.swatches.map((colour, index) => (
                <span key={index} className="swatch" style={{ background: colour }} />
              ))}
            </span>
            <span className="scheme-card__name">
              {scheme.name}
              <Icon name="check_circle" fill />
            </span>
            <span className="scheme-card__sub">{scheme.sub}</span>
            {scheme.note && <span className="scheme-card__note">{scheme.note}</span>}
          </button>
        )
      })}
      <button
        type="button"
        role="radio"
        aria-checked={wallpaperActive}
        aria-disabled={!wallpaperActive}
        className={`scheme-card scheme-card--wallpaper${wallpaperActive ? ' is-active' : ' is-idle'}`}
        title={
          wallpaperActive
            ? 'Colours generated from the wallpaper set in Wallpaper Engine.'
            : 'Set a wallpaper in Wallpaper Engine to use this scheme.'
        }
        onClick={() => {
          if (wallpaperActive) return
        }}
      >
        <span className="scheme-card__swatches">
          {(wallpaperActive && wallpaperTheme ? wallpaperTheme.swatches : emptySwatches).map((colour, index) => (
            <span
              key={index}
              className={`swatch${colour ? '' : ' swatch--empty'}`}
              style={colour ? { background: colour } : undefined}
            />
          ))}
        </span>
        <span className="scheme-card__name">
          Wallpaper Engine wallpaper
          <Icon name="check_circle" fill />
        </span>
        <span className="scheme-card__sub">
          {wallpaperActive && wallpaperTheme ? wallpaperTheme.name : 'set from Wallpaper Engine'}
        </span>
      </button>
    </div>
  )
}
