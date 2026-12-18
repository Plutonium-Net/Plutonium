import { useEffect, useState } from 'react'
import type { SmartGroup, SmartRow } from '@/lib/search/smart-search'
import './search-suggest.css'

type Props = {
  groups: SmartGroup[]
  activeIndex: number
  onHover: (rowId: string) => void
  onPick: (row: SmartRow, source?: HTMLElement) => void
}

export default function SearchSuggest({ groups, activeIndex, onHover, onPick }: Props) {
  let index = -1

  return (
    <div className="search-suggest" role="listbox" aria-label="Search suggestions">
      {groups.map((group, groupIndex) => (
        <div className="search-suggest__group" key={`${group.title}-${groupIndex}`} role="group">
          {group.title ? (
            <div className="search-suggest__header" style={{ animationDelay: `${Math.max(index, 0) * 22}ms` }}>
              {group.title}
            </div>
          ) : null}
          {group.rows.map((row) => {
            index += 1
            const at = index
            return (
              <button
                key={row.id}
                type="button"
                role="option"
                aria-selected={at === activeIndex}
                className={`search-suggest__row${at === activeIndex ? ' is-active' : ''}`}
                style={{ animationDelay: `${at * 22}ms` }}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => onHover(row.id)}
                onClick={(event) => onPick(row, event.currentTarget)}
              >
                <RowMedia row={row} />
                <span className="search-suggest__copy">
                  <span className="search-suggest__label">{row.label}</span>
                  {row.sub ? <span className="search-suggest__sub">{row.sub}</span> : null}
                </span>
                <svg className="search-suggest__enter" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 12h13" />
                  <path d="m12.5 5.5 6.5 6.5-6.5 6.5" />
                </svg>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

const ICONS: Record<string, string[]> = {
  search: ['M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Z', 'm16 16 4.5 4.5'],
  trend: ['m3.5 16.5 6-6 4 4 7-7', 'M14 7.5h6.5V14'],
  clock: ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z', 'M12 7.5v5l3 2'],
  app: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h6v6h-6z'],
  command: ['M4.5 5h15a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z', 'm7.5 10 2 2-2 2', 'M12.8 14h3.7'],
  link: ['M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'],
  game: [
    'M17.32 5H6.68a4 4 0 0 0-3.98 3.59c-.01.05-.01.1-.02.15C2.6 9.42 2 14.46 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.41-1.41A2 2 0 0 1 9.83 16h4.34a2 2 0 0 1 1.42.59L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.54-.6-6.58-.68-7.26a4 4 0 0 0-4-3.74Z',
    'M6 11h4',
    'M8 9v4',
    'M15 12h.01',
    'M18 10h.01',
  ],
  music: ['M9 18V5l10-2v13', 'M6 12a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z', 'M18 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z'],
  play: ['M8 5.5v13l11-6.5Z'],
  radio: [
    'M3 8h18a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1Z',
    'm7 8 8.7-4.3',
    'M6 12a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
    'M13 12h5M13 15h5M13 18h3',
  ],
  sound: ['M4 9.5h3l4-3.5v12l-4-3.5H4z', 'M15.5 9a4 4 0 0 1 0 6', 'M18 6.5a7.5 7.5 0 0 1 0 11'],
}

function RowIcon({ kind }: { kind: string }) {
  return (
    <svg className="search-suggest__icon" viewBox="0 0 24 24" aria-hidden="true">
      {(ICONS[kind] || ICONS.search).map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  )
}

function RowMedia({ row }: { row: SmartRow }) {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [row.image])

  if (row.image && !failed) {
    return (
      <span className={`search-suggest__thumb${row.imageFit === 'contain' ? ' is-contain' : ''}`}>
        <img
          src={row.image}
          alt=""
          loading="lazy"
          draggable={false}
          onError={() => setFailed(true)}
        />
      </span>
    )
  }

  return <RowIcon kind={row.icon} />
}
