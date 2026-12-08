import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { LyricLine } from '@/lib/music/lyrics'

type Props = {
  lines: LyricLine[]
  position: number
  playing: boolean
}

type RowProps = {
  text: string
  state: string
  sung: number
}

/*
 * Plain rows are memoised by text and role, so only the sung line redraws on
 * each clock tick; the rest of the track stays put while it scrolls.
 */
const Row = memo(function Row({ text, state, sung }: RowProps) {
  if (state !== 'is-current') {
    return <p className={`music-page__karaoke-line ${state}`}>{text}</p>
  }

  const chars = Array.from(text)
  return (
    <p className="music-page__karaoke-line is-current">
      {chars.map((char, index) => (
        <span key={index} className={index < sung ? 'is-sung' : undefined}>
          {char}
        </span>
      ))}
    </p>
  )
})

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/*
 * Word-synced lines give every letter its own time: a word starts on its tag and
 * its letters spread across the gap to the next word, so the fill lands on the
 * word being sung instead of drifting across the whole line.
 */
function charTimes(line: LyricLine | null): number[] {
  const words = line?.words
  if (!line || !words?.length) return []

  const chars = Array.from(line.text)
  const times: number[] = []
  let cursor = 0

  words.forEach((word, index) => {
    if (cursor > 0 && chars[cursor] === ' ') {
      times.push(word.time)
      cursor += 1
    }

    const next = words[index + 1]?.time ?? word.time + 0.45
    const span = Math.max(0.12, next - word.time)
    const letters = Array.from(word.text)
    letters.forEach((_, letter) => {
      times.push(word.time + (span * letter) / letters.length)
    })
    cursor += letters.length
  })

  return times.length === chars.length ? times : []
}

/*
 * The player reports its position a few times a second, so this runs a clock of
 * its own between reports: the fill then moves every frame instead of stepping,
 * and stops the moment playback does. The lines themselves live in a masked
 * scroll track, and each new line scrolls the track so it sits in the middle.
 */
export default function KaraokeLyrics({ lines, position, playing }: Props) {
  const anchor = useRef({ base: position, at: performance.now() })
  const viewRef = useRef<HTMLDivElement | null>(null)
  const rowRefs = useRef<Array<HTMLDivElement | null>>([])
  const firstRun = useRef(true)
  const scrolledFor = useRef(-2)
  const [time, setTime] = useState(position)

  useEffect(() => {
    anchor.current = { base: position, at: performance.now() }
    setTime(position)
  }, [position])

  useEffect(() => {
    if (!playing) return undefined
    let frame = 0
    let last = 0
    const tick = (now: number) => {
      if (now - last >= 32) {
        last = now
        setTime(anchor.current.base + (now - anchor.current.at) / 1000)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  const at = playing ? time : position

  let index = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].time <= at + 0.12) index = i
  }

  const current = index >= 0 ? lines[index] : null
  const next = index >= 0 ? lines[index + 1] : null
  const chars = Array.from(current?.text ?? '')
  const span = current ? Math.max(0.4, (next?.time ?? current.time + 2.5) - current.time) : 0
  const progress = current ? Math.min(1, Math.max(0, (at - current.time) / span)) : 0
  const times = useMemo(() => charTimes(current), [current])
  /* Word tags say exactly which letters are sung; a plain LRC fills the line evenly. */
  const sung = times.length
    ? times.reduce((count, time) => (time <= at ? count + 1 : count), 0)
    : Math.round(progress * chars.length)

  /* Roll the track so the sung line lands in the middle of the window. */
  useEffect(() => {
    if (scrolledFor.current === index) return

    const view = viewRef.current
    const row = index >= 0 ? (rowRefs.current[index] ?? null) : (rowRefs.current[0] ?? null)
    if (!view || !row) return

    const top = row.offsetTop - view.clientHeight / 2 + row.offsetHeight / 2
    const behavior: ScrollBehavior = firstRun.current || prefersReducedMotion() ? 'auto' : 'smooth'
    firstRun.current = false
    scrolledFor.current = index
    view.scrollTo({ top: Math.max(0, top), behavior })
  })

  return (
    <div className={`music-page__karaoke${playing ? '' : ' is-paused'}`} ref={viewRef}>
      <div className="music-page__karaoke-track">
        {lines.map((line, i) => {
          const state =
            i === index
              ? 'is-current'
              : i === index - 1
                ? 'is-prev'
                : i === index + 1
                  ? 'is-next'
                  : i < index
                    ? 'is-past'
                    : 'is-ahead'

          return (
            <div
              key={i}
              className="music-page__karaoke-row"
              data-state={state}
              ref={(element) => {
                rowRefs.current[i] = element
              }}
            >
              <Row text={line.text} state={state} sung={state === 'is-current' ? sung : 0} />
            </div>
          )
        })}
      </div>
    </div>
  )
}
