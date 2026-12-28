import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import Icon from '@/ui/icon'
import { faviconUrl } from '@/lib/favicon'
import { askStelena, searchWeb, type SearchResult } from '@/lib/web-search'
import './search-page.css'

/* Custom search results page. Reads results from the API Worker (DuckDuckGo
   Lite) and opens each result in the proxied web window. */

/* Light Markdown for Stelena's answer: paragraphs, bullets and bold. */
function AnswerInline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`)/g)
  return (
    <>
      {parts.map((part, index) => {
        if (/^\*\*[^*]+\*\*$/.test(part) || /^__[^_]+__$/.test(part)) {
          return <strong key={index}>{part.slice(2, -2)}</strong>
        }
        if (/^`[^`]+`$/.test(part)) return <code key={index}>{part.slice(1, -1)}</code>
        return <span key={index}>{part}</span>
      })}
    </>
  )
}

function AnswerText({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let list: { ordered: boolean; items: string[] } | null = null

  const flush = () => {
    if (!list) return
    const items = list.items.map((item, index) => (
      <li key={index}>
        <AnswerInline text={item} />
      </li>
    ))
    blocks.push(list.ordered ? <ol key={`l${blocks.length}`}>{items}</ol> : <ul key={`l${blocks.length}`}>{items}</ul>)
    list = null
  }

  for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim()
    if (!line) {
      flush()
      continue
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(line)
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line)
    if (bullet) {
      if (!list || list.ordered) {
        flush()
        list = { ordered: false, items: [] }
      }
      list.items.push(bullet[1])
      continue
    }
    if (numbered) {
      if (!list || !list.ordered) {
        flush()
        list = { ordered: true, items: [] }
      }
      list.items.push(numbered[1])
      continue
    }
    flush()
    const heading = /^#{1,4}\s+(.*)$/.exec(line)
    blocks.push(
      <p key={`p${blocks.length}`}>
        <AnswerInline text={heading ? heading[1] : line} />
      </p>,
    )
  }
  flush()
  return <div className="searchpage__answer-text">{blocks}</div>
}

function ResultFavicon({ url }: { url: string }) {
  const src = faviconUrl(url)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [src])

  if (src && !failed) {
    return (
      <img className="searchpage__favicon" src={src} alt="" width={18} height={18} draggable={false} onError={() => setFailed(true)} />
    )
  }
  return <Icon name="public" />
}

export default function SearchPage({
  query,
  onNavigate,
}: {
  query: string
  onNavigate: (input: string) => void
}) {
  const [value, setValue] = useState(query)
  const [results, setResults] = useState<SearchResult[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)
  const [answer, setAnswer] = useState('')
  const [answerLoading, setAnswerLoading] = useState(false)
  const [answerError, setAnswerError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const runId = useRef(0)

  useEffect(() => {
    setValue(query)
  }, [query])

  useEffect(() => {
    const trimmed = query.trim()
    const id = runId.current + 1
    runId.current = id
    const controller = new AbortController()
    let cancelled = false
    setResults([])
    setPage(1)
    setHasMore(false)
    setError('')
    setAnswer('')
    setAnswerError('')
    if (!trimmed) {
      setLoading(false)
      setAnswerLoading(false)
      return
    }
    setLoading(true)
    setAnswerLoading(true)

    async function run() {
      try {
        const found = await searchWeb(trimmed, 1)
        if (cancelled || runId.current !== id) return
        setResults(found.results)
        setHasMore(found.hasMore)
        setLoading(false)
        if (!found.results.length) {
          setAnswerLoading(false)
          return
        }
        try {
          await askStelena({
            query: trimmed,
            results: found.results,
            signal: controller.signal,
            onToken: (token) => {
              if (!cancelled && runId.current === id) setAnswer((current) => current + token)
            },
          })
        } catch (err: unknown) {
          if (cancelled || runId.current !== id) return
          if (err instanceof Error && err.name === 'AbortError') return
          setAnswerError('Stelena could not answer right now.')
        }
        if (!cancelled && runId.current === id) setAnswerLoading(false)
      } catch (err: unknown) {
        if (cancelled || runId.current !== id) return
        setLoading(false)
        setAnswerLoading(false)
        setError(err instanceof Error && err.message ? err.message : 'Search failed')
      }
    }

    void run()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [query, reloadToken])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = value.trim()
    if (!next && !query) return
    if (next === query.trim() && next) {
      setReloadToken((token) => token + 1)
      return
    }
    if (next) onNavigate(`pluto://search?q=${encodeURIComponent(next)}`)
  }

  function loadMore() {
    const trimmed = query.trim()
    if (!trimmed || loadingMore || !hasMore) return
    const nextPage = page + 1
    const id = runId.current
    setLoadingMore(true)
    searchWeb(trimmed, nextPage)
      .then((answer) => {
        if (runId.current !== id) return
        setResults((current) => [...current, ...answer.results])
        setPage(nextPage)
        setHasMore(answer.hasMore)
      })
      .catch((err: unknown) => {
        if (runId.current !== id) return
        setError(err instanceof Error && err.message ? err.message : 'Search failed')
      })
      .finally(() => {
        if (runId.current === id) setLoadingMore(false)
      })
  }

  return (
    <div className="searchpage">
      <form className="searchpage__form" onSubmit={submit}>
        <div className="searchpage__box">
          <Icon name="search" />
          <input
            ref={inputRef}
            className="searchpage__input"
            type="text"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Search the web"
            aria-label="Search the web"
            spellCheck={false}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
          />
          <button type="submit" className="searchpage__send" aria-label="Search" title="Search">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 19V5M6 11l6-6 6 6" />
            </svg>
          </button>
        </div>
      </form>

      {query.trim() && (answerLoading || answer || answerError) && (
        <section className="searchpage__answer" aria-label="Stelena answer">
          <div className="searchpage__answer-head">
            <img className="searchpage__answer-avatar" src="/stelena.svg" alt="" width={24} height={24} draggable={false} />
            <span className="searchpage__answer-name">Stelena</span>
            <span className="searchpage__answer-tag">AI answer</span>
          </div>
          {answer ? (
            <AnswerText text={answer} />
          ) : answerError ? (
            <p className="searchpage__answer-error">{answerError}</p>
          ) : (
            <div className="searchpage__answer-loading">
              <span className="spinner" />
              Stelena is reading the results…
            </div>
          )}
        </section>
      )}

      {loading && (
        <div className="searchpage__state">
          <span className="spinner" />
          Searching…
        </div>
      )}

      {!loading && error && (
        <div className="searchpage__state searchpage__state--error">
          <Icon name="search_off" />
          <p>{error}</p>
          <button type="button" className="searchpage__retry" onClick={() => setReloadToken((token) => token + 1)}>
            Try again
          </button>
        </div>
      )}

      {!loading && !error && results.length === 0 && query.trim() && (
        <div className="searchpage__state">
          <Icon name="search_off" />
          No results for “{query.trim()}”.
        </div>
      )}

      {results.length > 0 && (
        <div className="searchpage__list">
          {results.map((result, index) => (
            <button
              key={`${result.url}-${index}`}
              type="button"
              className="searchresult"
              onClick={() => onNavigate(result.url)}
            >
              <span className="searchresult__icon">
                <ResultFavicon url={result.url} />
              </span>
              <span className="searchresult__body">
                <span className="searchresult__site">{result.site}</span>
                <span className="searchresult__title">{result.title}</span>
                {result.snippet && <span className="searchresult__snippet">{result.snippet}</span>}
              </span>
            </button>
          ))}

          {hasMore && (
            <button type="button" className="searchpage__more" disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? 'Loading…' : 'More results'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
