import { useRef, useState } from 'react'
import { motion } from 'motion/react'
import Icon from '@/ui/icon'
import Join from './join'
import { getUiPrefs, setUiPref, useUiPrefs } from '@/lib/ui-prefs'
import { setMusicVolume } from '@/features/lib/music/player'
import { setVolume as setRadioVolume } from '@/features/lib/radio/player'
import { popProps } from './pop-motion'

/* The shell volume drives the music and radio players as well. */
function applyVolume(value: number) {
  const level = Math.min(1, Math.max(0, value / 100))
  setMusicVolume(level)
  setRadioVolume(level)
}

applyVolume(getUiPrefs().volume)

const clamp = (value: number) => Math.min(100, Math.max(0, Math.round(value)))

function VerticalSlider({
  label,
  icon,
  value,
  onChange,
}: {
  label: string
  icon: string
  value: number
  onChange: (next: number) => void
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const shown = drag ?? value
  const pointerId = useRef<number | null>(null)

  const valueAt = (clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.height === 0) return shown
    return clamp(((rect.bottom - clientY) / rect.height) * 100)
  }

  return (
    <div
      className={`vslider${drag !== null ? ' is-dragging' : ''}`}
      style={{ ['--pct' as string]: shown }}
      title={`${label}: ${shown}%`}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={shown}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 10 : 5
        if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
          event.preventDefault()
          onChange(clamp(value + step))
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
          event.preventDefault()
          onChange(clamp(value - step))
        }
      }}
    >
      <span className="vslider__track" ref={trackRef} aria-hidden="true" />
      <span className="vslider__fill" aria-hidden="true" />
      <span className="vslider__icon" aria-hidden="true">
        <Icon name={icon} />
      </span>
      <span
        className="vslider__hit"
        aria-hidden="true"
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.preventDefault()
          event.currentTarget.setPointerCapture(event.pointerId)
          pointerId.current = event.pointerId
          const next = valueAt(event.clientY)
          setDrag(next)
          onChange(next)
        }}
        onPointerMove={(event) => {
          if (pointerId.current !== event.pointerId) return
          const next = valueAt(event.clientY)
          setDrag(next)
          onChange(next)
        }}
        onPointerUp={(event) => {
          if (pointerId.current !== event.pointerId) return
          pointerId.current = null
          const next = valueAt(event.clientY)
          setDrag(null)
          onChange(next)
        }}
        onPointerCancel={() => {
          pointerId.current = null
          setDrag(null)
        }}
      />
    </div>
  )
}

export default function Sliders({ closing = false }: { closing?: boolean }) {
  const prefs = useUiPrefs()
  return (
    <motion.aside
      className={`sliders${closing ? ' is-closing' : ''}`}
      aria-label="Volume and brightness"
      {...popProps(
        closing,
        { opacity: 0, x: 72, y: '-50%', scale: 0.86 },
        { opacity: 1, x: 0, y: '-50%', scale: 1 },
      )}
    >
      <Join corner="tr" />
      <Join corner="br" />
      <VerticalSlider
        label="Volume"
        icon={prefs.volume === 0 ? 'volume_off' : 'volume_up'}
        value={prefs.volume}
        onChange={(next) => {
          setUiPref('volume', next)
          applyVolume(next)
        }}
      />
      <VerticalSlider
        label="Brightness"
        icon="brightness_high"
        value={prefs.brightness}
        onChange={(next) => setUiPref('brightness', next)}
      />
      <button
        type="button"
        className={`vslider-toggle${prefs.nightLight ? ' is-active' : ''}`}
        onClick={() => setUiPref('nightLight', !prefs.nightLight)}
        aria-pressed={prefs.nightLight}
        aria-label="Night light"
        title={prefs.nightLight ? 'Night light: on' : 'Night light: off'}
      >
        <Icon name="nightlight" />
      </button>
    </motion.aside>
  )
}
