import type { ReactNode } from 'react'
import type { SeasonalThemeId } from '@/lib/seasonal-theme'
import './search-decor.css'

/*
 * Small ornaments that sit on the smart search bar. Each seasonal theme adds
 * its own: pumpkins for Halloween, maple leaves for Thanksgiving, string
 * lights for Christmas and icicles with snowflakes for Winter.
 */

/* ------------------------------------------------------------- Christmas */

const BULB_HUES = ['#ff4d5a', '#ffc94a', '#57d97a', '#5db9ff', '#ff7ab8']
const SWAG_WIDTH = 260
const WIRE_TOP = 3
const WIRE_SAG = 62

function wireY(x: number) {
  const t = (x % SWAG_WIDTH) / SWAG_WIDTH
  return WIRE_TOP + WIRE_SAG * t * (1 - t)
}

function ChristmasLights() {
  const wire = `M0 ${WIRE_TOP} Q ${SWAG_WIDTH / 2} ${WIRE_TOP + 69} ${SWAG_WIDTH} ${WIRE_TOP} Q ${SWAG_WIDTH * 1.5} ${WIRE_TOP + 69} ${SWAG_WIDTH * 2} ${WIRE_TOP}`

  const bulbs: ReactNode[] = []
  for (let x = 12, i = 0; x < 520; x += 24, i += 1) {
    const y = wireY(x)
    const hue = BULB_HUES[i % BULB_HUES.length]
    bulbs.push(
      <g
        key={i}
        className="search-decor__bulb"
        style={{
          color: hue,
          animationDelay: `${-((i % 7) * 0.37)}s`,
          animationDuration: `${2.2 + (i % 4) * 0.35}s`,
        }}
      >
        <rect x={x - 2.2} y={y - 0.6} width="4.4" height="3.2" rx="0.9" fill="#1c2b20" />
        <ellipse cx={x} cy={y + 6} rx="3.7" ry="5" fill="currentColor" />
        <ellipse cx={x} cy={y + 6} rx="3.7" ry="5" fill="none" stroke="#00000030" strokeWidth="0.5" />
        <ellipse cx={x - 1.15} cy={y + 4.2} rx="1.05" ry="1.7" fill="#ffffff" opacity="0.78" />
      </g>,
    )
  }

  return (
    <svg
      className="search-decor__lights"
      viewBox="0 0 520 30"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={wire} fill="none" stroke="#2f4d37" strokeWidth="2" />
      <path d={wire} fill="none" stroke="#6a9070" strokeWidth="0.6" opacity="0.65" transform="translate(0 -0.6)" />
      <g fill="none" stroke="#2e6b3c" strokeLinecap="round">
        <path d="M1 4 C 5 0.4 9.4 0.6 12.6 3.8 C 8.6 6.8 4.2 6.8 1 4 Z" fill="#2f6b3d" stroke="none" />
        <path d="M1 4 C 4.6 3 8 2.8 11.2 3.4" stroke="#6da37a" strokeWidth="0.5" />
        <path d="M519 4 C 515 0.4 510.6 0.6 507.4 3.8 C 511.4 6.8 515.8 6.8 519 4 Z" fill="#2f6b3d" stroke="none" />
        <path d="M519 4 C 515.4 3 512 2.8 508.8 3.4" stroke="#6da37a" strokeWidth="0.5" />
      </g>
      <g className="search-decor__bulbs">{bulbs}</g>
    </svg>
  )
}

/* --------------------------------------------------------------- Winter */

function snowflakePath() {
  const cx = 16
  const cy = 16
  const radius = 12.4
  const parts: string[] = []
  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3 - Math.PI / 2
    const ux = Math.cos(angle)
    const uy = Math.sin(angle)
    parts.push(
      `M${cx} ${cy}L${(cx + ux * radius).toFixed(2)} ${(cy + uy * radius).toFixed(2)}`,
    )
    const branches: Array<[number, number]> = [
      [radius * 0.58, radius * 0.4],
      [radius * 0.82, radius * 0.25],
    ]
    for (const [at, len] of branches) {
      const bx = cx + ux * at
      const by = cy + uy * at
      for (const dir of [-1, 1]) {
        const branchAngle = angle + (dir * Math.PI) / 3
        parts.push(
          `M${bx.toFixed(2)} ${by.toFixed(2)}L${(bx + Math.cos(branchAngle) * len).toFixed(2)} ${(by + Math.sin(branchAngle) * len).toFixed(2)}`,
        )
      }
    }
  }
  return parts.join('')
}

