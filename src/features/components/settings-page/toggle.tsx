/* The on and off switch used by the settings rows. */
export default function Toggle({
  on,
  onChange,
  label,
  disabled = false,
}: {
  on: boolean
  onChange: (value: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={`settings-page__toggle${on ? ' is-on' : ''}`}
      onClick={() => onChange(!on)}
    >
      <span className="settings-page__toggle-knob" />
    </button>
  )
}
