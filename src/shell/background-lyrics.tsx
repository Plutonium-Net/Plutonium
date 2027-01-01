import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMusicPlayer } from '@/features/hooks/use-music-player'
import { trackOf } from '@/features/lib/music/player'
import { trackKey } from '@/features/lib/music/api'
import { fetchLyrics, type LyricLine } from '@/features/lib/music/lyrics'

/* Lyrics painted on the wallpaper while music plays. The current line sits
   big in the lower part of the desktop, the line before and after fade around
   it, and sung letters fill with the scheme accent. Sits above the wallpaper
   and visualizer, below the window stage, so it never covers a window. */

const LEAD = 0.2
const DUST_TTL = 2300
const PAD_X = 32
const PAD_UP = 190
const PAD_DOWN = 24
const MAX_PARTICLES = 12000

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value))
}

/* How many letters of the line are sung at this time (fractional). */
function sungChars(line: LyricLine, nextTime: number | null, at: number) {
  const total = Array.from(line.text).length
  if (!total) return 0
  if (line.words?.length) {
    let count = 0
    for (let i = 0; i < line.words.length; i += 1) {
      const word = line.words[i]
      const len = Array.from(word.text).length
      const end = line.words[i + 1]?.time ?? (nextTime && nextTime > word.time ? nextTime : word.time + 0.45)
      const span = Math.max(0.12, end - word.time)
      if (at >= end) {
        count += len
        continue
      }
      if (at >= word.time) count += len * clamp01((at - word.time) / span)
      break
    }
    return count
  }
  const end = nextTime && nextTime > line.time ? nextTime : line.time + Math.max(2, total * 0.09)
  return clamp01((at - line.time) / Math.max(0.4, end - line.time)) * total
}

/* A line that just ended: its old pixels are blown upward as dust from the
   spot where it was painted. */
type Exiting = {
  id: number
  text: string
  left: number
  top: number
  width: number
  height: number
  font: string
  color: string
}

type Particle = {
  x: number
  y: number
  vx: number
  vy: number
  sz: number
  r: number
  g: number
  b: number
  a: number
  seed: number
  delay: number
  life: number
}

/* Resolve any CSS color to its rgb numbers by painting one pixel. */
function colorToRgb(color: string, fallback: string) {
  const c = document.createElement('canvas')
  c.width = 1
  c.height = 1
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return [255, 255, 255]
  ctx.fillStyle = fallback
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 1, 1)
  const d = ctx.getImageData(0, 0, 1, 1).data
  return [d[0], d[1], d[2]]
}

/* Paints the finished line to a hidden canvas, reads its pixels, then lets
   each pixel drift up and fade as a speck of dust. */
