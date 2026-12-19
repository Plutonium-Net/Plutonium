import { Fragment, type ReactNode } from 'react'

const INLINE_SOURCE =
  '`([^`\\n]+)`|\\[([^\\]]+)\\]\\(([^)\\s]+)\\)|\\*\\*\\*([^*\\n]+)\\*\\*\\*|\\*\\*((?:[^*\\n]|\\*(?!\\*))+?)\\*\\*|~~([^~\\n]+)~~|\\*([^*\\n]+)\\*|(?<![\\w])_([^_\\n]+)_(?![\\w])'

const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/

type ListEntry = { indent: number; ordered: boolean; text: string }
type ListItem = { ordered: boolean; text: string; children: ListItem[] }

function safeHref(url: string): string | null {
  const value = url.trim()
  return /^(https?:\/\/|mailto:)/i.test(value) ? value : null
}

function inline(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = new RegExp(INLINE_SOURCE, 'g')
  let last = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text))) {
    if (match.index > last) out.push(text.slice(last, match.index))
    const key = `${keyPrefix}-${match.index}`
    if (match[1] !== undefined) {
      out.push(<code key={key}>{match[1]}</code>)
    } else if (match[2] !== undefined) {
      const href = safeHref(match[3])
      if (href) {
        out.push(
          <a key={key} href={href} target="_blank" rel="noreferrer noopener">
            {inline(match[2], key)}
          </a>,
        )
      } else {
        out.push(match[0])
      }
    } else if (match[4] !== undefined) {
      out.push(
        <strong key={key}>
          <em>{inline(match[4], key)}</em>
        </strong>,
      )
    } else if (match[5] !== undefined) {
      out.push(<strong key={key}>{inline(match[5], key)}</strong>)
    } else if (match[6] !== undefined) {
      out.push(<del key={key}>{inline(match[6], key)}</del>)
    } else if (match[7] !== undefined) {
      out.push(<em key={key}>{inline(match[7], key)}</em>)
    } else if (match[8] !== undefined) {
      out.push(<em key={key}>{inline(match[8], key)}</em>)
    }
    last = match.index + match[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function splitRow(line: string): string[] {
  let row = line.trim()
  if (row.startsWith('|')) row = row.slice(1)
  if (row.endsWith('|')) row = row.slice(0, -1)
  return row.split('|').map((cell) => cell.trim())
}

function isTableDivider(line: string): boolean {
  if (!line.includes('-')) return false
  const cells = splitRow(line)
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell.replace(/\s/g, '')))
}

function cellAlign(cell: string): 'left' | 'center' | 'right' | undefined {
  const value = cell.replace(/\s/g, '')
  if (/^:-+:$/.test(value)) return 'center'
  if (/^:-+$/.test(value)) return 'left'
  if (/^-+:$/.test(value)) return 'right'
  return undefined
}

