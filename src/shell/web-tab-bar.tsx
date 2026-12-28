import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import Icon from '@/ui/icon'
import { faviconUrl } from '@/lib/favicon'
import type { WebTab } from './use-tabs'

const DRAG_THRESHOLD_PX = 4
const REORDER_TRANSITION_MS = 120

type DragState = {
  id: string
  el: HTMLDivElement
  startX: number
  lastX: number
  grabOffsetX: number
  moved: boolean
}

/* Site icon for one browser tab. Uses the favicon service and falls back to
   a globe or the start page icon. */
function WebTabIcon({ url }: { url: string }) {
  const src = faviconUrl(url)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [src])

  if (url === 'pluto://web') {
    return <img className="webtab__favicon webtab__favicon--plu" src="/icon-white.png" alt="" width={16} height={16} draggable={false} />
  }
  if (/^pluto:\/\/search(\?|$)/i.test(url)) {
    return <Icon name="search" />
  }
  if (src && !failed) {
    return (
      <img
        className="webtab__favicon"
        src={src}
        alt=""
        width={16}
        height={16}
        draggable={false}
        onError={() => setFailed(true)}
      />
    )
  }
  return <Icon name="public" />
}

/* Tab title. Short titles stay still. A title wider than the tab scrolls
   from start to end and back, so the whole title can be read. */
