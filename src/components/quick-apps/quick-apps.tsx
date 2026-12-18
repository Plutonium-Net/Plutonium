import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode, PointerEvent as ReactPointerEvent } from 'react'
import SplitFlapText from '@/components/split-flap-text/SplitFlapText'
import { usePerformance } from '@/hooks/use-performance'
import './quick-apps.css'

type AppItem = {
  id: string
  label: string
  words: string[]
  href: string
  icon: ReactNode
}

const ITEMS: AppItem[] = [
  {
    id: 'games',
    label: 'Browser games',
    words: ['BROWSER GAMES'],
    href: 'pluto://games',
    icon: (
      <>
        <line x1="6" x2="10" y1="11" y2="11" />
        <line x1="8" x2="8" y1="9" y2="13" />
        <line x1="15" x2="15.01" y1="12" y2="12" />
        <line x1="18" x2="18.01" y1="10" y2="10" />
        <path d="M17.32 5H6.68a4 4 0 0 0-3.98 3.59c-.01.05-.01.1-.02.15C2.6 9.42 2 14.46 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.41-1.41A2 2 0 0 1 9.83 16h4.34a2 2 0 0 1 1.42.59L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.54-.6-6.58-.68-7.26a4 4 0 0 0-4-3.74Z" />
      </>
    ),
  },
  {
    id: 'specialty',
    label: 'Specialty Games',
    words: ['SPECIALTY GAMES'],
    href: 'pluto://specialty',
    // A five-point star.
    icon: (
      <path d="M12 3.4l2.6 5.6 6.1.8-4.5 4.3 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.3 9.8l6.1-.8z" />
    ),
  },
  {
    id: 'ai',
    label: 'Artificial intelligence',
    words: ['ARTIFICIAL INTELLIGENCE'],
    href: 'pluto://ai',
    icon: (
      <>
        <path d="M12 3 10.1 8.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
        <path d="M5 3v4" />
        <path d="M19 17v4" />
        <path d="M3 5h4" />
        <path d="M17 19h4" />
      </>
    ),
  },
  {
    id: 'cloud-gaming',
    label: 'Cloud gaming',
    words: ['CLOUD GAMING'],
    href: 'pluto://cloud-gaming',
    icon: (
      <>
        <path d="M7 18a4.5 4.5 0 0 1-.45-8.97A6 6 0 0 1 18.2 9.4 3.8 3.8 0 0 1 17.5 18" />
        <path d="M10.4 11.6 14.8 13.8 10.4 16z" />
      </>
    ),
  },
  {
    id: 'playables',
    label: 'Playables',
    words: ['PLAYABLES'],
    href: 'pluto://playables',
    icon: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="4.5" />
        <path d="M8.5 8.5h.01M15.5 15.5h.01M15.5 8.5h.01M8.5 15.5h.01" />
      </>
    ),
  },
  {
    id: 'radio',
    label: 'Radio',
    words: ['RADIO'],
    href: 'pluto://radio',
    icon: (
      <>
        <rect x="2.5" y="7.5" width="19" height="12.5" rx="2.5" />
        <path d="m7 7.5 8.7-4.3" />
        <circle cx="8" cy="13.8" r="2.6" />
        <path d="M13.6 11.6h4.4M13.6 14h4.4M13.6 16.4h4.4" />
      </>
    ),
  },
  {
    id: 'music',
    label: 'Music',
    words: ['MUSIC'],
    href: 'pluto://music',
    icon: (
      <>
        <path d="M9.2 18.2V5.6l9.6-1.9v12.5" />
        <circle cx="6.6" cy="18.4" r="2.6" />
        <circle cx="16.2" cy="16.2" r="2.6" />
      </>
    ),
  },
  {
    id: 'sounds',
    label: 'Soundboard',
    words: ['SOUNDBOARD'],
    href: 'pluto://sounds',
    icon: (
      <>
        <rect x="2.5" y="4" width="19" height="16" rx="4" />
        <path d="M6.4 12v.01M9.2 9.2v5.6M12 7v10M14.8 9.8v4.4M17.6 11.4v1.2" />
      </>
    ),
  },
  {
    id: 'chat',
    label: 'Encrypted chat',
    words: ['ENCRYPTED CHAT'],
    href: 'pluto://chat',
    icon: (
      <>
        <path d="M20.5 11.6a8.5 8.5 0 0 1-8.5 8.5 8.9 8.9 0 0 1-3.8-.85L4 21l1.75-4.2A8.5 8.5 0 1 1 20.5 11.6Z" />
        <path d="M9.2 11.2h5.6M9.2 14.2h3.4" />
      </>
    ),
  },
  {
    id: 'members',
    label: 'Members',
    words: ['MEMBERS'],
    href: 'pluto://members',
    icon: (
      <>
        <circle cx="9" cy="8" r="3.2" />
        <path d="M2.8 19a6.2 6.2 0 0 1 12.4 0" />
        <path d="M15.5 5.2a3.2 3.2 0 0 1 0 5.6" />
        <path d="M17.4 13.4A5.6 5.6 0 0 1 21.2 19" />
      </>
    ),
  },
  {
    id: 'phone',
    label: 'Phone',
    words: ['PHONE'],
    href: 'pluto://phone',
    icon: (
      <g transform="translate(12 12) scale(0.8) translate(-12 -12)">
        <path d="M21.5 16.6v2.6a2 2 0 0 1-2.2 2 19.2 19.2 0 0 1-8.4-3 18.9 18.9 0 0 1-5.8-5.8 19.2 19.2 0 0 1-3-8.5 2 2 0 0 1 2-2.2h2.6a2 2 0 0 1 2 1.7c.1.8.3 1.6.6 2.4a2 2 0 0 1-.5 2.1L8.7 9.8a15.2 15.2 0 0 0 5.8 5.8l1.3-1.2a2 2 0 0 1 2.1-.5c.8.3 1.6.5 2.4.6a2 2 0 0 1 1.2 2.1z" />
      </g>
    ),
  },
  {
    id: 'media',
    label: 'Movies, TV and anime',
    words: ['MOVIES, TELEVISION, ANIME'],
    href: 'pluto://media',
    icon: (
      <>
        <circle cx="12" cy="12" r="9.5" />
        <path d="M10 8.4 16 12l-6 3.6Z" />
      </>
    ),
  },
  {
    id: 'vms',
    label: 'Virtual machines',
    words: ['VIRTUAL MACHINES'],
    href: 'pluto://vms',
    icon: (
      <>
        <rect width="20" height="8" x="2" y="2" rx="2" />
        <rect width="20" height="8" x="2" y="14" rx="2" />
        <path d="M6 6h.01" />
        <path d="M6 18h.01" />
      </>
    ),
  },
  {
    id: 'clips',
    label: 'Clips',
    words: ['CLIPS'],
    href: 'pluto://clips',
    icon: (
      <>
        <rect x="3" y="4.5" width="18" height="15" rx="3" />
        <path d="M7.5 4.5v15M16.5 4.5v15M3 9.5h4.5M3 14.5h4.5M16.5 9.5H21M16.5 14.5H21" />
      </>
    ),
  },
  {
    id: 'ptransfer',
    label: 'pTransfer',
    words: ['PTRANSFER'],
    href: 'pluto://ptransfer',
    icon: (
      <>
        <path d="M17 3v18" />
        <path d="m13 17 4 4 4-4" />
        <path d="M7 21V3m-4 4 4-4 4 4" />
      </>
    ),
  },
  {
    id: 'partners',
    label: 'Partners',
    words: ['PARTNERS'],
    href: 'pluto://partners',
    icon: (
      <>
        <path d="m11 17 2 2a1 1 0 1 0 3-3" />
        <path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4" />
        <path d="m21 3 1 11h-2" />
        <path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3" />
        <path d="M3 4h8" />
      </>
    ),
  },
]