const SNOWFLAKE_PATH = snowflakePath()
const GLINT_PATH = 'M0 -7 Q 0.9 -0.9 7 0 Q 0.9 0.9 0 7 Q -0.9 0.9 -7 0 Q -0.9 -0.9 0 -7 Z'

const ICICLE_CLUSTERS: Array<{ x: number; shapes: Array<[number, number]> }> = [
  { x: 4, shapes: [[8, 5], [6, 10], [9, 6], [5, 8], [7, 4]] },
  { x: 86, shapes: [[9, 7], [6, 4], [8, 12], [7, 6], [5, 9], [8, 5]] },
  { x: 180, shapes: [[7, 5], [5, 8], [9, 6], [6, 11], [8, 4]] },
  { x: 268, shapes: [[8, 6], [6, 9], [7, 4], [9, 10], [6, 5]] },
  { x: 362, shapes: [[9, 8], [6, 5], [8, 11], [6, 7], [7, 4]] },
  { x: 452, shapes: [[8, 6], [6, 9], [7, 4], [9, 7], [6, 5]] },
]

function WinterIcicles() {
  const shapes: string[] = []
  for (const cluster of ICICLE_CLUSTERS) {
    let x = cluster.x
    for (const [width, depth] of cluster.shapes) {
      const tipX = x + width / 2
      shapes.push(
        `M${x} 0 Q ${(x + width * 0.36).toFixed(2)} ${(depth * 0.5).toFixed(2)} ${tipX} ${depth} Q ${(x + width * 0.64).toFixed(2)} ${(depth * 0.5).toFixed(2)} ${x + width} 0 Z`,
      )
      x += width
    }
  }

  return (
    <svg
      className="search-decor__icicles"
      viewBox="0 0 520 14"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="search-decor-icicle" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
          <stop offset="36%" stopColor="#d8efff" stopOpacity="0.9" />
          <stop offset="76%" stopColor="#a5d4fb" stopOpacity="0.58" />
          <stop offset="100%" stopColor="#7db8ee" stopOpacity="0.26" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="520" height="1.7" rx="0.85" fill="#e8f6ff" opacity="0.55" />
      <path d={shapes.join(' ')} fill="url(#search-decor-icicle)" />
    </svg>
  )
}

function Snowflake({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d={SNOWFLAKE_PATH} stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
      <circle cx="16" cy="16" r="1.5" fill="currentColor" />
    </svg>
  )
}

function Glint({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="-8 -8 16 16" aria-hidden="true">
      <path d={GLINT_PATH} fill="currentColor" />
    </svg>
  )
}

function WinterDecor() {
  return (
    <>
      <WinterIcicles />
      <Snowflake className="search-decor__flake search-decor__flake--1" />
      <Snowflake className="search-decor__flake search-decor__flake--2" />
      <Snowflake className="search-decor__flake search-decor__flake--3" />
      <Snowflake className="search-decor__flake search-decor__flake--4" />
      <Snowflake className="search-decor__flake search-decor__flake--5" />
      <Snowflake className="search-decor__flake search-decor__flake--6" />
      <Glint className="search-decor__glint search-decor__glint--1" />
      <Glint className="search-decor__glint search-decor__glint--2" />
    </>
  )
}

/* ------------------------------------------------------------ Halloween */

