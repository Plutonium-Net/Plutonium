import { useEffect, useRef, useState } from 'react'
import { useAds } from '@/features/hooks/use-ads'
import { adSeconds, mountAds, type AdKind } from '@/features/lib/ads'
import './ad-gate.css'

/**
 * A short screen before a launch. It loads the banner, popunder and social bar,
 * counts down, then starts what the visitor asked for.
 */
export default function AdGate({
  kind,
  label,
  onDone,
}: {
  kind: AdKind
  label: string
  onDone: () => void
}) {
  const { disabled, ready } = useAds()
  const skip = ready && disabled
  const skipped = useRef(false)
  const total = adSeconds(kind)
  const [left, setLeft] = useState(total)
  const hostRef = useRef<HTMLDivElement>(null)
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  useEffect(() => {
    if (!skip || skipped.current) return
    skipped.current = true
    doneRef.current()
  }, [skip])

  useEffect(() => {
    if (!ready || skip) return
    const host = hostRef.current
    if (!host) return

    let alive = true
    let cleanup: (() => void) | null = null
    void mountAds(host).then((stop) => {
      if (alive) cleanup = stop
      else stop()
    })

    return () => {
      alive = false
      cleanup?.()
    }
  }, [ready, skip])

  useEffect(() => {
    if (!ready || skip) return
    if (left <= 0) {
      doneRef.current()
      return
    }
    const id = window.setTimeout(() => setLeft((value) => value - 1), 1000)
    return () => window.clearTimeout(id)
  }, [left, ready, skip])

  if (skip) return null

  /* Rendered in place, so the ad screen covers only its own window and never
     the rest of the desktop. */
  return (
    <div className="ad-gate" role="dialog" aria-label={`Advertisement before ${label}`}>
      <div className="ad-gate__card">
        <span className="ad-gate__eyebrow">Starting {label}</span>
        <span className="ad-gate__count" aria-live="polite">
          {left > 0 ? left : 'Go'}
        </span>
        <p className="ad-gate__copy">
          {left > 0
            ? `${label} opens in ${left} second${left === 1 ? '' : 's'}.`
            : `Opening ${label}…`}
        </p>
        <div className="ad-gate__host" ref={hostRef} />
        <p className="ad-gate__foot">Ads keep Plutonium free. You can turn them off in Settings.</p>
      </div>
    </div>
  )
}
