import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import Icon from '@/ui/icon'
import WidgetBoard from '@/widgets/widget-board'
import { SIZE_LABEL, WIDGETS, type WidgetSize } from '@/lib/widgets'
import { getScheme, SCHEMES, setScheme } from '@/lib/scheme'
import '../index.css'

type SizeOption = 'default' | WidgetSize

const SIZE_OPTIONS: { id: SizeOption; label: string }[] = [
  { id: 'default', label: 'Default' },
  { id: 'sm', label: SIZE_LABEL.sm },
  { id: 'md', label: SIZE_LABEL.md },
  { id: 'lg', label: SIZE_LABEL.lg },
]

/* Test bench: every widget at once, regardless of which ones the home screen
   has turned on. The manage buttons on each card are hidden here. */
function WidgetTestBench() {
  const [size, setSize] = useState<SizeOption>('default')
  const [scheme, setSchemeState] = useState(getScheme())
  const [notice, setNotice] = useState('')

  function open(path: string) {
    if (path.startsWith('pluto://')) {
      setNotice(`Would open ${path}`)
      window.setTimeout(() => setNotice(''), 2200)
      return
    }
    window.open(path, '_blank', 'noopener')
  }

  function openLauncher() {
    setNotice('Would open the launcher')
    window.setTimeout(() => setNotice(''), 2200)
  }

  return (
    <div className="widget-test">
      <header className="widget-test__bar">
        <span className="widget-test__brand">
          <Icon name="widgets" />
          Widget test bench
          <span className="chip">{WIDGETS.length} widgets</span>
        </span>
        <div className="widget-test__group" role="group" aria-label="Widget size">
          {SIZE_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`wchip${size === option.id ? ' is-selected' : ''}`}
              aria-pressed={size === option.id}
              onClick={() => setSize(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="widget-test__group" role="group" aria-label="Colour scheme">
          {SCHEMES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`wchip${scheme === item.id ? ' is-selected' : ''}`}
              aria-pressed={scheme === item.id}
              onClick={() => {
                setScheme(item.id)
                setSchemeState(item.id)
              }}
            >
              {item.name}
            </button>
          ))}
        </div>
      </header>

      <div className="home home--widgets widget-test__stage">
        <WidgetBoard
          fitScreen={false}
          placements={WIDGETS.map((widget) => ({
            id: widget.id,
            size: size === 'default' ? widget.defaultSize : size,
            x: 0,
            y: 0,
          }))}
          onNavigate={open}
          onOpenLauncher={openLauncher}
        />
      </div>

      {notice && (
        <div className="widget-test__notice" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WidgetTestBench />
  </StrictMode>,
)
