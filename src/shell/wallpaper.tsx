import { useScheme } from '@/lib/scheme'

/* One wallpaper per scheme. Schemes without their own picture use road.jpg. */
const WALLPAPERS: Record<string, string> = {
  'catppuccin-mocha': '/wallpapers/mocha.png',
  'orange-grey': '/wallpapers/orange-grey.png',
  black: '/wallpapers/black.png',
  'crimson-blood': '/wallpapers/red.jpg',
}

/* The image for a scheme. The lock screen uses it full screen too. */
export function wallpaperSrc(scheme: string) {
  return WALLPAPERS[scheme] ?? '/wallpapers/road.jpg'
}

export default function Wallpaper() {
  const scheme = useScheme()
  const src = wallpaperSrc(scheme)
  return (
    <div className="wallpaper" aria-hidden="true">
      <img className="wallpaper__img" src={src} alt="" draggable={false} />
    </div>
  )
}
