import { useEffect, useState } from 'react'

export type Toast = { id: number; text: string; icon?: string }

let nextId = 1
let toasts: Toast[] = []
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

export function subscribeToasts(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getToasts() {
  return toasts
}

export function pushToast(text: string, icon = 'check_circle') {
  const id = nextId++
  toasts = [...toasts.slice(-2), { id, text, icon }]
  emit()
  window.setTimeout(() => {
    toasts = toasts.filter((toast) => toast.id !== id)
    emit()
  }, 2600)
}

export function useToasts() {
  const [, setTick] = useState(0)
  useEffect(() => subscribeToasts(() => setTick((tick) => tick + 1)), [])
  return toasts
}