function DustLine({ dust }: { dust: Exiting }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return undefined
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined

    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const W = Math.max(1, Math.round(dust.width * dpr))
    const H = Math.max(1, Math.round(dust.height * dpr))
    canvas.width = W
    canvas.height = H

    /* Rasterize the text at the same size and spot the line had. */
    const off = document.createElement('canvas')
    off.width = W
    off.height = H
    const octx = off.getContext('2d', { willReadFrequently: true })
    if (!octx) return undefined
    octx.setTransform(dpr, 0, 0, dpr, 0, 0)
    octx.font = dust.font
    octx.textAlign = 'center'
    octx.textBaseline = 'middle'
    octx.fillStyle = '#fff'
    try {
      ;(octx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '-0.025em'
    } catch {
      /* older browsers ignore letter spacing on canvas */
    }
    const rowHeight = dust.height - PAD_UP - PAD_DOWN
    octx.fillText(dust.text, dust.width / 2, PAD_UP + rowHeight / 2)
    const pixels = octx.getImageData(0, 0, W, H).data

    /* Text sits in the line band: PAD_UP down to PAD_UP + row height. */
    const rowTop = PAD_UP * dpr

    /* Read the glyph color. */
    const [cr, cg, cb] = colorToRgb(dust.color, '#ffffff')

    const ink: number[] = []
    const step = dpr >= 2 ? 2 : 1
    for (let y = rowTop; y < H; y += step) {
      for (let x = 0; x < W; x += step) {
        const i = (y * W + x) * 4
        if (pixels[i + 3] > 24) ink.push(i)
      }
    }
    const keepEvery = ink.length > MAX_PARTICLES ? ink.length / MAX_PARTICLES : 1

    const particles: Particle[] = []
    const block = Math.max(1, Math.round(dpr * 0.75))
    for (let n = 0; n < ink.length; n += 1) {
      if (keepEvery > 1 && Math.random() > 1 / keepEvery) continue
      const i = ink[n]
      const a = pixels[i + 3] / 255
      const shade = 0.85 + Math.random() * 0.25
      particles.push({
        x: ((i / 4) % W) / dpr,
        y: Math.floor(i / 4 / W) / dpr,
        vx: (Math.random() - 0.5) * 26,
        vy: -(8 + Math.random() * 34),
        sz: block,
        r: Math.min(255, Math.round(cr * shade + 18)),
        g: Math.min(255, Math.round(cg * shade + 18)),
        b: Math.min(255, Math.round(cb * shade + 18)),
        a,
        seed: Math.random() * Math.PI * 2,
        delay: Math.random() * 0.12,
        life: 1.05 + Math.random() * 0.85,
      })
    }

    const image = ctx.createImageData(W, H)
    const buf = new Uint32Array(image.data.buffer)
    let last = performance.now()
    let time = 0
    let frame = 0

    const render = (now: number) => {
      const dt = Math.min(0.033, Math.max(0, (now - last) / 1000))
      last = now
      time += dt
      buf.fill(0)
      let alive = 0

      for (let n = 0; n < particles.length; n += 1) {
        const p = particles[n]
        const age = time - p.delay
        if (age > p.life) continue
        alive += 1

        if (age > 0) {
          /* Upward wind with slow swirls, so the dust curls as it rises. */
          const wx = Math.sin(p.y * 0.055 + time * 2.1 + p.seed) * 26
          const wy = -58 + Math.cos(p.x * 0.05 + time * 1.7 + p.seed * 1.6) * 18
          const pull = Math.min(1, dt * 3.4)
          p.vx += (wx - p.vx) * pull
          p.vy += (wy - p.vy) * pull
          p.x += p.vx * dt
          p.y += p.vy * dt
        }

        const t = Math.max(0, age / p.life)
        const fade = Math.pow(1 - t, 1.3)
        const alpha = Math.round(p.a * fade * 255)
        if (alpha <= 3) continue

        const px = Math.round(p.x * dpr)
        const py = Math.round(p.y * dpr)
        if (px < 0 || py < 0 || px + p.sz > W || py + p.sz > H) continue
        const word = ((alpha << 24) | (p.b << 16) | (p.g << 8) | p.r) >>> 0
        for (let dy = 0; dy < p.sz; dy += 1) {
          const row = (py + dy) * W + px
          for (let dx = 0; dx < p.sz; dx += 1) buf[row + dx] = word
        }
      }

      ctx.putImageData(image, 0, 0)
      if (alive > 0) frame = requestAnimationFrame(render)
    }

    frame = requestAnimationFrame(render)
    return () => cancelAnimationFrame(frame)
  }, [dust])

  return (
    <canvas
      ref={ref}
      className="bg-lyrics__dust"
      aria-hidden="true"
      style={{
        left: dust.left,
        top: dust.top,
        width: dust.width,
        height: dust.height,
      }}
    />
  )
}

