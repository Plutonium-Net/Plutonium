import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Icon from '@/ui/icon'
import type { TutorialExpand } from '@/lib/tutorial'

type Step = {
  id: string
  icon: string
  kicker: string
  title: string
  body: string
  chips?: string[]
  target?: string
  expand?: TutorialExpand
  placement?: 'right' | 'left' | 'top' | 'bottom'
}

const STEPS: Step[] = [
  {
    id: 'welcome',
    icon: 'waving_hand',
    kicker: 'Welcome',
    title: 'Welcome to Plutonium',
    body: 'This is your desktop. Here is a quick tour that shows where everything is and how to open it. You can replay it later in Settings → Account.',
  },
  {
    id: 'sidebar',
    icon: 'apps',
    target: '.sidebar__pages',
    expand: 'none',
    placement: 'right',
    kicker: 'Step 1',
    title: 'Your apps are on the left',
    body: 'Click an icon on the sidebar to open it in a new window. The icons open Games, Search, AI, VMs, Music, Media, Literature and Social.',
  },
  {
    id: 'tabs',
    icon: 'tab',
    target: '.sidebar__tabs',
    expand: 'none',
    placement: 'right',
    kicker: 'Step 2',
    title: 'Windows and tabs',
    body: 'Open tabs sit at the top of the sidebar. Press + to open a new window. Drag a title bar to move a window, drag a corner to resize it, or press × to close it. You can have up to four windows open.',
  },
  {
    id: 'more',
    icon: 'menu',
    target: '.side-menu--pages',
    expand: 'more',
    placement: 'right',
    kicker: 'Step 3',
    title: 'More tools',
    body: 'The menu icon under the apps opens these extra pages in a new window.',
    chips: ['Clips', 'Drive', 'Soundboard', 'pTransfer', 'Check URL', 'Links', 'Paste', 'Partners'],
  },
  {
    id: 'launcher',
    icon: 'search',
    target: '.launcher',
    expand: 'launcher',
    placement: 'top',
    kicker: 'Step 4',
    title: 'Search and the launcher',
    body: 'Use the launcher to find apps, open a web address or run commands. Open it with the bottom handle, Alt or Ctrl+K. Type / for commands like changing the colour scheme, then press Enter.',
  },
  {
    id: 'dashboard',
    icon: 'dashboard',
    target: '.dashboard',
    expand: 'dashboard',
    placement: 'right',
    kicker: 'Step 5',
    title: 'Dashboard',
    body: 'Click or pull down the top handle to open the dashboard. It shows the clock, calendar, weather, music and device controls.',
  },
  {
    id: 'account',
    icon: 'person',
    target: '.side-menu[aria-label="Account menu"]',
    expand: 'account',
    placement: 'right',
    kicker: 'Step 6',
    title: 'Your account',
    body: 'Open your account menu from the bottom of the sidebar. From here you can sign in or sign out, open Account settings, or change Appearance.',
  },
  {
    id: 'settings',
    icon: 'settings',
    target: '.side-menu--corner',
    expand: 'logo',
    placement: 'right',
    kicker: 'Step 7',
    title: 'The Plutonium menu',
    body: 'The Plutonium logo opens this menu. Use it for Wallpaper, Widgets, Updates and Settings. In Settings → Account, press “Start the tour again” to run this tour again.',
  },
  {
    id: 'done',
    icon: 'check_circle',
    kicker: 'All done',
    title: 'You are ready',
    body: 'That is the tour. Pick an app on the left or open the launcher to start. You can replay this tour any time in Settings → Account.',
  },
]

type Box = { x: number; y: number; w: number; h: number }
type Size = { w: number; h: number }

