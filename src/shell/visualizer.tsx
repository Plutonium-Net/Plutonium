import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useScheme } from '@/lib/scheme'
import { getAnalyser as getMusicAnalyser } from '@/features/lib/music/analyser'
import { getMusicPlayer, subscribeMusicPlayer } from '@/features/lib/music/player'
import { getAnalyser as getRadioAnalyser } from '@/features/lib/radio/analyser'
import { getRadioPlayer, subscribeRadioPlayer } from '@/features/lib/radio/player'

/* Full-width audio strip along the bottom of the wallpaper. Bars grow up from
   the bottom edge. It shows only while music or radio is playing, sits above
   the wallpaper, and stays under the window stage and the frame handles. */
export default function Visualizer() {
  const music = useSyncExternalStore(subscribeMusicPlayer, getMusicPlayer, getMusicPlayer)
  const radio = useSyncExternalStore(subscribeRadioPlayer, getRadioPlayer, getRadioPlayer)
  const scheme = useScheme()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const musicPlaying = music.state === 'playing'
  const radioPlaying = radio.state === 'playing'
  const active = musicPlaying || radioPlaying

  useEffect(() => {
    if (!active) return
    const canvas = canvasRef.current
    if (!canvas) return
    const rawContext = canvas.getContext('2d')
    if (!rawContext) return
    const context: CanvasRenderingContext2D = rawContext

    let frame = 0
    let width = 0
    let height = 0
    let levels: number[] = []
    let bands: number[] = []
    /* One loudness ceiling per bar, so quiet high bands still move. */
    let ceilings: number[] = []
    let colors = { primary: '#7cc4ff', tertiary: '#d0bcff' }
    let colorFrame = 0
    const data = new Uint8Array(256)

    function readColors() {
      if (!canvas) return
      const style = getComputedStyle(canvas)
      const primary = style.getPropertyValue('--primary').trim()
      const tertiary = style.getPropertyValue('--tertiary').trim()
      if (primary) colors = { primary, tertiary: tertiary || primary }
    }

    function resize() {
      if (!canvas) return
      const rect = canvas.getBoundingClientRect()
      const nextW = Math.max(1, Math.round(rect.width))
      const nextH = Math.max(1, Math.round(rect.height))
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(nextW * dpr)
      canvas.height = Math.round(nextH * dpr)
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      width = nextW
      height = nextH
      const count = Math.max(32, Math.min(160, Math.round(width / 12)))
      if (levels.length !== count) {
        levels = new Array<number>(count).fill(0)
        bands = new Array<number>(count).fill(0)
        ceilings = new Array<number>(count).fill(0.08)
      }
      readColors()
    }

    resize()
    window.addEventListener('resize', resize)

    function draw(time: number) {
      frame = requestAnimationFrame(draw)
      if (!width || !height) return
      colorFrame += 1
      if (colorFrame % 30 === 0) readColors()

      const analyser = musicPlaying ? getMusicAnalyser() : getRadioAnalyser()
      let live = false
      if (analyser) {
        analyser.getByteFrequencyData(data)
        for (let i = 0; i < data.length; i += 1) {
          if (data[i] > 2) {
            live = true
            break
          }
        }
      }

      const count = levels.length
      const maxBin = Math.min(data.length - 1, 144)
      for (let i = 0; i < count; i += 1) {
        let band = 0
        if (live) {
          /* Mirror from the centre: low notes in the middle, high notes at
             both edges. */
          const mid = (count - 1) / 2
          const pos = count > 1 ? Math.abs(i - mid) / mid : 0
          /* Low bands take more space than high bands, as on a true EQ. */
          const start = 1 + Math.floor(Math.pow(pos, 1.75) * (maxBin - 3))
          const span = Math.max(1, Math.floor((maxBin - 1) / count * (0.9 + pos * 0.9)))
          let sum = 0
          let n = 0
          for (let b = start; b < Math.min(data.length, start + span); b += 1) {
            sum += data[b]
            n += 1
          }
          band = n ? sum / n / 255 : 0
        } else {
          /* No readable levels: a slow wave keeps the strip alive. */
          const wave = 0.5 + 0.5 * Math.sin(time * 0.0019 - i * 0.19)
          band = 0.04 + wave * 0.09
        }
        bands[i] = band
      }

      /* Track each bar's own peak: rise fast, fall back slowly. */
      if (live) {
        for (let i = 0; i < count; i += 1) {
          if (bands[i] > ceilings[i]) ceilings[i] += (bands[i] - ceilings[i]) * 0.35
          else ceilings[i] = Math.max(0.05, ceilings[i] * 0.996)
        }
      }

      const maxH = Math.max(2, height - 4)
      const gap = Math.max(2, width / count * 0.32)
      const barW = Math.max(2, width / count - gap)
      const gradient = context.createLinearGradient(0, 0, width, 0)
      gradient.addColorStop(0, colors.primary)
      gradient.addColorStop(0.5, colors.tertiary)
      gradient.addColorStop(1, colors.primary)
      context.clearRect(0, 0, width, height)
      context.fillStyle = gradient

      for (let i = 0; i < count; i += 1) {
        /* Light touch of the neighbour bands keeps bars from flickering. */
        const before = bands[Math.max(0, i - 1)]
        const after = bands[Math.min(count - 1, i + 1)]
        const band = (before * 0.5 + bands[i] * 3 + after * 0.5) / 4
        /* Scale each bar to its own ceiling, then stretch the contrast: peaks
           reach the top while troughs drop low. */
        const normal = Math.min(1, Math.max(0, band / ceilings[i] - 0.06) / 0.94)
        const raw = live ? Math.pow(normal, 2.1) : Math.min(0.35, band * 2.2)
        const value = raw > levels[i] ? levels[i] + (raw - levels[i]) * 0.7 : levels[i] + (raw - levels[i]) * 0.22
        levels[i] = Math.max(0, Math.min(1, value))
        const h = Math.max(2, levels[i] * maxH)
        const x = i * (barW + gap) + gap / 2
        const y = height - h
        const radius = Math.min(barW / 2, h, 3)
        /* Rounded top, flat bottom that sits on the edge of the strip. */
        context.beginPath()
        context.moveTo(x, height)
        context.lineTo(x, y + radius)
        context.quadraticCurveTo(x, y, x + radius, y)
        context.lineTo(x + barW - radius, y)
        context.quadraticCurveTo(x + barW, y, x + barW, y + radius)
        context.lineTo(x + barW, height)
        context.closePath()
        context.fill()
      }
    }

    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
    }
  }, [active, musicPlaying, scheme])

  if (!active) return null

  return (
    <div className="visualizer" aria-hidden="true">
      <canvas ref={canvasRef} className="visualizer__canvas" />
    </div>
  )
}
