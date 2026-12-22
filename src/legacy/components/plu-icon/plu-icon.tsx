import type { ReactNode } from 'react'

export type PluIconName =
  | 'chat'
  | 'phone'
  | 'shield'
  | 'block'
  | 'unlock'
  | 'trash'
  | 'back'
  | 'lock'
  | 'friends'
  | 'user-plus'
  | 'user-x'
  | 'search'
  | 'send'
  | 'attach'
  | 'edit'
  | 'retry'
  | 'close'
  | 'check'
  | 'plus'
  | 'inbox'
  | 'eye'
  | 'activity'
  | 'download'
  | 'alert'
  | 'clock'

const ICONS: Record<PluIconName, ReactNode> = {
  chat: (
    <path d="M20.5 11.6a8 8 0 0 1-8.2 8 8.6 8.6 0 0 1-3.7-.8L3.8 20.5l1.7-4.7a8 8 0 1 1 15-4.2z" />
  ),
  phone: (
    <path d="M21.5 16.6v2.6a2 2 0 0 1-2.2 2 19.2 19.2 0 0 1-8.4-3 18.9 18.9 0 0 1-5.8-5.8 19.2 19.2 0 0 1-3-8.5 2 2 0 0 1 2-2.2h2.6a2 2 0 0 1 2 1.7c.1.8.3 1.6.6 2.4a2 2 0 0 1-.5 2.1L8.7 9.8a15.2 15.2 0 0 0 5.8 5.8l1.3-1.2a2 2 0 0 1 2.1-.5c.8.3 1.6.5 2.4.6a2 2 0 0 1 1.2 2.1z" />
  ),
  shield: (
    <>
      <path d="M12 21.5s7.5-3.7 7.5-9.4V4.8L12 2 4.5 4.8v7.3c0 5.7 7.5 9.4 7.5 9.4z" />
      <path d="m8.8 12 2.1 2.1 4.3-4.4" />
    </>
  ),
  block: (
    <>
      <circle cx="12" cy="12" r="8.7" />
      <path d="m5.8 5.8 12.4 12.4" />
    </>
  ),
  unlock: (
    <>
      <path d="M7 10.5V7a5 5 0 0 1 9.8-1" />
      <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
      <path d="M12 14.5v2.5" />
    </>
  ),
  trash: (
    <path d="M4 7h16M9 7V4.8h6V7M6.6 7l.8 12.2h9.2L17.4 7M10 11v4.8M14 11v4.8" />
  ),
  back: <path d="M19 12H5M11.5 18.5 5 12l6.5-6.5" />,
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8.2 10.5V7.2a3.8 3.8 0 0 1 7.6 0v3.3M12 14.5v2.5" />
    </>
  ),
  friends: (
    <>
      <path d="M15.5 20v-1.4a3.8 3.8 0 0 0-3.8-3.8H6.6a3.8 3.8 0 0 0-3.8 3.8V20" />
      <circle cx="9.2" cy="7.4" r="3.4" />
      <path d="M16.8 4.3a3.4 3.4 0 0 1 0 6.4M21.2 20v-1.4a3.8 3.8 0 0 0-2.9-3.7" />
    </>
  ),
  'user-plus': (
    <>
      <path d="M15 20v-1.4a3.8 3.8 0 0 0-3.8-3.8H6.4a3.8 3.8 0 0 0-3.8 3.8V20" />
      <circle cx="8.8" cy="7.4" r="3.4" />
      <path d="M19 8v6M16 11h6" />
    </>
  ),
  'user-x': (
    <>
      <path d="M15 20v-1.4a3.8 3.8 0 0 0-3.8-3.8H6.4a3.8 3.8 0 0 0-3.8 3.8V20" />
      <circle cx="8.8" cy="7.4" r="3.4" />
      <path d="m17 8.5 5 5M22 8.5l-5 5" />
    </>
  ),
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6.3" />
      <path d="m15.5 15.5 4.3 4.3" />
    </>
  ),
  send: <path d="M21 3 11.4 21l-2.2-7.2L2 11.6 21 3ZM9.2 13.8l4.2-4.2" />,
  attach: (
    <path d="m20.4 11.2-8.8 8.8a5.7 5.7 0 0 1-8-8l9-9a3.8 3.8 0 0 1 5.4 5.4l-9 9a1.9 1.9 0 0 1-2.7-2.7l8.1-8.1" />
  ),
  edit: <path d="M4 20h4l10.4-10.4a2.1 2.1 0 0 0-4-4L4 16v4ZM13.4 6.6l4 4" />,
  retry: <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4.5v4.8h-4.8" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m5 12.6 4.3 4.3L19 6.8" />,
  plus: <path d="M12 5.5v13M5.5 12h13" />,
  inbox: (
    <>
      <path d="M4 13.2 6.2 5.5h11.6L20 13.2v5.3H4z" />
      <path d="M4 13.2h4.8l1 2h4.4l1-2H20" />
    </>
  ),
  eye: (
    <>
      <path d="M2.8 12s3.4-6 9.2-6 9.2 6 9.2 6-3.4 6-9.2 6-9.2-6-9.2-6z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  activity: <path d="M3 12h4l2.4-6 4.5 12 2-6H21" />,
  download: <path d="M12 4v10.5M7.8 10.8 12 15l4.2-4.2M5 19.5h14" />,
  alert: (
    <>
      <path d="M12 3.8 21 19.5H3L12 3.8z" />
      <path d="M12 9.5v4.5M12 16.6v.4" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
}

export default function PluIcon({
  name,
  size = 16,
  className = '',
}: {
  name: PluIconName
  size?: number
  className?: string
}) {
  return (
    <svg
      className={`plu-icon${className ? ` ${className}` : ''}`}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICONS[name]}
    </svg>
  )
}
