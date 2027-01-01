import type { CSSProperties, ReactNode } from 'react'
import './profile-avatar.css'

const PALETTES: [string, string, string][] = [
  ['#6d5dfc', '#8b5cf6', '#d946ef'],
  ['#0ea5e9', '#2563eb', '#4f46e5'],
  ['#14b8a6', '#0d9488', '#0f766e'],
  ['#f97316', '#ef4444', '#be123c'],
  ['#ec4899', '#db2777', '#9333ea'],
  ['#65a30d', '#16a34a', '#0d9488'],
  ['#f59e0b', '#ea580c', '#dc2626'],
  ['#38bdf8', '#6366f1', '#a855f7'],
  ['#84cc16', '#22c55e', '#0ea5e9'],
  ['#fb7185', '#f43f5e', '#7c3aed'],
]

const ART: ReactNode[] = [
  <>
    <circle cx="52" cy="12" r="22" fill="rgba(255,255,255,0.16)" />
    <circle cx="8" cy="58" r="20" fill="rgba(0,0,0,0.12)" />
    <path d="M-4 44 C 16 32, 34 56, 68 36 L68 68 L-4 68 Z" fill="rgba(255,255,255,0.10)" />
  </>,
  <>
    <path d="M-8 50 L44 -8 L64 -8 L12 50 Z" fill="rgba(255,255,255,0.14)" />
    <circle cx="52" cy="48" r="14" fill="rgba(0,0,0,0.14)" />
    <circle cx="14" cy="14" r="5" fill="rgba(255,255,255,0.28)" />
  </>,
  <>
    <circle cx="32" cy="32" r="26" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="8" />
    <circle cx="32" cy="32" r="12" fill="rgba(0,0,0,0.12)" />
    <circle cx="56" cy="10" r="10" fill="rgba(255,255,255,0.18)" />
  </>,
  <>
    <path d="M0 0 H64 V26 C46 38, 18 14, 0 28 Z" fill="rgba(255,255,255,0.16)" />
    <path d="M0 64 V42 C20 30, 44 54, 64 40 V64 Z" fill="rgba(0,0,0,0.14)" />
    <circle cx="48" cy="46" r="6" fill="rgba(255,255,255,0.22)" />
  </>,
]

function hashString(input: string) {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function initials(name: string, handle: string) {
  const source = (name || handle || '?').trim()
  const parts = source.split(/\s+/).filter(Boolean)
  const letters =
    parts.length > 1
      ? `${Array.from(parts[0])[0] ?? ''}${Array.from(parts[1])[0] ?? ''}`
      : Array.from(source).slice(0, 2).join('')
  return letters.toUpperCase() || '?'
}

export default function ProfileAvatar({
  photoUrl,
  name = '',
  handle = '',
  size = 34,
  fill = false,
  className = '',
}: {
  photoUrl?: string
  name?: string
  handle?: string
  size?: number
  fill?: boolean
  className?: string
}) {
  const seed = (handle || name || 'user').trim().toLowerCase()
  const palette = PALETTES[hashString(seed) % PALETTES.length]
  const art = ART[hashString(`${seed}:art`) % ART.length]
  const style = {
    ...(fill ? {} : { '--avatar-size': `${size}px` }),
    '--avatar-a': palette[0],
    '--avatar-b': palette[1],
    '--avatar-c': palette[2],
  } as CSSProperties

  return (
    <span
      className={`profile-avatar${fill ? ' is-fill' : ''}${
        photoUrl ? '' : ' profile-avatar--generated'
      }${className ? ` ${className}` : ''}`}
      style={style}
      aria-hidden="true"
    >
      {photoUrl ? (
        <img src={photoUrl} alt="" draggable={false} />
      ) : (
        <>
          <svg className="profile-avatar__art" viewBox="0 0 64 64" preserveAspectRatio="none" aria-hidden="true">
            {art}
          </svg>
          <span className="profile-avatar__initials">{initials(name, handle)}</span>
        </>
      )}
    </span>
  )
}
