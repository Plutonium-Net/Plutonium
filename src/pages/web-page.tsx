import { useEffect, useRef, useState, type FormEvent } from 'react'
import Icon from '@/ui/icon'

/* Browser start page: a centered search and address bar for a web tab that
   has no page yet. A query goes to the web, an address opens the site. */
export default function WebPage({ onNavigate }: { onNavigate: (value: string) => void }) {
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = value.trim()
    if (next) onNavigate(next)
  }

  return (
    <div className="webstart">
      <div className="webstart__mark" aria-hidden="true">
        <Icon name="travel_explore" />
      </div>
      <h1>Search or go to a site</h1>
      <form className="webstart__bar" onSubmit={submit}>
        <Icon name="search" />
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Search the web or type an address"
          aria-label="Search the web or type an address"
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
        />
        <button type="submit" className="webstart__go" aria-label="Go" title="Go">
          <Icon name="arrow_forward" />
        </button>
      </form>
    </div>
  )
}
