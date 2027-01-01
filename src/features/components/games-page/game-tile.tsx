import type { ReactNode } from 'react'
import TiltedCard, { TiltedCardLayer } from '@/features/components/tilted-card/tilted-card'
import './game-tile.css'

const GAMEPAD_ICON = (
  <>
    <rect x="3" y="7" width="18" height="10" rx="3" />
    <path d="M8 10v4M6 12h4" />
    <path d="M16 11.5h.01M18 13.5h.01" />
  </>
)

/** A tilted game cover like the specialty page, scaled down for the games hub. */
export default function GameTile({
  name,
  image,
  meta,
  art,
  onClick,
  index = 0,
}: {
  name: string
  image?: string
  meta?: string
  art?: ReactNode
  onClick?: () => void
  index?: number
}) {
  return (
    <div className="game-tile">
      <TiltedCard
        imageSrc={image || undefined}
        altText={name}
        containerWidth="100%"
        containerHeight="100%"
        imageWidth="100%"
        imageHeight="100%"
        radius={12}
        rotateAmplitude={7}
        scaleOnHover={1.03}
        smoothness={0}
        glare={0.28}
        shadow={0.25}
        parallax={0.5}
        introDelay={Math.min(index, 8) * 40}
        onClick={onClick}
      >
        {!image && (
          <span className="game-tile__art" aria-hidden="true">
            <svg viewBox="0 0 24 24">{art ?? GAMEPAD_ICON}</svg>
          </span>
        )}
        <TiltedCardLayer depth={20}>
          <span className="game-tile__label">
            <span className="game-tile__name">{name}</span>
            {meta && <span className="game-tile__meta">{meta}</span>}
          </span>
        </TiltedCardLayer>
      </TiltedCard>
    </div>
  )
}
