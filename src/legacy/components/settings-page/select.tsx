import { useEffect, useRef, useState } from 'react'

export type SelectOption = {
  id: string
  label: string
  note?: string
  icon: string
}

/* The settings dropdown: a control, then its own list. `flag` sizes the icon as
   a wide flag; otherwise it is treated as a square icon. */
export default function SettingsSelect({
  value,
  options,
  onChange,
  label,
  flag = true,
}: {
  value: string
  options: SelectOption[]
  onChange: (id: string) => void
  label: string
  flag?: boolean
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const current = options.find((option) => option.id === value) ?? options[0]
  const iconClass = `settings-page__select-icon${flag ? ' is-flag' : ''}`

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div className="settings-page__dropdown" ref={wrapRef}>
      <button
        type="button"
        className={`settings-page__control settings-page__control--select${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((next) => !next)}
      >
        <img className={iconClass} src={current.icon} alt="" draggable={false} />
        <span className="settings-page__select-value">{current.label}</span>
        {current.note && <span className="settings-page__select-loc">{current.note}</span>}
        <svg className="settings-page__select-chevron" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="settings-page__menu" role="listbox" aria-label={label}>
          {options.map((option) => {
            const on = option.id === value
            return (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={on}
                className={`settings-page__option${on ? ' is-on' : ''}`}
                onClick={() => {
                  onChange(option.id)
                  setOpen(false)
                }}
              >
                <img className={iconClass} src={option.icon} alt="" draggable={false} />
                <span className="settings-page__option-label">{option.label}</span>
                {option.note && <span className="settings-page__option-loc">{option.note}</span>}
                {on && (
                  <svg className="settings-page__option-check" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m5 12.5 4.5 4.5L19 7" />
                  </svg>
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
