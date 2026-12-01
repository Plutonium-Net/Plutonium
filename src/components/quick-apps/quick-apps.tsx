import { useState } from 'react'
import type { ReactNode } from 'react'
import PillGlass from '@/components/glass-pill/pill-glass'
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
    id: 'mc',
    label: 'Plutonium Client',
    words: ['PLUTONIUM CLIENT'],
    href: 'pluto://mc',
    // The Minecraft grass block, white only. Every face is a 16x16 texture
    // grid sheared into the isometric projection (the same block the game
    // draws, just without colour), graded light on top to dark on the right so
    // the cube still reads as solid.
    icon: (
      <g transform="translate(0.35 0.35) scale(0.72)">
        <defs>
          {/* stroke="none" matters: these cells inherit the 1.6 stroke of the
              icon, which is larger than a cell and would paint pure white. */}
          {/* A 4x4 tile of texture pixels, repeated across each 16x16 face:
              sparse speckle rather than a checker, which moires at small sizes. */}
          <pattern id="pluto-mc-cell" width="4" height="4" patternUnits="userSpaceOnUse">
            <rect x="0" y="1" width="1" height="1" fill="currentColor" fillOpacity="0.3" stroke="none" />
            <rect x="2" y="0" width="1" height="1" fill="currentColor" fillOpacity="0.24" stroke="none" />
            <rect x="3" y="2" width="1" height="1" fill="currentColor" fillOpacity="0.3" stroke="none" />
            <rect x="1" y="3" width="1" height="1" fill="currentColor" fillOpacity="0.26" stroke="none" />
            <rect x="2" y="2" width="1" height="1" fill="currentColor" fillOpacity="0.16" stroke="none" />
          </pattern>
          <linearGradient id="pluto-mc-top" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="1" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.88" />
          </linearGradient>
          <linearGradient id="pluto-mc-left" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.52" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.36" />
          </linearGradient>
          <linearGradient id="pluto-mc-right" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.3" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.17" />
          </linearGradient>
        </defs>
        <g transform="matrix(1 0.5 0 1 0 8)">
          <rect width="16" height="16" fill="url(#pluto-mc-left)" stroke="none" />
          <rect width="16" height="16" fill="url(#pluto-mc-cell)" stroke="none" />
        </g>
        <g transform="matrix(1 -0.5 0 1 16 16)">
          <rect width="16" height="16" fill="url(#pluto-mc-right)" stroke="none" />
          <rect width="16" height="16" fill="url(#pluto-mc-cell)" stroke="none" />
        </g>
        <g transform="matrix(1 0.5 -1 0.5 16 0)">
          <rect width="16" height="16" fill="url(#pluto-mc-top)" stroke="none" />
          <rect width="16" height="16" fill="url(#pluto-mc-cell)" stroke="none" />
        </g>
        <path
          d="M16 0 32 8v16L16 32 0 24V8Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="miter"
        />
        <path d="M0 8 16 16l16-8M16 16v16" fill="none" stroke="currentColor" strokeWidth="0.9" />
      </g>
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
    id: 'apps',
    label: 'Applications',
    words: ['APPLICATIONS'],
    href: 'pluto://apps',
    icon: (
      <>
        <rect width="7" height="7" x="3" y="3" rx="1.4" />
        <rect width="7" height="7" x="14" y="3" rx="1.4" />
        <rect width="7" height="7" x="14" y="14" rx="1.4" />
        <rect width="7" height="7" x="3" y="14" rx="1.4" />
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
]

const PILL_IDS: string[][] = [
  ['games', 'mc', 'playables', 'cloud-gaming', 'ai', 'vms'],
  ['radio', 'media'],
  ['chat', 'clips', 'apps', 'ptransfer'],
]

const PILL_LABELS = ['Interact', 'Entertain', 'Empower']

const BY_ID = new Map(ITEMS.map((item) => [item.id, item]))
const PILLS = PILL_IDS.map((ids) => ids.map((id) => BY_ID.get(id)).filter((item) => item !== undefined))

export default function QuickApps({ onOpen, hidden = false }: { onOpen: (href: string) => void; hidden?: boolean }) {
  const performance = usePerformance()
  const [hovered, setHovered] = useState<string | null>(null)
  const active = ITEMS.find((item) => item.id === hovered) ?? null
  // Performance Mode keeps the hover label, but as plain text instead of the animated tiles.
  const labelEffectOff = performance.enabled && performance.features.animations

  const label = (id: string) => setHovered((current) => (current === id ? current : id))
  const clear = (id: string) => setHovered((current) => (current === id ? null : current))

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
      <div className="quick-apps__row">
        {PILLS.map((group, index) => (
          <div className="quick-apps__group" key={PILL_LABELS[index]}>
            <div className="quick-apps__pill" role="group" aria-label={PILL_LABELS[index]}>
              <PillGlass />
              {group.map(renderItem)}
            </div>
            <span className="quick-apps__caption">{PILL_LABELS[index]}</span>
          </div>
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
              flipsPerChar={3}
              order="center"
              align="center"
              tileStyle="minimal"
              tileColor="#111827"
              textColor="currentColor"
              glare={0}
              depth={0.6}
              tileRadius={8}
              gap={1}
              fontSize={10}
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
