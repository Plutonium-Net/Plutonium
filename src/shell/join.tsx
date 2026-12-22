export type JoinCorner = 'tl' | 'tr' | 'bl' | 'br'

/* One concave quarter that joins a popout to the shell. Each path is a 22 by 22
   square minus a quarter circle whose centre is the corner diagonally opposite
   the junction. That makes the curve tangent to the vertical shell edge and to
   the panel edge, so the join has no kink. */
const PATHS: Record<JoinCorner, string> = {
  tl: 'M0 0 V22 H22 A22 22 0 0 1 0 0 Z',
  tr: 'M22 0 V22 H0 A22 22 0 0 0 22 0 Z',
  bl: 'M0 0 H22 A22 22 0 0 0 0 22 Z',
  br: 'M0 0 A22 22 0 0 1 22 22 V0 Z',
}

export default function Join({ corner, className }: { corner: JoinCorner; className?: string }) {
  return (
    <svg
      className={`join join--${corner}${className ? ` ${className}` : ''}`}
      viewBox="0 0 22 22"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[corner]} />
    </svg>
  )
}
