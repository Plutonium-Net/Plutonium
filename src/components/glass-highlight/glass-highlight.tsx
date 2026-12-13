import type { CSSProperties } from 'react'
import './glass-highlight.css'

export default function GlassHighlight({ radius = 9 }: { radius?: number }) {
  return (
    <span
      className="glass-highlight"
      aria-hidden="true"
      style={{ '--highlight-radius': `${radius}px` } as CSSProperties}
    />
  )
}