function isRule(line: string): boolean {
  return /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index]
  if (!line.trim()) return true
  if (/^\s*(`{3,}|~{3,})/.test(line)) return true
  if (/^\s*#{1,4}\s+/.test(line)) return true
  if (/^\s*>\s?/.test(line)) return true
  if (isRule(line)) return true
  if (LIST_RE.test(line)) return true
  if (line.includes('|') && index + 1 < lines.length && isTableDivider(lines[index + 1])) return true
  return false
}

function renderList(items: ListItem[], keyPrefix: string): ReactNode {
  if (!items.length) return null
  const ordered = items[0].ordered
  const rows = items.map((item, index) => (
    <li key={`${keyPrefix}-${index}`}>
      {inline(item.text, `${keyPrefix}-${index}`)}
      {item.children.length > 0 && renderList(item.children, `${keyPrefix}-${index}c`)}
    </li>
  ))
  return ordered ? <ol>{rows}</ol> : <ul>{rows}</ul>
}

function parseList(lines: string[], start: number): { node: ReactNode; next: number } {
  const entries: ListEntry[] = []
  let i = start
  while (i < lines.length) {
    const match = LIST_RE.exec(lines[i])
    if (match) {
      entries.push({
        indent: match[1].replace(/\t/g, '  ').length,
        ordered: /\d/.test(match[2]),
        text: match[3].trim(),
      })
      i += 1
      continue
    }
    if (entries.length && lines[i].trim() && /^\s+/.test(lines[i])) {
      entries[entries.length - 1].text += ` ${lines[i].trim()}`
      i += 1
      continue
    }
    break
  }

  const tree: ListItem[] = []
  const stack: { indent: number; items: ListItem[] }[] = [{ indent: -1, items: tree }]
  for (const entry of entries) {
    while (stack.length > 1 && entry.indent <= stack[stack.length - 1].indent) stack.pop()
    const item: ListItem = { ordered: entry.ordered, text: entry.text, children: [] }
    stack[stack.length - 1].items.push(item)
    stack.push({ indent: entry.indent, items: item.children })
  }

  return { node: renderList(tree, `list-${start}`), next: i }
}

function blocks(source: string): ReactNode[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const out: ReactNode[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    if (!line.trim()) {
      i += 1
      continue
    }

    const fence = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)\s*$/.exec(line)
    if (fence) {
      const char = fence[2][0]
      const close = new RegExp(`^\\s*${char}{${fence[2].length},}\\s*$`)
      const code: string[] = []
      i += 1
      while (i < lines.length && !close.test(lines[i])) {
        code.push(lines[i])
        i += 1
      }
      if (i < lines.length) i += 1
      out.push(
        <pre className="lite-md__pre" key={`code-${i}`}>
          {fence[3] && <span className="lite-md__lang">{fence[3]}</span>}
          <code>{code.join('\n')}</code>
        </pre>,
      )
      continue
    }

    const heading = /^\s*(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line)
    if (heading) {
      const level = heading[1].length
      const content = inline(heading[2], `h-${i}`)
      out.push(
        level === 1 ? (
          <h1 key={`h-${i}`}>{content}</h1>
        ) : level === 2 ? (
          <h2 key={`h-${i}`}>{content}</h2>
        ) : level === 3 ? (
          <h3 key={`h-${i}`}>{content}</h3>
        ) : (
          <h4 key={`h-${i}`}>{content}</h4>
        ),
      )
      i += 1
      continue
    }

    if (isRule(line)) {
      out.push(<hr key={`hr-${i}`} />)
      i += 1
      continue
    }

    if (/^\s*>\s?/.test(line)) {
      const start = i
      const quote: string[] = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ''))
        i += 1
      }
      out.push(
        <blockquote key={`bq-${start}`}>
          <p>
            {quote.map((part, index) => (
              <Fragment key={index}>
                {index > 0 && <br />}
                {inline(part, `bq-${start}-${index}`)}
              </Fragment>
            ))}
          </p>
        </blockquote>,
      )
      continue
    }

    if (line.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const start = i
      const header = splitRow(line)
      const aligns = splitRow(lines[i + 1]).map(cellAlign)
      const rows: string[][] = []
      i += 2
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitRow(lines[i]))
        i += 1
      }
      out.push(
        <div className="lite-md__table" key={`table-${start}`}>
          <table>
            <thead>
              <tr>
                {header.map((cell, ci) => (
                  <th key={ci} style={aligns[ci] ? { textAlign: aligns[ci] } : undefined}>
                    {inline(cell, `th-${start}-${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
            {rows.length > 0 && (
              <tbody>
                {rows.map((row, ri) => (
                  <tr key={ri}>
                    {header.map((_, ci) => (
                      <td key={ci} style={aligns[ci] ? { textAlign: aligns[ci] } : undefined}>
                        {inline(row[ci] || '', `td-${start}-${ri}-${ci}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>,
      )
      continue
    }

    if (LIST_RE.test(line)) {
      const { node, next } = parseList(lines, i)
      out.push(<Fragment key={`listwrap-${i}`}>{node}</Fragment>)
      i = next
      continue
    }

    const start = i
    const paragraph: string[] = [line.trim()]
    i += 1
    while (i < lines.length && !isBlockStart(lines, i)) {
      paragraph.push(lines[i].trim())
      i += 1
    }
    out.push(
      <p key={`p-${start}`}>
        {paragraph.map((part, index) => (
          <Fragment key={index}>
            {index > 0 && <br />}
            {inline(part, `p-${start}-${index}`)}
          </Fragment>
        ))}
      </p>,
    )
  }

  return out
}

export default function LiteMarkdown({ text }: { text: string }) {
  return <div className="lite-md">{blocks(text)}</div>
}
