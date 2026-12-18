import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import HomeGreeting from '@/components/home-greeting/home-greeting'
import HomeSocials from '@/components/home-socials/home-socials'
import SearchSuggest from '@/components/search-suggest/search-suggest'
import { useHistory } from '@/hooks/use-history'
import { useSeasonalThemeId } from '@/hooks/use-seasonal-theme'
import SearchDecor from './search-decor'
import { buildGroups, detectUrl, fetchSuggestions, suggestionRows } from '@/lib/search/smart-search'
import type { CommandResults, SmartGroup, SmartRow } from '@/lib/search/smart-search'
import { commandNeedsFetch, fetchCommandGroups } from '@/lib/search/smart-commands'
import './search-bar.css'

export default function SearchBar({
  onNavigate,
  onActiveChange,
  onOpenSettings,
  focusRequest = false,
  onFocusRequest,
}: {
  onNavigate: (input: string, origin?: DOMRect) => boolean | Promise<boolean>
  onActiveChange?: (active: boolean) => void
  onOpenSettings?: () => void
  focusRequest?: boolean
  onFocusRequest?: () => void
}) {
  const history = useHistory()
  const seasonTheme = useSeasonalThemeId()
  const barRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [open, setOpen] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [commandResults, setCommandResults] = useState<CommandResults | null>(null)

  const trimmed = value.trim()
  const slashQuery = trimmed.startsWith('/') ? trimmed : ''
  const needsCommandFetch = slashQuery ? commandNeedsFetch(slashQuery) : false

  const groups = useMemo<SmartGroup[]>(() => {
    const base = buildGroups(value, history, commandResults)
    if (slashQuery) return base
    const rows = suggestionRows(value, suggestions)
    if (!rows.length) return base
    const next = [...base]
    const webAt = next.findIndex(
      (group) => group.title === '' && group.rows.some((row) => row.id === 'web-search'),
    )
    const at = webAt === -1 ? next.length : webAt
    next.splice(at, 0, { title: 'Suggestions', rows })
    return next
  }, [value, history, suggestions, commandResults, slashQuery])

  const rows = useMemo(() => groups.flatMap((group) => group.rows), [groups])
  const activeIndex = useMemo(() => {
    if (!activeId) return 0
    const index = rows.findIndex((row) => row.id === activeId)
    return index === -1 ? 0 : index
  }, [rows, activeId])

  useEffect(() => {
    setActiveId(null)
  }, [value])

  useEffect(() => {
    const query = value.trim()
    if (!open || !query || query.startsWith('/') || detectUrl(query)) {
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
    if (!open || !slashQuery || !needsCommandFetch) {
      setCommandResults(null)
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void fetchCommandGroups(slashQuery, controller.signal)
        .then((next) => {
          if (!controller.signal.aborted) setCommandResults({ query: slashQuery, groups: next })
        })
        .catch(() => {
          if (!controller.signal.aborted) setCommandResults({ query: slashQuery, groups: [] })
        })
    }, 180)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [slashQuery, needsCommandFetch, open])

  useEffect(() => {
    if (!focusRequest) return
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
      setOpen(true)
      onActiveChange?.(true)
      onFocusRequest?.()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [focusRequest, onFocusRequest, onActiveChange])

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
      setActiveId(null)
      inputRef.current?.focus()
      return
    }
    if (row.run) {
      try {
        const accepted = await row.run()
        if (accepted === false) return
        closeList()
        setValue('')
        inputRef.current?.blur()
        onActiveChange?.(false)
      } catch (error) {
        console.warn('[smart-search] action failed:', error)
      }
      return
    }
    if (!row.navigate) return
    const origin = source?.getBoundingClientRect() ?? pillRect()
    closeList()
    if (await onNavigate(row.navigate, origin)) setValue('')
  }

  function move(step: number) {
    if (!rows.length) return
    const next = (activeIndex + step + rows.length) % rows.length
    setActiveId(rows[next].id)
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
      if (!value.trim() && !activeId) return
      event.preventDefault()
      const row = rows[activeIndex]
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

      <SearchDecor theme={seasonTheme} />

      {open && rows.length > 0 && (
        <SearchSuggest
          groups={groups}
          activeIndex={activeIndex}
          onHover={setActiveId}
          onPick={(row, source) => void pick(row, source)}
        />
      )}
    </div>
  )
}
