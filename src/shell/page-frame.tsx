import { useEffect, useRef, useState } from 'react'
import Icon from '@/ui/icon'
import { useNet } from '@/hooks/use-net'
import { useHideCursor } from '@/lib/custom-cursor'
import { encodeUrl, engineLabel, familyFor } from '@/lib/net/engines'

export default function PageFrame({
  url,
  title,
  reloadToken,
}: {
  url: string
  title: string
  reloadToken: number
}) {
  const net = useNet()
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [loaded, setLoaded] = useState(false)
  const family = familyFor(net.engine)
  const remote = net.engine === 'remote'
  const src = remote ? 'about:blank' : encodeUrl(net.engine, url, family ? net.regions[family] : '')
  /* A loaded proxied page (a site or search results) uses the normal cursor. */
  useHideCursor(loaded && !remote, 'web')

  useEffect(() => {
    setLoaded(false)
  }, [src, reloadToken])

  useEffect(() => {
    if (!reloadToken) return
    const frame = frameRef.current
    if (frame && !remote) frame.src = src
  }, [reloadToken, remote, src])

  const failed = net.status === 'error'
  const waiting = !remote && !failed && (!loaded || net.status === 'connecting' || net.status === 'idle')

  function retry() {
    void net.ensureConnected()
    const frame = frameRef.current
    if (frame) frame.src = src
    setLoaded(false)
  }

  return (
    <div className="frame">
      {!remote && (
        <iframe
          ref={frameRef}
          id="page-frame"
          src={src}
          title={title}
          onLoad={() => setLoaded(true)}
          allow="fullscreen; clipboard-read; clipboard-write; autoplay"
        />
      )}
      {waiting && (
        <div className="frame__loading">
          <div className="frame__loading-card glass-strong">
            <span className="spinner" />
            <h2>Opening {title}</h2>
            <p>
              {engineLabel(net.engine)} · {net.status === 'connecting' ? 'connecting…' : 'loading page…'}
            </p>
          </div>
        </div>
      )}
      {failed && (
        <div className="frame__loading">
          <div className="frame__loading-card glass-strong">
            <Icon name="cloud_off" style={{ fontSize: 34, color: 'var(--error)' }} />
            <h2>Could not connect</h2>
            <p>{net.error || 'The proxy engine did not start.'}</p>
            <button type="button" className="btn btn--tonal" onClick={retry}>
              <Icon name="refresh" />
              Retry
            </button>
          </div>
        </div>
      )}
      {remote && (
        <div className="frame__loading">
          <div className="frame__loading-card glass-strong">
            <Icon name="desktop_access_disabled" style={{ fontSize: 34, color: 'var(--tertiary)' }} />
            <h2>Hyperbeam is not in v4 yet</h2>
            <p>Pick another engine in Settings → Proxy engine to open web pages in the new shell.</p>
          </div>
        </div>
      )}
    </div>
  )
}
