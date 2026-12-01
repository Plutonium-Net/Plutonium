import { useEffect, useRef } from 'react'
import { createClientSyncBridge } from '@/lib/client-sync'
import './mc-page.css'

// The client build this page embeds. Also overridable per visit with
// pluto://mc?url=https://... so a build can be tried without a code change.
const CLIENT_URL = 'https://mc.plutoniumnet.work'

// Posted by the client's title screen button.
const BACK_MESSAGE = 'pluto:back-to-plutonium'

export default function McPage({ url = '' }: { url?: string }) {
  const src = url || CLIENT_URL
  const frameRef = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    // Cloud sync for the client: the signed-in account lives here, so the page
    // stores and restores the client's document instead of the client holding
    // any credentials of its own.
    const sync = createClientSyncBridge(() => frameRef.current)

    function onMessage(event: MessageEvent) {
      const frame = frameRef.current
      if (!frame || !frame.contentWindow || event.source !== frame.contentWindow) return
      const data = event.data as { type?: unknown } | null
      if (!data || data.type !== BACK_MESSAGE) return
      window.dispatchEvent(new Event('plu:close-tab'))
    }

    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
      sync.dispose()
    }
  }, [])

  return (
    <div className="mc-page">
      <iframe
        ref={frameRef}
        className="mc-page__frame"
        src={src || 'about:blank'}
        title="Plutonium Client"
        allow="autoplay; fullscreen; gamepad; clipboard-read; clipboard-write"
      />
    </div>
  )
}
