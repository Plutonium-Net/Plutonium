import { useEffect, useState } from 'react'
import './system-dock.css'

type BatteryManagerLike = {
  level: number
  charging: boolean
  addEventListener(type: 'levelchange' | 'chargingchange', listener: () => void): void
  removeEventListener(type: 'levelchange' | 'chargingchange', listener: () => void): void
}

type NetworkInformationLike = {
  effectiveType?: string
  addEventListener?(type: 'change', listener: () => void): void
  removeEventListener?(type: 'change', listener: () => void): void
}

type NavigatorExtras = Navigator & {
  getBattery?: () => Promise<BatteryManagerLike>
  connection?: NetworkInformationLike
  mozConnection?: NetworkInformationLike
  webkitConnection?: NetworkInformationLike
}

const NETWORK_LABELS: Record<string, string> = {
  '4g': '4G',
  '3g': '3G',
  '2g': '2G',
  'slow-2g': '1G',
}

function connectionOf(): NetworkInformationLike | undefined {
  const nav = navigator as NavigatorExtras
  return nav.connection || nav.mozConnection || nav.webkitConnection
}

function readNetwork() {
  if (!navigator.onLine) return { text: 'Offline', online: false }
  const type = connectionOf()?.effectiveType
  return { text: (type && NETWORK_LABELS[type]) || '?G', online: true }
}

function BatteryIcon({ level, charging }: { level: number | null; charging: boolean }) {
  const ratio = Math.max(0, Math.min(1, (level ?? 0) / 100))

  return (
    <svg
      className="system-dock__icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="7" width="16" height="10" rx="2.5" />
      <path d="M21 10.5v3" />
      {ratio > 0 && (
        <rect
          x="3.6"
          y="8.6"
          width={12.8 * ratio}
          height="6.8"
          rx="1.4"
          fill="currentColor"
          stroke="none"
        />
      )}
    </svg>
  )
}

function WifiIcon({ online }: { online: boolean }) {
  return (
    <svg
      className="system-dock__icon system-dock__icon--wifi"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {online ? (
        <>
          <path d="M12 20h.01" />
          <path d="M2 8.82a15 15 0 0 1 20 0" />
          <path d="M5 12.86a10 10 0 0 1 14 0" />
          <path d="M8.5 16.43a5 5 0 0 1 7 0" />
        </>
      ) : (
        <>
          <path d="M12 20h.01" />
          <path d="M8.5 16.43a5 5 0 0 1 7 0" />
          <path d="M2 8.82a15 15 0 0 1 6.3-3.4" />
          <path d="M15.7 5.4a15 15 0 0 1 6.3 3.42" />
          <path d="M5 12.86a10 10 0 0 1 3.2-1.9" />
          <path d="M15.8 10.96a10 10 0 0 1 3.2 1.9" />
          <path d="M3 3l18 18" />
        </>
      )}
    </svg>
  )
}

export default function SystemDock() {
  const [level, setLevel] = useState<number | null>(null)
  const [charging, setCharging] = useState(false)
  const [network, setNetwork] = useState(readNetwork)

  useEffect(() => {
    let alive = true
    let battery: BatteryManagerLike | null = null
    const connection = connectionOf()

    const syncBattery = () => {
      if (!alive || !battery) return
      setLevel(Math.round(battery.level * 100))
      setCharging(battery.charging)
    }

    const syncNetwork = () => {
      if (alive) setNetwork(readNetwork())
    }

    const nav = navigator as NavigatorExtras
    if (typeof nav.getBattery === 'function') {
      void nav
        .getBattery()
        .then((manager) => {
          if (!alive) return
          battery = manager
          syncBattery()
          manager.addEventListener('levelchange', syncBattery)
          manager.addEventListener('chargingchange', syncBattery)
        })
        .catch(() => {
          if (alive) setLevel(null)
        })
    }

    window.addEventListener('online', syncNetwork)
    window.addEventListener('offline', syncNetwork)
    connection?.addEventListener?.('change', syncNetwork)

    return () => {
      alive = false
      window.removeEventListener('online', syncNetwork)
      window.removeEventListener('offline', syncNetwork)
      connection?.removeEventListener?.('change', syncNetwork)
      if (battery) {
        battery.removeEventListener('levelchange', syncBattery)
        battery.removeEventListener('chargingchange', syncBattery)
      }
    }
  }, [])

  // Green while there is plenty, orange when it gets low, red when it is nearly
  // gone.
  const batteryTone = level === null ? '' : level >= 40 ? ' is-good' : level >= 15 ? ' is-low' : ' is-critical'

  return (
    <span className="system-dock" title={`Battery ${level === null ? 'unavailable' : `${level}%`}${charging ? ' (charging)' : ''} · ${network.text}`}>
      <span className={`system-dock__battery${batteryTone}`}>
        <BatteryIcon level={level} charging={charging} />
        <span className="system-dock__pct">{level === null ? 'N/A' : `${level}%`}</span>
        {charging && (
          <svg
            className="system-dock__bolt"
            viewBox="0 0 24 24"
            fill="currentColor"
            stroke="none"
            aria-hidden="true"
          >
            <path d="M13 2 4.4 13.3a.6.6 0 0 0 .48.96H11l-1 7.7 8.6-11.3a.6.6 0 0 0-.48-.96H12z" />
          </svg>
        )}
      </span>
      <span className="system-dock__sep" aria-hidden="true" />
      <span className="system-dock__network">
        <WifiIcon online={network.online} />
        <span className="system-dock__net-text">{network.text}</span>
      </span>
    </span>
  )
}