export default function BackgroundLyrics() {
  const music = useMusicPlayer()
  const track = trackOf(music)
  const playing = music.state === 'playing'
  const key = track ? trackKey(track) : ''
  const loaded = !!track && music.state !== 'idle' && music.state !== 'error'
  const fetchKey = loaded ? key : ''

  const [found, setFound] = useState<{ key: string; lines: LyricLine[] }>({ key: '', lines: [] })
  const [time, setTime] = useState(music.position)
  const [exiting, setExiting] = useState<Exiting | null>(null)
  const anchor = useRef({ base: music.position, at: performance.now() })
  const shown = useRef(music.position)
  const boxRef = useRef<HTMLDivElement>(null)
  const currentRef = useRef<HTMLParagraphElement>(null)
  const lastRef = useRef<{
    index: number
    text: string
    rect: { left: number; top: number; width: number; height: number }
    font: string
  } | null>(null)
  const exitId = useRef(0)
  const exitTimer = useRef(0)

  /* One lyric request per track. The request is shared across views. */
  useEffect(() => {
    if (!fetchKey || !track) return undefined
    const controller = new AbortController()
    let alive = true
    fetchLyrics(track, controller.signal)
      .then((result) => {
        if (alive) setFound({ key: fetchKey, lines: result?.synced ?? [] })
      })
      .catch(() => {
        if (alive) setFound({ key: fetchKey, lines: [] })
      })
    return () => {
      alive = false
      controller.abort()
    }
  }, [fetchKey, track])

  /* The player reports its position a few times a second, so a small local
     clock runs between reports to keep the fill smooth. It stops on pause. */
  useEffect(() => {
    anchor.current = { base: music.position, at: performance.now() }
    if (Math.abs(music.position - shown.current) > 0.75) {
      shown.current = music.position
      setTime(music.position)
    }
  }, [music.position, key])

  useEffect(() => {
    if (!playing) return undefined
    let frame = 0
    const tick = (now: number) => {
      const target = anchor.current.base + (now - anchor.current.at) / 1000
      const diff = target - shown.current
      shown.current += Math.abs(diff) > 1.5 ? diff : diff * 0.3
      setTime(shown.current)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, key])

  /* Clear the dust timer when the view unmounts. */
  useEffect(() => {
    return () => window.clearTimeout(exitTimer.current)
  }, [])

  const lines = found.lines
  const visible = playing && !!track && found.key === key && lines.length > 0
  const at = time + LEAD
  let index = -1
  if (visible) {
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].time <= at) index = i
    }
  }
  /* Before the first line, show it unfilled so the song opens softly. */
  const currentIndex = visible ? (index < 0 ? 0 : index) : -1
  const current = visible ? lines[currentIndex] : null
  const next = visible ? (lines[currentIndex + 1] ?? null) : null
  const nextTime = next ? next.time : null
  const sung = visible && index >= 0 && current ? sungChars(current, nextTime, at) : 0
  const chars = current ? Array.from(current.text) : []

  /* Remember where the active line sits. When the line changes, its old spot
     and size feed the dust puff, so the big line itself blows away. */
  useLayoutEffect(() => {
    const box = boxRef.current
    const el = currentRef.current
    if (!visible || !box || !el || !current) {
      lastRef.current = null
      window.clearTimeout(exitTimer.current)
      setExiting((g) => (g ? null : g))
      return
    }
    const b = box.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const prev = lastRef.current
    if (prev && prev.index !== currentIndex) {
      exitId.current += 1
      const id = exitId.current
      setExiting({
        id,
        text: prev.text,
        left: prev.rect.left - PAD_X,
        top: prev.rect.top - PAD_UP,
        width: prev.rect.width + PAD_X * 2,
        height: PAD_UP + prev.rect.height + PAD_DOWN,
        font: prev.font,
        color: getComputedStyle(box).getPropertyValue('--primary').trim() || style.color,
      })
      window.clearTimeout(exitTimer.current)
      exitTimer.current = window.setTimeout(() => {
        setExiting((g) => (g && g.id === id ? null : g))
      }, DUST_TTL)
    }
    lastRef.current = {
      index: currentIndex,
      text: current.text,
      rect: { left: r.left - b.left, top: r.top - b.top, width: r.width, height: r.height },
      font,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, currentIndex, current?.text, next?.text])

  if (!visible || !current) return null

  return (
    <div className="bg-lyrics" aria-hidden="true" ref={boxRef}>
      <div className="bg-lyrics__stack">
        <div className="bg-lyrics__top" />
        <p className="bg-lyrics__line is-current" key={`cur-${currentIndex}`} ref={currentRef}>
          {chars.map((char, i) => {
            const fill = clamp01(sung - i)
            return (
              <span
                key={i}
                className="bg-lyrics__char"
                style={{ ['--fill' as string]: fill }}
              >
                {char}
              </span>
            )
          })}
        </p>
        {next && (
          <p className="bg-lyrics__line is-next" key={`next-${currentIndex}`}>
            {next.text}
          </p>
        )}
      </div>
      {exiting && <DustLine key={exiting.id} dust={exiting} />}
    </div>
  )
}
