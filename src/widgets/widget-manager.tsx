import Icon from '@/ui/icon'
import Switch from '@/ui/switch'
import {
  SIZE_LABEL,
  WIDGETS,
  clearWidgets,
  setWidgetSize,
  toggleWidget,
  useWidgets,
  type WidgetSize,
} from '@/lib/widgets'

const SIZES: { id: WidgetSize; label: string }[] = [
  { id: 'sm', label: SIZE_LABEL.sm },
  { id: 'md', label: SIZE_LABEL.md },
  { id: 'lg', label: SIZE_LABEL.lg },
]

export default function WidgetManager({ onClose }: { onClose: () => void }) {
  const { placements } = useWidgets()
  const active = new Map(placements.map((item) => [item.id, item.size]))

  return (
    <div className="wmanager">
      <header className="wmanager__head">
        <div>
          <h2 className="wmanager__title">Widgets</h2>
          <p className="wmanager__sub">Pick what shows on your home screen.</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close widget manager" title="Close">
          <Icon name="close" />
        </button>
      </header>

      <div className="wmanager__bar">
        <span className="chip chip--primary">
          {placements.length} of {WIDGETS.length} active
        </span>
        <button
          type="button"
          className="btn btn--text wmanager__clear"
          onClick={clearWidgets}
          disabled={!placements.length}
        >
          Clear all
        </button>
      </div>

      <div className="wmanager__list">
        {WIDGETS.map((widget) => {
          const size = active.get(widget.id)
          const on = size !== undefined
          return (
            <div key={widget.id} className={`wmanager__item${on ? ' is-on' : ''}`}>
              <div className="wmanager__row">
                <span className="wmanager__icon">
                  <Icon name={widget.icon} />
                </span>
                <span className="wmanager__text">
                  <span className="wmanager__name">{widget.name}</span>
                  <span className="wmanager__desc">{widget.description}</span>
                </span>
                <Switch checked={on} onChange={(next) => toggleWidget(widget.id, next)} label={`Show ${widget.name}`} />
              </div>
              {on && (
                <div className="wmanager__sizes" role="group" aria-label={`${widget.name} size`}>
                  {SIZES.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`wchip${size === item.id ? ' is-selected' : ''}`}
                      aria-pressed={size === item.id}
                      onClick={() => setWidgetSize(widget.id, item.id)}
                    >
                      {size === item.id && <Icon name="check" />}
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
