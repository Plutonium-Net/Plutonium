import { useEffect, useState, type FormEvent } from 'react'
import Icon from '@/ui/icon'

export default function AddressBar({
  url,
  canBack,
  canForward,
  onBack,
  onForward,
  onReload,
  onNavigate,
  placeholder,
}: {
  url: string
  canBack: boolean
  canForward: boolean
  onBack: () => void
  onForward: () => void
  onReload: () => void
  onNavigate: (value: string) => void
  placeholder?: string
}) {
  const [value, setValue] = useState(url)

  useEffect(() => {
    setValue(url)
  }, [url])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = value.trim()
    if (next) onNavigate(next)
  }

  return (
    <form className="addressbar glass" onSubmit={submit}>
      <button type="button" className="icon-btn" onClick={onBack} disabled={!canBack} aria-label="Back" title="Back">
        <Icon name="arrow_back" />
      </button>
      <button type="button" className="icon-btn" onClick={onForward} disabled={!canForward} aria-label="Forward" title="Forward">
        <Icon name="arrow_forward" />
      </button>
      <button type="button" className="icon-btn" onClick={onReload} aria-label="Reload" title="Reload">
        <Icon name="refresh" />
      </button>
      <span className="addressbar__lock">
        <Icon name="lock" />
      </span>
      <input
        type="text"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        aria-label="Address"
      />
      <button type="submit" className="icon-btn" aria-label="Go" title="Go">
        <Icon name="arrow_forward" />
      </button>
    </form>
  )
}