const PILL_IDS: string[][] = [
  ['games', 'specialty', 'playables', 'cloud-gaming', 'ai', 'vms'],
  ['music', 'radio', 'media'],
  ['chat', 'members', 'phone', 'clips', 'sounds', 'ptransfer'],
  ['partners'],
]

const PILL_LABELS = ['Interact', 'Entertain', 'Empower', 'Partners']

// The same cursor magnification the pins row uses: a bell of influence around
// the pointer that scales each button, lifts it and pushes its neighbours away.
const MAGNIFY = 0.35
const FALLOFF = 96
const SPREAD = 0.38
const ARC = 0.4
const TAU = 0.075
const SETTLED = 0.0015

type Pose = { scale: number; shift: number; lift: number }
const REST: Pose = { scale: 1, shift: 0, lift: 0 }

const BY_ID = new Map(ITEMS.map((item) => [item.id, item]))
const PILLS = PILL_IDS.map((ids) => ids.map((id) => BY_ID.get(id)).filter((item) => item !== undefined))

export default function QuickApps({ onOpen, hidden = false }: { onOpen: (href: string) => void; hidden?: boolean }) {
  const performance = usePerformance()
  const [hovered, setHovered] = useState<string | null>(null)
  const rowRef = useRef<HTMLDivElement>(null)
  const targetsRef = useRef<Pose[]>([])
  const posesRef = useRef<Pose[]>([])
  const frameRef = useRef<number | null>(null)
  const lastRef = useRef(0)
  const active = ITEMS.find((item) => item.id === hovered) ?? null
  // Performance Mode keeps the hover label, but as plain text instead of the animated tiles.
  const labelEffectOff = performance.enabled && performance.features.animations

  const label = (id: string) => setHovered((current) => (current === id ? current : id))
  const clear = (id: string) => setHovered((current) => (current === id ? null : current))

  const buttons = () =>
    Array.from(rowRef.current?.querySelectorAll<HTMLButtonElement>('.quick-apps__btn') ?? [])

  const step = useCallback((now: number) => {
    const elapsed = lastRef.current ? Math.min((now - lastRef.current) / 1000, 0.05) : 1 / 60
    lastRef.current = now
    const ease = 1 - Math.exp(-elapsed / TAU)
    let moving = false

    buttons().forEach((button, index) => {
      const target = targetsRef.current[index] ?? REST
      const pose = posesRef.current[index] ?? { ...REST }

      pose.scale += (target.scale - pose.scale) * ease
      pose.shift += (target.shift - pose.shift) * ease
      pose.lift += (target.lift - pose.lift) * ease

      const close =
        Math.abs(target.scale - pose.scale) < SETTLED &&
        Math.abs(target.shift - pose.shift) < SETTLED * 100 &&
        Math.abs(target.lift - pose.lift) < SETTLED * 100

      if (close) {
        pose.scale = target.scale
        pose.shift = target.shift
        pose.lift = target.lift
      } else {
        moving = true
      }

      posesRef.current[index] = pose
      button.style.setProperty('--pin-scale', pose.scale.toFixed(4))
      button.style.setProperty('--pin-shift', `${pose.shift.toFixed(2)}px`)
      button.style.setProperty('--pin-lift', `${pose.lift.toFixed(2)}px`)
    })

    frameRef.current = moving ? requestAnimationFrame(step) : null
    if (!moving) lastRef.current = 0
  }, [])

  const ensureFrame = useCallback(() => {
    if (frameRef.current !== null) return
    lastRef.current = 0
    frameRef.current = requestAnimationFrame(step)
  }, [step])

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const row = rowRef.current
    if (!row) return
    const rowRect = row.getBoundingClientRect()
    const pointerX = event.clientX - rowRect.left
    const pointerY = event.clientY - rowRect.top

    buttons().forEach((button, index) => {
      const centerX = button.offsetLeft + button.offsetWidth / 2
      const centerY = button.offsetTop + button.offsetHeight / 2
      const across = pointerX - centerX
      const down = pointerY - centerY
      const weight = Math.exp(-((across / FALLOFF) ** 2)) * Math.exp(-((down / (FALLOFF * 0.8)) ** 2))
      const scale = 1 + MAGNIFY * weight
      const rise = (scale - 1) * button.offsetHeight * ARC

      targetsRef.current[index] = {
        scale,
        shift: -Math.sign(across) * rise * SPREAD,
        lift: -rise,
      }
    })

    ensureFrame()
  }

  function resetRow() {
    const count = buttons().length
    targetsRef.current = Array.from({ length: count }, () => REST)
    ensureFrame()
  }

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    },
    [],
  )

  const renderItem = (item: AppItem) => (
    <button
      key={item.id}
      type="button"
      className="quick-apps__btn"
      aria-label={item.label}
      onClick={() => onOpen(item.href)}
      onPointerEnter={() => label(item.id)}
      onPointerLeave={() => clear(item.id)}
      onFocus={() => label(item.id)}
      onBlur={() => clear(item.id)}
    >
      <svg
        className="quick-apps__icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {item.icon}
      </svg>
    </button>
  )

  return (
    <nav className={`quick-apps${hidden ? ' is-hidden' : ''}`} aria-label="Pages" aria-hidden={hidden || undefined}>
      <div
        className="quick-apps__row"
        ref={rowRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={resetRow}
        onPointerCancel={resetRow}
        onPointerOut={(event) => {
          const next = event.relatedTarget as Node | null
          if (!next || !event.currentTarget.contains(next)) resetRow()
        }}
      >
        {PILLS.map((group, index) => (
          <Fragment key={PILL_LABELS[index]}>
            {index > 0 && (
              <span className="quick-apps__sep" aria-hidden="true">
                ⋅
              </span>
            )}
            <div className="quick-apps__group">
              <div className="quick-apps__buttons" role="group" aria-label={PILL_LABELS[index]}>
                {group.map(renderItem)}
              </div>
            </div>
          </Fragment>
        ))}
      </div>
      {active && (
        <span className="quick-apps__label" aria-hidden="true">
          {labelEffectOff ? (
            <span className="quick-apps__label-text">{active.words.join(' ')}</span>
          ) : (
            <SplitFlapText
              key={active.id}
              words={active.words}
              flipDuration={0.07}
              stagger={0.012}
              cycleDelay={1500}
              charset="alphanumeric"
              flipsPerChar={1}
              order="center"
              align="center"
              tileStyle="minimal"
              tileColor="var(--plu-height-2)"
              textColor="var(--plu-highlight)"
              glare={0}
              depth={0.6}
              tileRadius={6}
              gap={2}
              fontSize={12}
              padTo={active.words.reduce((max, word) => Math.max(max, word.length), 1)}
              loop={active.words.length > 1}
              intro
            />
          )}
        </span>
      )}
    </nav>
  )
}
