import { useEffect, useState } from 'react'
import KaraokeLyrics from '@/components/music-page/karaoke-lyrics'
import { useMusicPlayer } from '@/hooks/use-music-player'
import { trackKey } from '@/lib/music/api'
import { fetchLyrics, type Lyrics } from '@/lib/music/lyrics'
import { seek, trackOf } from '@/lib/music/player'
import './home-lyrics.css'

/*
 * The same karaoke view the music page uses, pinned to the strip between the
 * pinned apps and the quick apps so a song keeps its words on the home screen.
 */
export default function HomeLyrics({ hidden = false }: { hidden?: boolean }) {
  const player = useMusicPlayer()
  const track = trackOf(player)
  const key = track ? trackKey(track) : null
  const [lyrics, setLyrics] = useState<Lyrics | null>(null)

  useEffect(() => {
    if (!track || !key) {
      setLyrics(null)
      return undefined
    }

    const controller = new AbortController()
    let alive = true
    setLyrics(null)
    fetchLyrics(track, controller.signal)
      .then((next) => {
        if (alive) setLyrics(next)
      })
      .catch(() => {})

    return () => {
      alive = false
      controller.abort()
    }
    // Lyrics are fetched once per track, not on every queue publish.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const lines = lyrics?.synced ?? []
  if (!track || !lines.length) return null

  /* Kept mounted while paused so the strip fades out instead of snapping. */
  const shown = !hidden && player.state === 'playing'

  return (
    <div className={`home-lyrics${shown ? '' : ' is-hidden'}`} aria-hidden={shown ? undefined : true}>
      <KaraokeLyrics lines={lines} position={player.position} playing={shown} onSeek={seek} />
    </div>
  )
}
