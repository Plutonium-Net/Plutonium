import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import HomeGreeting from '@/components/home-greeting/home-greeting'
import HomeSocials from '@/components/home-socials/home-socials'
import SearchSuggest from '@/components/search-suggest/search-suggest'
import { useHistory } from '@/hooks/use-history'
import { buildGroups, fetchSuggestions, suggestionRows } from '@/lib/search/smart-search'
import type { SmartGroup, SmartRow } from '@/lib/search/smart-search'
import './search-bar.css'

export default function SearchBar({
  onNavigate,
  onActiveChange,
  onOpenSettings,
}: {
  onNavigate: (input: string, origin?: DOMRect) => boolean | Promise<boolean>
  onActiveChange?: (active: boolean) => void
  onOpenSettings?: () => void
}) {
  const history = useHistory()
  const barRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [suggestions, setSuggestions] = useState<string[]>([])

  const groups = useMemo<SmartGroup[]>(() => {
    const base = buildGroups(value, history)
    const rows = suggestionRows(value, suggestions)
    if (!rows.length) return base
    const next = [...base]
    const after = next.findIndex((group) => group.title === 'Apps')
    next.splice(after === -1 ? 0 : after + 1, 0, { title: 'Suggestions', rows })
    return next
  }, [value, history, suggestions])

  const rows = useMemo(() => groups.flatMap((group) => group.rows), [groups])

  useEffect(() => {
    const query = value.trim()
    if (!open || !query || query.startsWith('/')) {
      setSuggestions([])
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void fetchSuggestions(query, controller.signal).then((list) => {
        if (!controller.signal.aborted) setSuggestions(list)
      })
    }, 120)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [value, open])

  useEffect(() => {
    setActive(value.trim() && rows.length ? rows.length - 1 : 0)
  }, [rows, value])

  function openList() {
    setOpen(true)
    onActiveChange?.(true)
  }

  function closeList() {
    setOpen(false)
  }

  function pillRect() {
    const pill = barRef.current?.querySelector('.search-bar-field') ?? barRef.current
    return pill?.getBoundingClientRect()
  }

  async function pick(row: SmartRow, source?: HTMLElement) {
    if (row.complete !== undefined) {
      setValue(row.complete)
      inputRef.current?.focus()
      return
    }
    if (!row.navigate) return
    const origin = source?.getBoundingClientRect() ?? pillRect()
    closeList()
    if (await onNavigate(row.navigate, origin)) setValue('')
  }

  function move(step: number) {
    if (!rows.length) return
    setActive((index) => (index + step + rows.length) % rows.length)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      if (!open) return
      event.preventDefault()
      closeList()
      return
    }
    if (!open || !rows.length) return

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      move(1)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      move(-1)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const row = rows[active]
      if (row) void pick(row)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const query = value.trim()
    if (!query) return
    if (await onNavigate(query, pillRect())) setValue('')
  }

  return (
    <div className="search-bar" ref={barRef}>
      <HomeGreeting />
      <HomeSocials onOpenSettings={onOpenSettings} />
      <div className="search-bar-field">
        <form className="search-bar-inner" onSubmit={handleSubmit}>
          <svg className="search-bar-icon" viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <line
              x1="13.4"
              y1="13.4"
              x2="17.5"
              y2="17.5"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
          <input
            ref={inputRef}
            className="search-bar-input"
            type="text"
            name="plu-newtab-query"
            aria-label="Search"
            placeholder="Search the web, enter a url, or use / commands."
            aria-autocomplete="list"
            aria-expanded={open}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            value={value}
            onChange={(event) => {
              setValue(event.target.value)
              setOpen(true)
            }}
            onFocus={openList}
            onBlur={() => {
              onActiveChange?.(false)
              closeList()
            }}
            onKeyDown={handleKeyDown}
          />
        </form>
      </div>

      {open && rows.length > 0 && (
        <SearchSuggest
          groups={groups}
          activeIndex={active}
          onHover={setActive}
          onPick={(row, source) => void pick(row, source)}
        />
      )}
    </div>
  )
}
