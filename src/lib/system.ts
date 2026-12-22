import { useEffect, useState } from 'react'

/* Live device read-outs for the docks and the dashboard. Uses only what the
   browser exposes; missing values stay null. */

export type SystemStats = {
  cores: number
  memUsedMb: number | null
  memLimitMb: number | null
  memPct: number | null
  batteryPct: number | null
  batteryCharging: boolean | null
  online: boolean
}

type MemoryInfo = { usedJSHeapSize: number; jsHeapSizeLimit: number }
type BatteryLike = {
  level: number
  charging: boolean
  addEventListener: (type: string, listener: () => void) => void
  removeEventListener: (type: string, listener: () => void) => void
}

function memoryInfo(): MemoryInfo | null {
  const perf = performance as Performance & { memory?: MemoryInfo }
  return perf.memory ?? null
}

function readStats(battery: BatteryLike | null): SystemStats {
  const mem = memoryInfo()
  const memUsedMb = mem ? Math.round(mem.usedJSHeapSize / 1048576) : null
  const memLimitMb = mem ? Math.round(mem.jsHeapSizeLimit / 1048576) : null
  return {
    cores: navigator.hardwareConcurrency || 0,
    memUsedMb,
    memLimitMb,
    memPct: mem && mem.jsHeapSizeLimit ? Math.round((mem.usedJSHeapSize / mem.jsHeapSizeLimit) * 100) : null,
    batteryPct: battery ? Math.round(battery.level * 100) : null,
    batteryCharging: battery ? battery.charging : null,
    online: typeof navigator.onLine === 'boolean' ? navigator.onLine : true,
  }
}

export function useSystemStats(pollMs = 5000) {
  const [stats, setStats] = useState<SystemStats>(() => readStats(null))

  useEffect(() => {
    let alive = true
    let battery: BatteryLike | null = null
    const refresh = () => {
      if (alive) setStats(readStats(battery))
    }
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryLike> }
    if (typeof nav.getBattery === 'function') {
      void nav
        .getBattery()
        .then((next) => {
          if (!alive) return
          battery = next
          next.addEventListener('levelchange', refresh)
          next.addEventListener('chargingchange', refresh)
          refresh()
        })
        .catch(() => {
        })
    }
    const timer = window.setInterval(refresh, pollMs)
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    refresh()
    return () => {
      alive = false
      window.clearInterval(timer)
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
      if (battery) {
        battery.removeEventListener('levelchange', refresh)
        battery.removeEventListener('chargingchange', refresh)
      }
    }
  }, [pollMs])

  return stats
}

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), intervalMs)
    return () => window.clearInterval(timer)
  }, [intervalMs])
  return now
}

export function greetingFor(now: Date) {
  const hour = now.getHours()
  if (hour < 5) return 'Good night'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}