export default function Tutorial({
  onClose,
  onExpand,
}: {
  onClose: () => void
  onExpand: (target: TutorialExpand) => void
}) {
  const [index, setIndex] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  const [cardSize, setCardSize] = useState<Size>({ w: 340, h: 250 })
  const [viewport, setViewport] = useState<Size>(() => ({
    w: typeof window === 'undefined' ? 1280 : window.innerWidth,
    h: typeof window === 'undefined' ? 800 : window.innerHeight,
  }))
  const cardRef = useRef<HTMLDivElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const step = STEPS[index]
  const isFirst = index === 0
  const isLast = index === STEPS.length - 1

  /* Open the part of the desktop this step talks about. */
  useEffect(() => {
    onExpand(step.expand ?? 'none')
  }, [onExpand, step.expand])

  useEffect(() => () => onExpand('none'), [onExpand])

  /* Keep the spotlight on the target while menus animate or the window moves. */
  useEffect(() => {
    let frame = 0
    let last = '__init__'
    const update = () => {
      let next: Box | null = null
      if (step.target) {
        const el = document.querySelector<HTMLElement>(step.target)
        if (el) {
          const rect = el.getBoundingClientRect()
          if (rect.width > 0 && rect.height > 0) {
            next = { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
          }
        }
      }
      const key = next ? `${next.x},${next.y},${next.w},${next.h}` : ''
      if (key !== last) {
        last = key
        setBox(next)
      }
      frame = window.requestAnimationFrame(update)
    }
    update()
    return () => window.cancelAnimationFrame(frame)
  }, [step.target])

  /* Measured card size keeps the card inside the screen beside the target. */
  useLayoutEffect(() => {
    const el = cardRef.current
    if (!el) return
    const measure = () => {
      const rect = el.getBoundingClientRect()
      setCardSize((current) =>
        Math.abs(current.w - rect.width) < 0.5 && Math.abs(current.h - rect.height) < 0.5
          ? current
          : { w: rect.width, h: rect.height },
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [index])

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    nextRef.current?.focus({ preventScroll: true })
  }, [index])

  /* Keep keyboard focus inside the tour, so typing goes to the tour and not
     to the launcher or another page behind it. */
  useEffect(() => {
    function onFocusIn(event: FocusEvent) {
      const card = cardRef.current
      if (!card || !(event.target instanceof Node) || card.contains(event.target)) return
      nextRef.current?.focus({ preventScroll: true })
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [])

  const close = () => onClose()
  const next = () => {
    if (isLast) close()
    else setIndex((value) => value + 1)
  }
  const prev = () => setIndex((value) => Math.max(0, value - 1))

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Tab') {
        const card = cardRef.current
        if (!card) return
        const items = Array.from(
          card.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((item) => item.offsetParent !== null)
        if (!items.length) return
        const first = items[0]
        const last = items[items.length - 1]
        const active = document.activeElement
        if (event.shiftKey && (active === first || !card.contains(active))) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && (active === last || !card.contains(active))) {
          event.preventDefault()
          first.focus()
        }
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close()
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        if (isLast) close()
        else setIndex((value) => value + 1)
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        setIndex((value) => Math.max(0, value - 1))
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
    // Step handlers only use the current index through these values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  const position = useMemo(() => {
    const margin = 16
    const width = Math.min(cardSize.w, viewport.w - margin * 2)
    const height = Math.min(cardSize.h, viewport.h - margin * 2)
    const centered = {
      left: Math.max(margin, (viewport.w - width) / 2),
      top: Math.max(margin, (viewport.h - height) / 2),
    }
    if (!box) return centered

    const gap = 18
    const sides: Record<NonNullable<Step['placement']>, { left: number; top: number }> = {
      right: { left: box.x + box.w + gap, top: box.y + box.h / 2 - height / 2 },
      left: { left: box.x - width - gap, top: box.y + box.h / 2 - height / 2 },
      top: { left: box.x + box.w / 2 - width / 2, top: box.y - height - gap },
      bottom: { left: box.x + box.w / 2 - width / 2, top: box.y + box.h + gap },
    }
    const order: Array<NonNullable<Step['placement']>> = [
      step.placement ?? 'right',
      'right',
      'left',
      'bottom',
      'top',
    ].filter((value, at, list) => list.indexOf(value) === at) as Array<NonNullable<Step['placement']>>

    const fits = (spot: { left: number; top: number }) =>
      spot.left >= margin &&
      spot.top >= margin &&
      spot.left + width <= viewport.w - margin &&
      spot.top + height <= viewport.h - margin

    for (const side of order) {
      if (fits(sides[side])) return sides[side]
    }
    const first = sides[order[0]]
    return {
      left: Math.max(margin, Math.min(first.left, viewport.w - width - margin)),
      top: Math.max(margin, Math.min(first.top, viewport.h - height - margin)),
    }
  }, [box, cardSize.h, cardSize.w, step.placement, viewport.h, viewport.w])

  return (
    <div className="tutorial" role="dialog" aria-modal="true" aria-labelledby="tutorial-title">
      <div className="tutorial__shade" style={{ opacity: box ? 0 : 1 }} aria-hidden="true" />
      {box && (
        <div
          className="tutorial__spot"
          style={{ left: box.x - 6, top: box.y - 6, width: box.w + 12, height: box.h + 12 }}
          aria-hidden="true"
        />
      )}
      <button type="button" className="tutorial__scrim" aria-label="Tutorial overlay" tabIndex={-1} />

      <div
        ref={cardRef}
        key={step.id}
        className="tutorial__card"
        style={{ left: position.left, top: position.top }}
        tabIndex={-1}
      >
        <div className="tutorial__head">
          <span className="tutorial__icon" aria-hidden="true">
            <Icon name={step.icon} />
          </span>
          <div className="tutorial__heading">
            <span className="tutorial__kicker">
              {step.kicker} · {index + 1}/{STEPS.length}
            </span>
            <h2 className="tutorial__title" id="tutorial-title">
              {step.title}
            </h2>
          </div>
          <button type="button" className="icon-btn tutorial__close" onClick={close} aria-label="Close tutorial">
            <Icon name="close" />
          </button>
        </div>

        <p className="tutorial__body">{step.body}</p>

        {step.chips && (
          <div className="tutorial__chips">
            {step.chips.map((chip) => (
              <span className="chip" key={chip}>
                {chip}
              </span>
            ))}
          </div>
        )}

        <div className="tutorial__dots" aria-hidden="true">
          {STEPS.map((item, at) => (
            <i
              key={item.id}
              className={at === index ? 'is-active' : at < index ? 'is-done' : undefined}
            />
          ))}
        </div>

        <div className="tutorial__foot">
          <button type="button" className="btn btn--text tutorial__skip" onClick={close}>
            {isLast ? 'Close' : 'Skip tour'}
          </button>
          <div className="tutorial__actions">
            {!isFirst && (
              <button type="button" className="btn btn--outlined tutorial__btn" onClick={prev}>
                <Icon name="arrow_back" />
                Back
              </button>
            )}
            <button
              ref={nextRef}
              type="button"
              className="btn btn--filled tutorial__btn"
              onClick={next}
            >
              {isLast ? 'Finish' : 'Next'}
              <Icon name={isLast ? 'check' : 'arrow_forward'} />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
