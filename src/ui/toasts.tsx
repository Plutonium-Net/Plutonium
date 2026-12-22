import Icon from '@/ui/icon'
import { useToasts } from '@/lib/toast'

export default function ToastHost() {
  const toasts = useToasts()
  if (!toasts.length) return null
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className="toast glass-strong">
          <Icon name={toast.icon ?? 'check_circle'} />
          {toast.text}
        </div>
      ))}
    </div>
  )
}
