import { useEffect, useRef, useState } from 'react'
import { createClientSyncBridge } from '@/features/lib/client-sync'
import { useHideCursor } from '@/lib/custom-cursor'
import './mc-page.css'

// The client build this page embeds. Also overridable per visit with
// pluto://mc?url=https://... so a build can be tried without a code change.
const CLIENT_URL = 'https://mc.plutoniumnet.work'

// Posted by the client's title screen button.
const BACK_MESSAGE = 'pluto:back-to-plutonium'

export default function McPage({ url = '', onBack }: { url?: string; onBack?: () => void }) {
  const src = url || CLIENT_URL
  useHideCursor(true, 'mc')
  const frameRef = useRef<HTMLIFrameElement>(null)
  // The page that holds this one decides where Back goes. On its own, the
  // client closes its tab.
  const backRef = useRef(onBack)
  backRef.current = onBack
  // The client is not created until the account document is in hand, so it
  // starts up with the player's name and skin instead of being corrected after
  // it already booted on the default profile.
  const [accountReady, setAccountReady] = useState(false)

  useEffect(() => {
    // Cloud sync for the client: the signed-in account lives here, so the page
    // stores and restores the client's document instead of the client holding
    // any credentials of its own.
    const sync = createClientSyncBridge(() => frameRef.current)
    let mounted = true
    void sync.initialLoad.then(() => {
      if (mounted) setAccountReady(true)
    })

    function onMessage(event: MessageEvent) {
      const frame = frameRef.current
      if (!frame || !frame.contentWindow || event.source !== frame.contentWindow) return
      const data = event.data as { type?: unknown } | null
      if (!data || data.type !== BACK_MESSAGE) return
      if (backRef.current) backRef.current()
      else window.dispatchEvent(new Event('plu:close-tab'))
    }

    window.addEventListener('message', onMessage)
    return () => {
      mounted = false
      window.removeEventListener('message', onMessage)
      sync.dispose()
    }
  }, [])

  return (
    <div className="mc-page" aria-busy={accountReady ? undefined : true}>
      {accountReady && (
        <iframe
          ref={frameRef}
          className="mc-page__frame"
          src={src || 'about:blank'}
          title="Plutonium Client"
          allow="autoplay; fullscreen; gamepad; clipboard-read; clipboard-write"
        />
      )}
    </div>
  )
}
