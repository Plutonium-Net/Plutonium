import { useEffect, useState, type FormEvent } from 'react'
import Icon from '@/ui/icon'
import { checkUrl, loadFilters, type CheckResult, type FilterInfo } from '@/lib/check-url'
import { onPageAction } from '@/lib/context-actions'
import './check-url-page.css'

/* Check URL: type an address and see if school and work content filters block it. */
export default function CheckUrlPage() {
  const [value, setValue] = useState('')
  const [filters, setFilters] = useState<Record<string, FilterInfo>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<CheckResult | null>(null)

  useEffect(
    () =>
      onPageAction((id) => {
        if (id === 'clear') {
          setValue('')
          setResult(null)
          setError('')
        }
      }),
    [],
  )

  useEffect(() => {
    let alive = true
    void loadFilters().then((next) => {
      if (alive) setFilters(next)
    })
    return () => {
      alive = false
    }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = value.trim()
    if (!target || busy) return
    setBusy(true)
    setError('')
    setResult(null)
    try {
      setResult(await checkUrl(target, filters))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The check failed.')
    } finally {
      setBusy(false)
    }
  }

  const blocked = result ? result.results.filter((item) => item.blocked).length : 0
  const total = result ? result.results.length : 0
  const mostlyBlocked = total > 0 && blocked > total / 2

  return (
    <div className="feature checkurl">
      <div className="feature__hero">
        <span className="feature__icon">
          <Icon name="travel_explore" />
        </span>
        <div>
          <h1>Check URL</h1>
          <p>See if a link is blocked on school and work content filters. Scans use the TGLSC LTSLink API.</p>
        </div>
      </div>

      <form className="checkurl__form settings-card glass" onSubmit={submit}>
        <label className="field">
          <Icon name="link" />
          <input
            type="text"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="example.com or https://example.com/page"
            aria-label="URL to check"
            spellCheck={false}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
          />
        </label>
        <button type="submit" className="btn btn--filled" disabled={busy || !value.trim()}>
          {busy ? <span className="spinner" /> : <Icon name="search" />}
          {busy ? 'Scanning…' : 'Scan URL'}
        </button>
      </form>

      {error && (
        <div className="checkurl__error acct-note acct-note--error" role="alert">
          {error}
        </div>
      )}

      {result && (
        <>
          <section className="settings-card glass checkurl__summary">
            <div className="checkurl__verdict">
              <span className={`checkurl__verdict-icon${mostlyBlocked ? ' is-blocked' : ' is-clear'}`}>
                <Icon name={mostlyBlocked ? 'block' : 'check_circle'} fill />
              </span>
              <div>
                <h2>
                  {total === 0
                    ? 'No filter results'
                    : blocked > 0
                      ? `Blocked by ${blocked} of ${total} filters`
                      : `Not blocked by any of ${total} filters`}
                </h2>
                <p className="checkurl__target">{result.url}</p>
              </div>
            </div>
          </section>

          {total > 0 && (
            <div className="checkurl__grid">
              {result.results.map((item) => (
                <article
                  key={item.filter}
                  className={`checkurl__item${item.blocked ? ' is-blocked' : ''}`}
                >
                  <div className="checkurl__item-head">
                    <span className="checkurl__item-name">
                      {item.emoji && <span aria-hidden="true">{item.emoji}</span>}
                      {item.name}
                    </span>
                    <span className={`chip${item.blocked ? ' chip--error' : ' chip--primary'}`}>
                      {item.blocked ? 'Blocked' : 'Allowed'}
                    </span>
                  </div>
                  <div className="checkurl__item-meta">
                    <span>{item.error ? `Error: ${item.error}` : item.category}</span>
                    {item.responseTime !== null && <span>{item.responseTime} ms</span>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {!result && !error && (
        <section className="card">
          <h2 className="settings-card__title">How it works</h2>
          <p className="settings-card__desc" style={{ marginBottom: 0 }}>
            Enter a website address or any page link. The scanner checks it against every content filter, such as
            GoGuardian, Securly, FortiGuard and Lightspeed, and shows the category and block status for each one. Each
            scan counts as one request toward the weekly limit.
          </p>
        </section>
      )}
    </div>
  )
}
