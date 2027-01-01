import type { CSSProperties } from 'react'
import './pill-glass.css'

export default function PillGlass({ radius = 999 }: { radius?: number }) {
  return (
    <span
      className="pill-glass"
      aria-hidden="true"
      style={{ '--pill-radius': `${radius}px` } as CSSProperties}
    />
  )
}
