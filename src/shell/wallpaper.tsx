import { useSyncExternalStore } from 'react'
import { useScheme } from '@/lib/scheme'
import { getWallpaperEngineState, subscribeWallpaperEngine } from '@/lib/wallpaper-engine'

/* One wallpaper per scheme. Schemes without their own picture use road.jpg. */
const WALLPAPERS: Record<string, string> = {
  'catppuccin-mocha': '/wallpapers/mocha.png',
  'orange-grey': '/wallpapers/orange-grey.png',
  black: '/wallpapers/black.png',
  'crimson-blood': '/wallpapers/red.jpg',
  'verdant-eclipse': '/wallpapers/verdant-eclipse.jpg',
  'sapphire-void': '/wallpapers/sapphire-void.jpg',
  'rose-quartz-noir': '/wallpapers/rose-quartz-noir.jpg',
  'amber-nocturne': '/wallpapers/amber-nocturne.jpg',
  'argent-teal': '/wallpapers/argent-teal.jpg',
}

/* Schemes whose wallpaper is a looping video instead of a picture. */
const WALLPAPER_VIDEOS: Record<string, string> = {
  'cunning-beauty': '/wallpapers/cunning-beauty.mp4',
}

/* The image for a scheme. The lock screen uses it full screen too. */
export function wallpaperSrc(scheme: string) {
  return WALLPAPERS[scheme] ?? '/wallpapers/road.jpg'
}

/* The video for a scheme, if it has one. */
export function wallpaperVideo(scheme: string) {
  return WALLPAPER_VIDEOS[scheme] ?? null
}

export default function Wallpaper() {
  const scheme = useScheme()
  const engine = useSyncExternalStore(subscribeWallpaperEngine, getWallpaperEngineState, getWallpaperEngineState)
  if (engine.wallpaperUrl) {
    return (
      <div className="wallpaper" aria-hidden="true">
        <img className="wallpaper__img" src={engine.wallpaperUrl} alt="" draggable={false} />
      </div>
    )
  }
  const video = wallpaperVideo(scheme)
  return (
    <div className="wallpaper" aria-hidden="true">
      {video ? (
        <video className="wallpaper__img" src={video} autoPlay muted loop playsInline />
      ) : (
        <img className="wallpaper__img" src={wallpaperSrc(scheme)} alt="" draggable={false} />
      )}
    </div>
  )
}
