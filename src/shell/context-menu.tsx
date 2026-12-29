import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import Icon from '@/ui/icon'
import { calmMotion, popItem, popTransition } from './pop-motion'
import { buildPageGroups, type ContextGroup } from '@/lib/context-actions'
import type { PlutoRoute } from '@/lib/pluto-routes'
import './context-menu.css'

/* Right-click menu. On the bare desktop it shows Dashboard and Launcher. In a
   window it shows actions for that page. Inputs keep their normal menu. */
export default function ContextMenu({
  disabled,
  page,
  tabUrl,
  isWeb,
  canBack,
  canForward,
  onDashboard,
  onLauncher,
  onNewTab,
  onBack,
  onForward,
  onReload,
  onClose,
  onNavigate,
}: {
  disabled?: boolean
  page: PlutoRoute | null
  tabUrl: string
  isWeb: boolean
  canBack: boolean
  canForward: boolean
  onDashboard: () => void
  onLauncher: () => void
  onNewTab: () => void
  onBack: () => void
  onForward: () => void
  onReload: () => void
  onClose: () => void
  onNavigate: (input: string) => void
}) {
  const [pos, setPos] = useState<{ x: number; y: number; kind: 'desktop' | 'page' } | null>(null)
  const close = useCallback(() => setPos(null), [])

  useEffect(() => {
    if (disabled) {
      setPos(null)
      return
    }
    function onContext(event: MouseEvent) {
      const target = event.target
      if (!(target instanceof Element)) return
      if (
        target.closest(
          'input, textarea, select, [contenteditable="true"], .sidebar, .desk-handle, .dashboard, .launcher, .side-menu, .sliders, .context-menu, .popup-scrim, .lock-screen',
        )
      ) {
        return
      }
      event.preventDefault()
      const inWindow = !!target.closest('.win-slot')
      setPos({ x: event.clientX, y: event.clientY, kind: inWindow ? 'page' : 'desktop' })
    }
    window.addEventListener('contextmenu', onContext)
    return () => window.removeEventListener('contextmenu', onContext)
  }, [disabled])

  useEffect(() => {
    if (!pos) return
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setPos(null)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [pos, close])

  if (!pos) return null

  let groups: ContextGroup[]
  if (pos.kind === 'desktop') {
    groups = [
      {
        items: [
          { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', run: onDashboard },
          { id: 'launcher', label: 'Launcher', icon: 'search', run: onLauncher },
        ],
      },
    ]
  } else {
    groups = buildPageGroups({
      page,
      url: tabUrl,
      isWeb,
      canBack,
      canForward,
      go: onNavigate,
      newTab: onNewTab,
      back: onBack,
      forward: onForward,
      reload: onReload,
      close: onClose,
    })
  }

  let itemIndex = 0
  let count = 0
  let titles = 0
  for (const group of groups) {
    count += group.items.length
    if (group.title) titles += 1
  }
  const estimate = Math.min(window.innerHeight * 0.72, count * 40 + titles * 28 + groups.length * 12 + 18)
  const left = Math.max(8, Math.min(pos.x, window.innerWidth - 236))
  const top = Math.max(8, Math.min(pos.y, window.innerHeight - estimate - 8))

  function run(action: () => void) {
    setPos(null)
    action()
  }

  return (
    <>
      {pos && (
        <button
          type="button"
          className="popup-scrim context-menu__scrim"
          aria-label="Close menu"
          onClick={close}
          onContextMenu={(event) => {
            event.preventDefault()
            close()
          }}
        />
      )}
      <AnimatePresence>
        {pos && (
      <motion.div
        key="context-menu"
        className="context-menu"
        role="menu"
        aria-label={pos.kind === 'desktop' ? 'Desktop menu' : 'Page menu'}
        style={{ left, top }}
        onContextMenu={(event) => event.preventDefault()}
        initial={calmMotion() ? false : { opacity: 0, scale: 0.8 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.8, transition: popTransition(true) }}
        transition={popTransition(false)}
      >
        {groups.map((group, index) => (
          <div key={group.title ?? index} className="context-menu__group">
            {group.title && <div className="context-menu__title">{group.title}</div>}
            {group.items.map((item) => {
              const index = itemIndex
              itemIndex += 1
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  className={`context-menu__item${item.danger ? ' is-danger' : ''}`}
                  role="menuitem"
                  {...popItem(index)}
                  onClick={() => run(item.run)}
                >
                  <Icon name={item.icon} />
                  {item.label}
                </motion.button>
              )
            })}
          </div>
        ))}
      </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
