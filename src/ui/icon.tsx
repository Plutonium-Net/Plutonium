import type { CSSProperties } from 'react'

export default function Icon({
  name,
  className,
  fill = false,
  style,
}: {
  name: string
  className?: string
  fill?: boolean
  style?: CSSProperties
}) {
  return (
    <span className={`msi${fill ? ' is-fill' : ''}${className ? ` ${className}` : ''}`} style={style} aria-hidden="true">
      {name}
    </span>
  )
}