function MiniPumpkin({ className, uid }: { className: string; uid: string }) {
  const bodyId = `search-decor-pumpkin-body-${uid}`
  const stemId = `search-decor-pumpkin-stem-${uid}`

  return (
    <svg className={className} viewBox="0 0 40 38" aria-hidden="true">
      <defs>
        <radialGradient id={bodyId} cx="36%" cy="26%" r="82%">
          <stop offset="0%" stopColor="#ffc463" />
          <stop offset="46%" stopColor="#f28824" />
          <stop offset="100%" stopColor="#bb4f0e" />
        </radialGradient>
        <linearGradient id={stemId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#78973f" />
          <stop offset="100%" stopColor="#3c5a22" />
        </linearGradient>
      </defs>

      <path d="M27 8c4-1 6 1 6 4" fill="none" stroke="#5f7f35" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M20 9c3-4 8-5 12-4-2 4-6 6-10 6Z" fill="#4b7a2f" />
      <path d="M20 9c3-2 6-3 10-4" stroke="#8ab866" strokeWidth="0.6" fill="none" />
      <path d="M18 11c-.6-3.4.4-6.2 2.8-8.2l2.2 1.2c-1.8 2-2.6 4.3-2.2 7Z" fill={`url(#${stemId})`} />

      <ellipse cx="20" cy="24" rx="16" ry="12.5" fill={`url(#${bodyId})`} />
      <g fill="none" stroke="#a8460b" strokeWidth="1" strokeLinecap="round" opacity="0.5">
        <path d="M20 11.6c-6 4-6 20.8 0 24.8" />
        <path d="M20 11.6c6 4 6 20.8 0 24.8" />
        <path d="M20 11.6v24.8" opacity="0.35" />
      </g>
      <path
        d="M9.6 19.4c1.6-3.2 4.6-5 8-5.4"
        fill="none"
        stroke="#ffe0a0"
        strokeWidth="1.4"
        strokeLinecap="round"
        opacity="0.5"
      />

      <g fill="#2b1206" stroke="#ffcf70" strokeWidth="0.35" strokeOpacity="0.55">
        <path d="M10.4 21.6 15.2 18.2l1.6 4.6Z" />
        <path d="M29.6 21.6 24.8 18.2l-1.6 4.6Z" />
        <path d="M20 23.4 21.5 25.6h-3Z" />
        <path d="M10.8 26.4 14.4 31.4 17.2 28 20 32 22.8 28 25.6 31.4 29.2 26.4 23.2 28.2 20 26.6 16.8 28.2Z" />
      </g>
    </svg>
  )
}

function HalloweenDecor() {
  return (
    <>
      <MiniPumpkin className="search-decor__pumpkin search-decor__pumpkin--1" uid="a" />
      <MiniPumpkin className="search-decor__pumpkin search-decor__pumpkin--2" uid="b" />
      <MiniPumpkin className="search-decor__pumpkin search-decor__pumpkin--3" uid="c" />
    </>
  )
}

/* ---------------------------------------------------------- Thanksgiving */

const LEAF_PATH =
  'M16 3 18.2 8.6 21 6.4 20.4 10.4 26.4 9.2 23.6 13.6 29.6 15.4 24.2 18 26.8 22.6 20.8 20.8 19 25.4 16 22 13 25.4 11.2 20.8 5.2 22.6 7.8 18 2.4 15.4 8.4 13.6 5.6 9.2 11.6 10.4 11 6.4 13.8 8.6Z'

function MapleLeaf({
  className,
  uid,
  light,
  dark,
}: {
  className: string
  uid: string
  light: string
  dark: string
}) {
  const fillId = `search-decor-leaf-fill-${uid}`
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0%" stopColor={light} />
          <stop offset="100%" stopColor={dark} />
        </linearGradient>
      </defs>
      <path d={LEAF_PATH} fill={`url(#${fillId})`} />
      <path d="M16 22V29.5" stroke={dark} strokeWidth="1.6" strokeLinecap="round" />
      <g fill="none" stroke="#3a1605" strokeWidth="0.55" strokeLinecap="round" opacity="0.35">
        <path d="M16 22V7.5M16 17.5 10.5 12.8M16 17.5 21.5 12.8M16 20 9.6 16.4M16 20 22.4 16.4" />
      </g>
    </svg>
  )
}

function ThanksgivingDecor() {
  return (
    <>
      <MapleLeaf
        className="search-decor__leaf search-decor__leaf--1"
        uid="a"
        light="#f08a2c"
        dark="#c94f12"
      />
      <MapleLeaf
        className="search-decor__leaf search-decor__leaf--2"
        uid="b"
        light="#f2b64c"
        dark="#d3811d"
      />
      <MapleLeaf
        className="search-decor__leaf search-decor__leaf--3"
        uid="c"
        light="#d9541f"
        dark="#9c2c0e"
      />
      <MapleLeaf
        className="search-decor__leaf search-decor__leaf--4"
        uid="d"
        light="#e8a83a"
        dark="#b06a14"
      />
    </>
  )
}

export default function SearchDecor({ theme }: { theme: SeasonalThemeId | null }) {
  if (!theme) return null

  return (
    <div className="search-decor" aria-hidden="true">
      {theme === 'christmas' && <ChristmasLights />}
      {theme === 'winter' && <WinterDecor />}
      {theme === 'halloween' && <HalloweenDecor />}
      {theme === 'thanksgiving' && <ThanksgivingDecor />}
    </div>
  )
}
