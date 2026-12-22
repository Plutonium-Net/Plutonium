import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react'
import type { LyricLine } from '@/legacy/lib/music/lyrics'

type Props = {
  lines: LyricLine[]
  position: number
  playing: boolean
  /* Jumps the track to a line that was picked; absent leaves the view read-only. */
  onSeek?: (seconds: number) => void
}

type RowProps = {
  text: string
  state: string
  sung: number
  head: number
}

/*
 * Plain rows are memoised by text and role, so only the sung line redraws on
 * each clock tick; the rest of the track stays put while it scrolls.
 */
const Row = memo(function Row({ text, state, sung, head }: RowProps) {
  if (state !== 'is-current') {
    return <p className={`music-page__karaoke-line ${state}`}>{text}</p>
  }

  const chars = Array.from(text)

  /* Letters are grouped by word so a line can only break between words. */
  const words: number[][] = []
  let word: number[] = []
  chars.forEach((char, index) => {
    if (char === ' ') {
      if (word.length) words.push(word)
      word = []
      return
    }
    word.push(index)
  })
  if (word.length) words.push(word)

  return (
    <p className="music-page__karaoke-line is-current">
      {words.map((indexes, wordIndex) => (
        <Fragment key={wordIndex}>
          {wordIndex > 0 ? ' ' : null}
          <span className="is-word">
            {indexes.map((index) => {
              /* Every letter keeps the same box, so becoming sung never reflows it. */
              const classes = [
                'is-char',
                index < sung ? 'is-sung' : '',
                index === head ? 'is-head' : '',
              ]
                .filter(Boolean)
                .join(' ')
              return (
                <span key={index} className={classes}>
                  {chars[index]}
                </span>
              )
            })}
          </span>
        </Fragment>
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
export default function KaraokeLyrics({ lines, position, playing, onSeek }: Props) {
  const anchor = useRef({ base: position, at: performance.now() })
  const viewRef = useRef<HTMLDivElement | null>(null)
  const rowRefs = useRef<Array<HTMLDivElement | null>>([])
  const firstRun = useRef(true)
  const scrolledFor = useRef(-2)
  /* False while the reader is scrolling for themselves instead of following. */
  const follow = useRef(true)
  const indexRef = useRef(-1)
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

  /* The fill runs a touch early so words land with the voice, not after it. */
  const LEAD = 0.2
  const at = (playing ? time : position) + LEAD

  let index = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].time <= at) index = i
  }

  indexRef.current = index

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
  /* The newest letter that draws ink is the head of the fill and takes the glow. */
  let head = -1
  for (let i = sung - 1; i >= 0; i -= 1) {
    if (chars[i] && chars[i] !== ' ') {
      head = i
      break
    }
  }

  /* Scrolling by hand hands the view to the reader; the song stops pulling it. */
  const releaseFollow = () => {
    const view = viewRef.current
    if (!view || view.scrollHeight <= view.clientHeight + 4) return
    follow.current = false
  }

  /* Coming back to the sung line picks the song up again where it is. */
  const handleScroll = () => {
    if (follow.current) return

    const view = viewRef.current
    const row = rowRefs.current[indexRef.current]
    if (!view || !row) return

    const viewCentre = view.scrollTop + view.clientHeight / 2
    const rowCentre = row.offsetTop + row.offsetHeight / 2
    if (Math.abs(viewCentre - rowCentre) < row.offsetHeight / 2 + 16) {
      follow.current = true
      scrolledFor.current = -2
    }
  }

  /* Picking a line seeks to it and hands the view back to the song. */
  const jumpToLine = (i: number) => {
    const line = lines[i]
    if (!line) return
    follow.current = true
    scrolledFor.current = -2
    onSeek?.(line.time)
  }

  /* Roll the track so the sung line lands in the middle of the window. */
  useEffect(() => {
    if (scrolledFor.current === index) return
    if (!follow.current) return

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
    <div
      className={`music-page__karaoke${playing ? '' : ' is-paused'}`}
      ref={viewRef}
      onScroll={handleScroll}
      onWheel={releaseFollow}
      onTouchMove={releaseFollow}
    >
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
              role="button"
              tabIndex={0}
              aria-label={`Jump to ${line.text}`}
              onClick={() => jumpToLine(i)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                jumpToLine(i)
              }}
              ref={(element) => {
                rowRefs.current[i] = element
              }}
            >
              <Row
                text={line.text}
                state={state}
                sung={state === 'is-current' ? sung : 0}
                head={state === 'is-current' ? head : -1}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}
