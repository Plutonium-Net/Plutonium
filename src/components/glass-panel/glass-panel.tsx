import type { ReactNode } from 'react'
import './glass-panel.css'

type GlassPanelProps = {
  className?: string
  tint?: boolean
  children: ReactNode
}

/** Flat v3 panel: one solid surface, one hairline border, no glass layers. */
export default function GlassPanel({ className = '', children }: GlassPanelProps) {
  return (
    <div className={`glass-panel${className ? ` ${className}` : ''}`}>
      <div className="glass-panel__body">{children}</div>
    </div>
  )
}
