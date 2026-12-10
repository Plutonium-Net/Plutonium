import { useEffect, useState } from 'react'
import './home-socials.css'

/* The real full-colour brand marks, served by the Iconify CDN. Instagram keeps
   its gradient tile, which the flat logo sets do not have. */
const LINKS = [
  {
    id: 'instagram',
    label: 'Instagram',
    href: 'https://www.instagram.com/plutoniumnet.work',
    src: 'https://api.iconify.design/skill-icons/instagram.svg',
  },
  {
    id: 'discord',
    label: 'Discord',
    href: 'https://discord.gg/R3dJ7hpUXX',
    src: 'https://api.iconify.design/skill-icons/discord.svg',
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    href: 'https://www.tiktok.com/@plutoniumnetwrk',
    src: 'https://api.iconify.design/logos/tiktok-icon.svg',
  },
]

export default function HomeSocials({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const [date, setDate] = useState(() =>
    new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
  )

  useEffect(() => {
    const id = window.setInterval(
      () => setDate(new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })),
      60_000,
    )
    return () => window.clearInterval(id)
  }, [])

  return (
    <nav className="home-socials" aria-label="Plutonium on social media">
      <div className="home-socials__group">
        <span className="home-socials__date">{date}</span>
        {LINKS.map((link) => (
        <a
          key={link.id}
          className="home-socials__link"
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={link.label}
          title={link.label}
        >
          <img
            className="home-socials__icon"
            src={link.src}
            alt=""
            width={22}
            height={22}
            loading="lazy"
            draggable={false}
            />
          </a>
        ))}
      </div>
      <button
        type="button"
        className="home-socials__cog"
        aria-label="Settings"
        title="Settings"
        onClick={onOpenSettings}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3.2" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 8.9 4.6a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 8.9v.09A1.7 1.7 0 0 0 20.96 10H21a2 2 0 1 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15z" />
        </svg>
      </button>
    </nav>
  )
}
