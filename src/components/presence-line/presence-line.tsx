import { presenceLabel } from '@/lib/presence/format'
import type { PresenceActivity } from '@/lib/presence/types'
import './presence-line.css'

export default function PresenceLine({
  activity,
  className,
}: {
  activity: PresenceActivity | null
  className?: string
}) {
  const label = presenceLabel(activity)
  if (!label) return null

  return (
    <span className={`presence-line${className ? ` ${className}` : ''}`} title={label}>
      <span className="presence-line__dot" aria-hidden="true" />
      <span className="presence-line__text">{label}</span>
    </span>
  )
}
