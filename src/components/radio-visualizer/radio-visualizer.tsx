import { useEffect, useRef } from 'react'
import { usePerformance } from '@/hooks/use-performance'
import { getAnalyser } from '@/lib/radio/analyser'

const LINE_WIDTH = 1

type RadioVisualizerProps = {
  active: boolean
  className?: string
  /* Pixels between lines. More space reads as a wider, less packed trace. */
  gap?: number
  color?: string
  /* Which player's graph to read. Defaults to the radio one. */
  analyserSource?: () => AnalyserNode | null
  /* Multiplies the measured levels, for a louder looking trace. */
  gain?: number
}

/* Thin lines driven by the real stream levels, used by the widget and the page. */
export default function RadioVisualizer({
  active,
  className = '',
  gap = 3,
  color = 'rgba(255, 255, 255, 0.55)',
  analyserSource = getAnalyser,
  gain = 1,
}: RadioVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Performance Mode: stop the frame loop rather than spending it on decoration.
  const performance = usePerformance()
  const running = active && !(performance.enabled && performance.features.animations)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return undefined

    const analyser = analyserSource()
    if (!running || !analyser) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      return undefined
    }

    const data = new Uint8Array(analyser.frequencyBinCount)
    const step = LINE_WIDTH + gap
    let frame = 0

    const draw = () => {
      frame = requestAnimationFrame(draw)
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      if (!width || !height) return

      const dpr = window.devicePixelRatio || 1
      const pixelWidth = Math.round(width * dpr)
      const pixelHeight = Math.round(height * dpr)
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth
        canvas.height = pixelHeight
      }

      analyser.getByteFrequencyData(data)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = color

      const count = Math.max(1, Math.floor(width / step))
      for (let i = 0; i < count; i += 1) {
        // Mirror the spectrum so the ends carry the bass and the middle the mids.
        const t = i / Math.max(1, count - 1)
        const bin = Math.floor(Math.abs(t - 0.5) * 2 * (data.length * 0.55))
        /* No ceiling: levels past full height simply run off the canvas. */
        const level = (data[bin] / 255) * gain
        const bar = Math.max(1, level * height)
        ctx.fillRect(i * step, height - bar, LINE_WIDTH, bar)
      }
    }

    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [running, gap, color, analyserSource, gain])

  return <canvas className={className || undefined} ref={canvasRef} aria-hidden="true" />
}
