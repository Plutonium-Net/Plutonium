import Icon from '@/ui/icon'
import { SCHEMES, setScheme, useScheme } from '@/lib/scheme'

export default function SchemePicker() {
  const active = useScheme()

  return (
    <div className="scheme-grid" role="radiogroup" aria-label="Colour scheme">
      {SCHEMES.map((scheme) => {
        const on = scheme.id === active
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
    </div>
  )
}
