import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode, PointerEvent as ReactPointerEvent } from 'react'
import SplitFlapText from '@/components/split-flap-text/SplitFlapText'
import { usePerformance } from '@/hooks/use-performance'
import './quick-apps.css'

type AppItem = {
  id: string
  label: string
  description: string
  words: string[]
  href: string
  icon: ReactNode
}

const ITEMS: AppItem[] = [
  {
    id: 'games',
    label: 'Games',
    description:
      'Play browser and cloud games. Browse HTML games, curated picks, specialty games and more. Open cloud gaming from the same place.',
    words: ['GAMES'],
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
    id: 'ai',
    label: 'Artificial intelligence',
    description:
      'Chat with Stelena AI. Ask questions, generate images, upload files and use tools in one conversation. Your chats stay with your account.',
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
    id: 'music',
    label: 'Music',
    description:
      'Play music and live radio in one player. Browse songs, search artists, save playlists, read lyrics and tune into stations by genre.',
    words: ['MUSIC', 'RADIO'],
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
    description:
      'Open the soundboard and play sound clips. Search the sound library and use sounds to add fun to chats and hangouts.',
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
    id: 'social',
    label: 'Social',
    description:
      'Chats, members and calls in one place. Send encrypted direct messages, manage friends, set privacy and start voice calls.',
    words: ['SOCIAL'],
    href: 'pluto://social',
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
    id: 'media',
    label: 'Movies, TV and anime',
    description:
      'Watch movies, TV shows and anime. Search the media library, open a title for details and keep your viewing in one place.',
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
    description:
      'Run virtual machines in your browser. Open a VM, control it from Plutonium and keep your machines ready to use.',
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
    description:
      'Record, trim and share clips. Capture a game or proxied tab, cut the moment you want, download it or send it to a friend in chat. Clips are encrypted and saved online through Stelena.',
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
    id: 'drive',
    label: 'Drive',
    description:
      'Save files and folders to your account. Upload files, preview them on any device, share read-only links and see storage use across Drive, Clips, AI and chat files. Files are encrypted and stored through Stelena.',
    words: ['DRIVE'],
    href: 'pluto://drive',
    icon: (
      <>
        <rect x="3.2" y="5.4" width="17.6" height="13.2" rx="2.4" />
        <path d="M3.2 12.2h17.6" />
        <path d="M7 15.4h3.4" />
        <circle cx="16.6" cy="15.4" r="0.95" fill="currentColor" stroke="none" />
      </>
    ),
  },
  {
    id: 'ptransfer',
    label: 'pTransfer',
    description:
      'Send files between devices. Pick a file, share the code and enter it on your other device. The file moves directly, without an account.',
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
    description:
      'See Plutonium partners and communities. Browse partner groups, projects and Discord invites, then join the ones you like.',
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
  ['games', 'ai', 'vms'],
  ['music', 'media'],
  ['social', 'clips', 'drive', 'sounds', 'ptransfer'],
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
          <span className="quick-apps__tip">{active.description}</span>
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
