import { useEffect, useRef } from 'react'
import McPage from '@/components/mc-page/mc-page'
import TiltedCard, { TiltedCardLayer } from '@/components/tilted-card/tilted-card'
import './specialty-page.css'

type SpecialtyGame = {
  id: string
  name: string
  cover: string
  /* The client runs through McPage, which also syncs the account name and skin. */
  client?: boolean
  /* The game build. Empty until its link is added. */
  url?: string
}

const GAMES: SpecialtyGame[] = [
  {
    id: 'mc',
    name: 'Plutonium Client',
    cover: '/specialty/mc.png',
    client: true,
  },
  {
    id: 'rounds',
    name: 'ROUNDS',
    cover: '/specialty/rounds.jpg',
    url: 'https://rounds.plutoniumnet.work',
  },
  {
    id: 'subnautica',
    name: 'Subnautica',
    cover: '/specialty/subnautica.jpg',
    url: 'https://subnautica.plutoniumnet.work',
  },
  {
    id: 'gd',
    name: 'Geometry Dash',
    cover: '/specialty/gd.webp',
    url: 'https://gd.plutoniumnet.work',
  },
  {
    id: 'msc2',
    name: 'Madalin Stunt Cars 2',
    cover: '/specialty/msc2.webp',
    url: 'https://msc2.plutoniumnet.work',
  },
  {
    id: 'sm3',
    name: 'Scrap Metal 3',
    cover: '/specialty/sm3.webp',
    url: 'https://sm3.plutoniumnet.work',
  },
]

// A link can still name a game that has left the list. That link shows the
// list, so the shell keeps its top bar. Only a game that is really here takes
// the whole viewport.
export function isSpecialtyGame(id: string) {
  return GAMES.some((game) => game.id === id)
}

// Posted by a game's own quit button, the way the client posts it.
const BACK_MESSAGE = 'pluto:back-to-plutonium'

function openRoute(href: string) {
  window.dispatchEvent(new CustomEvent('plu:navigate', { detail: href }))
}

/* pluto://specialty: games that do not belong in the main catalog.
   A game opens on pluto://specialty#<id> and owns the whole screen, as the
   client does. Escape comes back to the list. */
export default function SpecialtyPage({ launchId = '' }: { launchId?: string }) {
  const active = GAMES.find((game) => game.id === launchId) ?? null
  const frameRef = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    if (!launchId) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      openRoute('pluto://specialty')
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [launchId])

  // A game can leave the same way the Escape key does. The client page has its
  // own listener; this one is for the games held in the plain frame.
  useEffect(() => {
    if (!active || active.client) return
    function onMessage(event: MessageEvent) {
      const frame = frameRef.current
      if (!frame || !frame.contentWindow || event.source !== frame.contentWindow) return
      if ((event.data as { type?: unknown } | null)?.type !== BACK_MESSAGE) return
      openRoute('pluto://specialty')
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [active])

  if (active) {
    return (
      <div className="specialty-page specialty-page--playing">
        {active.client ? (
          <McPage onBack={() => openRoute('pluto://specialty')} />
        ) : active.url ? (
          <iframe
            ref={frameRef}
            className="specialty-page__frame"
            src={active.url}
            title={active.name}
            allow="autoplay; fullscreen; gamepad; clipboard-read; clipboard-write"
          />
        ) : (
          <p className="specialty-page__note">This game has no link yet.</p>
        )}
      </div>
    )
  }

  return (
    <div className="specialty-page">
      <div className="specialty-page__scroll">
        <div className="specialty-page__inner">
          <header className="specialty-page__head">
            <h1 className="specialty-page__title">specialty games</h1>
            <p className="specialty-page__meta">{GAMES.length} games</p>
          </header>

          <div className="specialty-page__grid">
            {GAMES.map((game, index) => {
              const ready = Boolean(game.client || game.url)
              return (
                <div className="specialty-page__card" key={game.id}>
                  <TiltedCard
                    imageSrc={game.cover}
                    altText={game.name}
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
                    introDelay={index * 60}
                    onClick={ready ? () => openRoute(`pluto://specialty#${game.id}`) : undefined}
                  >
                    <TiltedCardLayer depth={26}>
                      <span className="specialty-page__card-label">
                        <span className="specialty-page__card-name">{game.name}</span>
                        {!ready && <span className="specialty-page__card-meta">Link coming soon</span>}
                      </span>
                    </TiltedCardLayer>
                  </TiltedCard>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
