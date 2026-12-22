import { useEffect, useRef, useState } from 'react'

/* Keeps a popout mounted after its value becomes null so it can play its close
   animation. `shown` holds the last value, and `closing` is true until the
   timer ends and the popout unmounts. */
export function usePresence<T>(value: T | null, ms: number) {
  const [shown, setShown] = useState<T | null>(value)
  const [closing, setClosing] = useState(false)
  const timer = useRef<number | null>(null)
  const visible = shown !== null

  useEffect(() => {
    if (value !== null) {
      if (timer.current !== null) {
        window.clearTimeout(timer.current)
        timer.current = null
      }
      setShown(value)
      setClosing(false)
      return
    }
    if (!visible) return
    setClosing(true)
    timer.current = window.setTimeout(() => {
      timer.current = null
      setShown(null)
      setClosing(false)
    }, ms)
    return () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current)
        timer.current = null
      }
    }
  }, [value, ms, visible])

  return { shown, closing }
}
