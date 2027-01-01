import {
  Fragment,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
} from 'react'
import type { LyricLine } from '@/features/lib/music/lyrics'

type Props = {
  lines: LyricLine[]
  position: number
  playing: boolean
  /* Jumps the track to a line that was picked; absent leaves the view read-only. */
  onSeek?: (seconds: number) => void
}

/* One syllable hit for the bouncing dot: its clock time and start letter. */
type SyllableHit = { time: number; index: number }

type RowProps = {
  text: string
  state: string
  sung: number
  head: number
  /* Per-letter times and the live clock drive the smooth zoom position. */
  times: number[]
  hits: SyllableHit[]
  at: number
  progress: number
  /* Filled by the sung row so the track-level dot can find each letter. */
  charStore: MutableRefObject<Array<HTMLSpanElement | null>>
}

const NO_TIMES: number[] = []
const NO_HITS: SyllableHit[] = []

/*
 * Plain rows are memoised by text and role, so only the sung line redraws on
 * each clock tick; the rest of the track stays put while it scrolls.
 */
const Row = memo(function Row({ text, state, sung, head, times, hits, at, progress, charStore }: RowProps) {
  const lineRef = useRef<HTMLParagraphElement | null>(null)
  const [split, setSplit] = useState<{ text: string; width: number; rows: number[][] } | null>(null)

  /* Lock the visual row breaks once, at base size. Zoom then widens a word in
     its own row only; a word never jumps up or down to another row. */
  useLayoutEffect(() => {
    if (state !== 'is-current') return
    const line = lineRef.current
    if (!line) return
    const width = Math.round(line.clientWidth)
    if (!width) return
    if (split && split.text === text && split.width === width) return

    const wordEls = [...line.querySelectorAll<HTMLElement>('.is-word')]
    if (!wordEls.length) return
    const em = parseFloat(getComputedStyle(line).fontSize) || 16
    const space = em * 0.3
    const widths = wordEls.map((element) => {
      const scale = Number(getComputedStyle(element).getPropertyValue('--word-scale')) || 1
      return element.offsetWidth / scale
    })

    const rows: number[][] = []
    let currentRow: number[] = []
    let rowWidth = 0
    widths.forEach((wordWidth, index) => {
      const add = (currentRow.length ? space : 0) + wordWidth
      if (currentRow.length && rowWidth + add > width) {
        rows.push(currentRow)
        currentRow = [index]
        rowWidth = wordWidth
      } else {
        currentRow.push(index)
        rowWidth += add
      }
    })
    if (currentRow.length) rows.push(currentRow)
    setSplit({ text, width, rows })
  })

  if (state !== 'is-current') {
    /* The first letter is an anchor so the dot can glide to this line. */
    const first = Array.from(text)[0] ?? ''
    return (
      <p className={`music-page__karaoke-line ${state}`}>
        {first ? <span className="karaoke-start-anchor">{first}</span> : null}
        {text.slice(first.length)}
      </p>
    )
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

  /* Where the voice is, as a smooth position in character indexes. */
  let charPos = progress * Math.max(0, chars.length - 1)
  if (times.length && chars.length) {
    let step = 0
    while (step + 1 < times.length && times[step + 1] <= at) step += 1
    const from = times[step]
    const to = times[step + 1]
    const fraction = to !== undefined && to > from ? Math.min(1, Math.max(0, (at - from) / (to - from))) : 0
    charPos = step + fraction
  }

  /* Map the character position to a smooth word position (0 .. word count - 1). */
  let focus = -1
  if (words.length) {
    const centres = words.map((indexes) => (indexes[0] + indexes[indexes.length - 1]) / 2)
    if (charPos <= centres[0]) focus = 0
    else if (charPos >= centres[centres.length - 1]) focus = centres.length - 1
    else {
      for (let i = 0; i < centres.length - 1; i += 1) {
        if (charPos <= centres[i + 1]) {
          const width = Math.max(1, centres[i + 1] - centres[i])
          focus = i + (charPos - centres[i]) / width
          break
        }
      }
    }
  }

  /* A soft bell curve around the voice: no step from word to word. */
  const wordScale = (wordIndex: number) => {
    if (focus < 0) return 1
    const reach = 2.5
    const distance = Math.min(reach, Math.abs(wordIndex - focus))
    const lift = 0.5 - 0.5 * Math.cos((Math.PI * (reach - distance)) / reach)
    return 1 + 0.14 * lift
  }

  /* The syllable point the dot has reached; its letter pulses on each hit. */
  let hitIndex = -1
  for (let i = 0; i < hits.length; i += 1) {
    if (hits[i].time <= at) hitIndex = i
  }
  const hitChar = hitIndex >= 0 ? hits[hitIndex].index : -1

  /* Fixed visual rows for this text, or one row until the split is measured. */
  const visualRows =
    split && split.text === text ? split.rows : [words.map((_, wordIndex) => wordIndex)]

  return (
    <p className="music-page__karaoke-line is-current" ref={lineRef}>
      {visualRows.map((rowWords, rowIndex) => (
        <span className="karaoke-visual-row" key={rowIndex}>
          {rowWords.map((wordIndex, position) => {
            const indexes = words[wordIndex]
            if (!indexes) return null
            return (
              <Fragment key={wordIndex}>
                {position > 0 ? ' ' : null}
                {/* Font size, not transform: the word takes its real width so the
                    gaps between words stay even and the row simply gets wider. */}
                <span className="is-word" style={{ '--word-scale': wordScale(wordIndex) } as CSSProperties}>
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
                      <span
                        key={index}
                        className={classes}
                        ref={(element) => {
                          charStore.current[index] = element
                        }}
                      >
                        {chars[index]}
                        {index === hitChar && (
                          <span
                            key={`pulse-${hitIndex}`}
                            className="karaoke-hit-pulse"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                    )
                  })}
                </span>
              </Fragment>
            )
          })}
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

  words.forEach((word, index) => {
    const next = words[index + 1]?.time ?? word.time + 0.45
    const span = Math.max(0.12, next - word.time)
    /* Word text keeps its own spaces, so the letters line up with the line text. */
    const letters = Array.from(word.text)
    letters.forEach((_, letter) => {
      times.push(word.time + (span * letter) / letters.length)
    })
  })

  return times.length === chars.length ? times : []
}

const VOWEL = /[aeiouy]/i

function vowelGroups(word: string): number {
  let count = 0
  let inGroup = false
  for (const char of word) {
    const vowel = VOWEL.test(char)
    if (vowel && !inGroup) count += 1
    inGroup = vowel
  }
  return count
}

/* Count the syllables a word is likely sung in, for words without inner tags. */
function syllableCount(word: string): number {
  const clean = word.replace(/[^a-z']/gi, '').toLowerCase()
  if (!clean) return 1
  let count = Math.max(1, vowelGroups(clean))
  /* Silent final e (make, love) does not add a syllable. */
  if (count > 1 && clean.endsWith('e') && !clean.endsWith('le') && !VOWEL.test(clean[clean.length - 2] ?? '')) {
    count -= 1
  }
  return Math.max(1, count)
}

/*
 * Build the syllable hits for the bouncing dot. Karaoke tags give exact word
 * and syllable times; words without inner tags are split by their syllable
 * count across the gap to the next tag. Line-only LRC spreads the line.
 */
function syllableHits(line: LyricLine | null, nextTime: number | null): SyllableHit[] {
  if (!line) return []
  const chars = Array.from(line.text)
  const hits: SyllableHit[] = []

  if (line.words?.length) {
    let cursor = 0
    line.words.forEach((word, wordIndex) => {
      const letters = Array.from(word.text)
      const first = letters.findIndex((char) => char !== ' ')
      if (first >= 0) {
        const end = line.words?.[wordIndex + 1]?.time ?? word.time + 0.45
        const span = Math.max(0.12, end - word.time)
        const clean = letters.filter((char) => char !== ' ').length
        const syllables = syllableCount(word.text)
        for (let s = 0; s < syllables; s += 1) {
          const offset = first + Math.floor((clean * s) / syllables)
          hits.push({ time: word.time + (span * s) / syllables, index: cursor + offset })
        }
      }
      cursor += letters.length
    })
    return hits
  }

  /* No word tags: give each word a share of the line by its syllables. */
  const end = nextTime && nextTime > line.time ? nextTime : line.time + Math.max(2, chars.length * 0.09)
  const span = end - line.time
  const words: Array<{ start: number; length: number; syllables: number }> = []
  const raw = line.text
  const pattern = /\S+/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(raw))) {
    const start = Array.from(raw.slice(0, match.index)).length
    const length = Array.from(match[0]).length
    words.push({ start, length, syllables: syllableCount(match[0]) })
  }
  const total = words.reduce((sum, word) => sum + word.syllables, 0) || 1
  let cursorTime = 0
  words.forEach((word) => {
    const wordSpan = (span * word.syllables) / total
    for (let s = 0; s < word.syllables; s += 1) {
      hits.push({
        time: line.time + cursorTime + (wordSpan * s) / word.syllables,
        index: word.start + Math.floor((word.length * s) / word.syllables),
      })
    }
    cursorTime += wordSpan
  })
  return hits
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
  const trackRef = useRef<HTMLDivElement | null>(null)
  const dotRef = useRef<HTMLSpanElement | null>(null)
  const activeChars = useRef<Array<HTMLSpanElement | null>>([])
  const rowRefs = useRef<Array<HTMLDivElement | null>>([])
  const firstRun = useRef(true)
  const scrolledFor = useRef(-2)
  /* False while the reader is scrolling for themselves instead of following. */
  const follow = useRef(true)
  const indexRef = useRef(-1)
  const [time, setTime] = useState(position)
  /* The shown time eases to the clock target so player reports never jump. */
  const shown = useRef(position)

  useEffect(() => {
    anchor.current = { base: position, at: performance.now() }
    /* A seek moves far at once; small drift is eased by the clock below. */
    if (Math.abs(position - shown.current) > 0.75) {
      shown.current = position
      setTime(position)
    }
  }, [position])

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
  const hits = useMemo(
    () => syllableHits(current, next ? next.time : null),
    [current, next],
  )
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

  /* The dot lives on the track, not in one line, so after a line's last hop it
     can wait for the next section and glide to that section's first letter,
     arriving exactly when that section starts. */
  useLayoutEffect(() => {
    const dot = dotRef.current
    const track = trackRef.current
    if (!dot || !track) return
    const hide = () => {
      dot.style.opacity = '0'
    }
    if (index < 0 || !current || !hits.length) {
      hide()
      return
    }

    const trackRect = track.getBoundingClientRect()
    const pElement = rowRefs.current[index]?.querySelector<HTMLElement>('.music-page__karaoke-line')
    const em = (pElement && parseFloat(getComputedStyle(pElement).fontSize)) || 16

    const place = (x: number, y: number, lift: number) => {
      dot.style.opacity = '1'
      dot.style.transform = `translateX(${x}px) translateX(-50%) translateY(${y - lift}px)`
    }

    const charCount = Array.from(current.text).length
    const letter = (charIndex: number) => {
      const clamped = Math.max(0, Math.min(charCount - 1, charIndex))
      const element = activeChars.current[clamped]
      if (!element) return null
      const rowEl = element.parentElement?.parentElement
      const topEl = rowEl?.classList.contains('karaoke-visual-row') ? rowEl : element
      const rect = element.getBoundingClientRect()
      const topRect = topEl.getBoundingClientRect()
      return {
        x: rect.left - trackRect.left + rect.width / 2,
        y: topRect.top - trackRect.top - em * 0.78,
      }
    }

    /* The first letter of the next lyric section, if there is one. */
    const nextStart = () => {
      if (!next) return null
      const nextRow = rowRefs.current[index + 1]
      if (!nextRow) return null
      const nextLine = nextRow.querySelector<HTMLElement>('.music-page__karaoke-line')
      const anchorEl = nextRow.querySelector<HTMLElement>('.karaoke-start-anchor')
      if (!nextLine || !anchorEl) return null
      const anchorRect = anchorEl.getBoundingClientRect()
      const lineRect = nextLine.getBoundingClientRect()
      return {
        x: anchorRect.left - trackRect.left + anchorRect.width / 2,
        y: lineRect.top - trackRect.top - em * 0.78,
      }
    }

    let hit = -1
    for (let i = 0; i < hits.length; i += 1) {
      if (hits[i].time <= at) hit = i
    }

    /* Line has started but its first syllable is still ahead: rest on it. */
    if (hit < 0) {
      const rest = letter(hits[0].index)
      if (rest) place(rest.x, rest.y, 0)
      else hide()
      return
    }

    const start = letter(hits[hit].index)
    if (!start) {
      hide()
      return
    }
    let x = start.x
    let y = start.y
    let lift = 0

    let target = hits[hit + 1]
    let isPhantom = false
    if (!target) {
      /* After the last syllable, add one point at the very end of the line,
         timed at the song's normal syllable pace, so the dot keeps hopping at
         the same rate instead of slowing down. */
      let interval = 0.38
      if (hits.length >= 2) {
        const from = Math.max(1, hits.length - 4)
        let sum = 0
        let count = 0
        for (let i = from; i < hits.length; i += 1) {
          const gap = hits[i].time - hits[i - 1].time
          if (gap > 0) {
            sum += gap
            count += 1
          }
        }
        if (count) interval = sum / count
      }
      interval = Math.min(0.65, Math.max(0.18, interval))
      const chars = Array.from(current.text)
      let last = chars.length - 1
      while (last > 0 && chars[last] === ' ') last -= 1
      target = { time: hits[hit].time + interval, index: last }
      isPhantom = true
    }

    const targetPos = letter(target.index)
    const span = target.time - hits[hit].time
    const fraction = span > 0 ? Math.min(1, Math.max(0, (at - hits[hit].time) / span)) : 1
    if (targetPos) {
      x += (targetPos.x - x) * fraction
      y += (targetPos.y - y) * fraction
      /* Each hop is a half-circle arc: up over the words and down onto the
         next point. */
      lift = Math.sin(Math.PI * fraction) * em * 0.85
    }

    /* After the final hop, wait for the next section and glide there slowly,
       timed to arrive right as that section starts. */
    if (isPhantom && next && targetPos && at >= target.time) {
      const dest = nextStart()
      if (dest) {
        const wait = next.time - target.time
        const glide = wait > 0 ? Math.min(1, Math.max(0, (at - target.time) / wait)) : 1
        /* Smooth ease in and out so the move starts and lands softly. */
        const eased = glide * glide * (3 - 2 * glide)
        x = targetPos.x + (dest.x - targetPos.x) * eased
        y = targetPos.y + (dest.y - targetPos.y) * eased
        lift = 0
      }
    }

    place(x, y, lift)
  })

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
      <div className="music-page__karaoke-track" ref={trackRef}>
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
                times={state === 'is-current' ? times : NO_TIMES}
                hits={state === 'is-current' ? hits : NO_HITS}
                at={state === 'is-current' ? at : 0}
                progress={state === 'is-current' ? progress : 0}
                charStore={activeChars}
              />
            </div>
          )
        })}
        <span className="karaoke-dot" aria-hidden="true" ref={dotRef} />
      </div>
    </div>
  )
}