function TabTitle({ title }: { title: string }) {
  const outerRef = useRef<HTMLSpanElement>(null)
  const innerRef = useRef<HTMLSpanElement>(null)
  const [overflow, setOverflow] = useState(0)

  useLayoutEffect(() => {
    const outer = outerRef.current
    const inner = innerRef.current
    if (!outer || !inner) return
    const measure = () => {
      const need = Math.max(0, Math.ceil(inner.scrollWidth - outer.clientWidth))
      setOverflow(need > 2 ? need : 0)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(outer)
    return () => observer.disconnect()
  }, [title])

  const style =
    overflow > 0
      ? ({
          '--webtab-overflow': `${overflow}px`,
          '--webtab-duration': `${Math.max(4, overflow / 18 + 2.5)}s`,
        } as CSSProperties)
      : undefined

  return (
    <span ref={outerRef} className={`webtab__title${overflow > 0 ? ' is-long' : ''}`} style={style}>
      <span ref={innerRef} className="webtab__title-text">
        {title}
      </span>
    </span>
  )
}

/* Browser tabs across the top of a web window, based on the v3 chrome tabs.
   The plus button sits after the last tab and moves with them. Drag a tab to
   reorder, double-click the empty strip to add one, middle-click a tab to
   close it. Closing the last tab closes the window. */
export default function WebTabBar({
  tabs,
  activeId,
  onSelect,
  onClose,
  onNew,
  onReorder,
}: {
  tabs: WebTab[]
  activeId: string | undefined
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onNew: () => void
  onReorder: (from: number, to: number) => void
}) {
  const contentRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const dragFrameRef = useRef<number | null>(null)
  const previousRectsRef = useRef<Map<string, number> | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)

  useLayoutEffect(() => {
    const previous = previousRectsRef.current
    if (!previous) return
    previousRectsRef.current = null

    const tabEls = Array.from(contentRef.current?.querySelectorAll<HTMLElement>('.webtab') ?? [])
    tabEls.forEach((el) => {
      if (dragRef.current?.el === el) return
      const before = previous.get(el.dataset.tabId || '')
      if (before === undefined) return
      const delta = before - el.getBoundingClientRect().left
      if (!delta) return
      el.style.transition = 'none'
      el.style.transform = `translateX(${delta}px)`
      requestAnimationFrame(() => {
        el.style.transition = `transform ${REORDER_TRANSITION_MS}ms ease-in-out`
        el.style.transform = ''
        window.setTimeout(() => {
          el.style.transition = ''
        }, REORDER_TRANSITION_MS + 20)
      })
    })
  }, [tabs])

  function tabEls() {
    return Array.from(contentRef.current?.querySelectorAll<HTMLElement>('.webtab') ?? [])
  }

  function captureRects() {
    const rects = new Map<string, number>()
    tabEls().forEach((el) => {
      if (el.dataset.tabId) rects.set(el.dataset.tabId, el.getBoundingClientRect().left)
    })
    previousRectsRef.current = rects
  }

  function slotFor(clientX: number, draggedEl: HTMLElement) {
    let slot = 0
    tabEls().forEach((el) => {
      if (el === draggedEl) return
      const rect = el.getBoundingClientRect()
      if (clientX > rect.left + rect.width / 2) slot += 1
    })
    return slot
  }

  function trackPointer(state: DragState, clientX: number) {
    if (dragRef.current !== state) return
    const contentRect = contentRef.current?.getBoundingClientRect()
    if (!contentRect) return
    const slotLeft = contentRect.left + state.el.offsetLeft
    state.el.style.transform = `translateX(${clientX - state.grabOffsetX - slotLeft}px)`
  }

  function queueTrack(state: DragState, clientX: number) {
    if (dragFrameRef.current !== null) cancelAnimationFrame(dragFrameRef.current)
    dragFrameRef.current = requestAnimationFrame(() => {
      dragFrameRef.current = null
      trackPointer(state, clientX)
    })
  }

  function beginDrag(event: ReactPointerEvent<HTMLDivElement>, tab: WebTab) {
    if (event.button !== 0) return
    if ((event.target as HTMLElement).closest('.webtab__close')) return
    const rect = event.currentTarget.getBoundingClientRect()
    dragRef.current = {
      id: tab.id,
      el: event.currentTarget,
      startX: event.clientX,
      lastX: event.clientX,
      grabOffsetX: event.clientX - rect.left,
      moved: false,
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
    }
    onSelect(tab.id)
  }

  function moveDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const state = dragRef.current
    if (!state) return
    const clientX = event.clientX
    state.lastX = clientX

    if (!state.moved) {
      if (Math.abs(clientX - state.startX) < DRAG_THRESHOLD_PX) return
      state.moved = true
      setDraggingId(state.id)
    }

    queueTrack(state, clientX)
  }

  function endDrag() {
    const state = dragRef.current
    dragRef.current = null
    if (dragFrameRef.current !== null) {
      cancelAnimationFrame(dragFrameRef.current)
      dragFrameRef.current = null
    }
    if (!state) return
    setDraggingId(null)

    if (!state.moved) {
      state.el.style.transform = ''
      return
    }

    const from = tabEls().indexOf(state.el)
    const to = slotFor(state.lastX, state.el)
    captureRects()

    if (from !== -1 && to !== from) {
      state.el.style.transform = ''
      onReorder(from, to)
      return
    }

    state.el.style.transition = `transform ${REORDER_TRANSITION_MS}ms ease-in-out`
    state.el.style.transform = ''
    window.setTimeout(() => {
      state.el.style.transition = ''
    }, REORDER_TRANSITION_MS + 20)
  }

  /* Double-click on the empty strip adds a tab. */
  function onStripDoubleClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) onNew()
  }

  return (
    <div className="webtabs">
      <div className="webtabs__list" ref={contentRef} role="tablist" aria-label="Browser tabs" onDoubleClick={onStripDoubleClick}>
        {tabs.map((tab) => {
          const active = tab.id === activeId
          const dragging = tab.id === draggingId
          return (
            <div
              key={tab.id}
              className={`webtab${active ? ' is-active' : ''}${dragging ? ' is-dragging' : ''}`}
              data-tab-id={tab.id}
              onPointerDown={(event) => beginDrag(event, tab)}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onLostPointerCapture={endDrag}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault()
                  onClose(tab.id)
                }
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                className="webtab__main"
                title={tab.title}
                onClick={() => onSelect(tab.id)}
              >
                <span className="webtab__icon">
                  <WebTabIcon url={tab.url} />
                </span>
                <TabTitle title={tab.title} />
              </button>
              <button
                type="button"
                className="webtab__close"
                aria-label={`Close ${tab.title}`}
                title={`Close ${tab.title}`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation()
                  onClose(tab.id)
                }}
              >
                <Icon name="close" />
              </button>
            </div>
          )
        })}
        <button type="button" className="webtabs__add" aria-label="New browser tab" title="New browser tab" onClick={onNew}>
          <Icon name="add" />
        </button>
      </div>
    </div>
  )
}
