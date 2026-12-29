import { motion } from 'motion/react'
import Icon from '@/ui/icon'
import Join from './join'
import { popItem, popProps } from './pop-motion'
import { useAccount } from '@/hooks/use-account'
import { pushToast } from '@/lib/toast'

export default function SideMenu({
  anchorTop,
  closing = false,
  onClose,
  onOpenSettings,
  onSignIn,
}: {
  anchorTop: number
  closing?: boolean
  onClose: () => void
  onOpenSettings: (section: string) => void
  onSignIn: () => void
}) {
  const { user, signOut } = useAccount()
  const display = user?.displayName || user?.email || 'Guest'
  const status = user ? user.email : 'Not signed in'
  const top = Math.max(64, Math.min(anchorTop - 72, window.innerHeight - 280))

  return (
    <>
      <button type="button" className="popup-scrim" aria-label="Close account menu" onClick={onClose} />
      <motion.div
        className={`side-menu${closing ? ' is-closing' : ''}`}
        style={{ top }}
        role="menu"
        aria-label="Account menu"
        {...popProps(
          closing,
          { opacity: 0, x: 0, scale: 0.84 },
          { opacity: 1, x: 0, scale: 1 },
        )}
      >
        <Join corner="tl" />
        <Join corner="bl" />
        <div className="side-menu__name">{display}</div>
        <div className="side-menu__status">{status}</div>
        <div className="side-menu__rule" />
        {user ? (
          <>
            <motion.button
              type="button"
              className="side-menu__item"
              role="menuitem"
              {...popItem(0)}
              onClick={() => {
                onClose()
                onOpenSettings('account')
              }}
            >
              <Icon name="manage_accounts" />
              Account settings
            </motion.button>
            <motion.button
              type="button"
              className="side-menu__item"
              role="menuitem"
              {...popItem(1)}
              onClick={() => {
                onClose()
                onOpenSettings('appearance')
              }}
            >
              <Icon name="palette" />
              Appearance
            </motion.button>
            <motion.button
              type="button"
              className="side-menu__item side-menu__item--danger"
              role="menuitem"
              {...popItem(2)}
              onClick={() => {
                signOut()
                pushToast('Signed out', 'logout')
                onClose()
              }}
            >
              <Icon name="logout" />
              Sign out
            </motion.button>
          </>
        ) : (
          <>
            <motion.button
              type="button"
              className="side-menu__item"
              role="menuitem"
              {...popItem(0)}
              onClick={() => {
                onClose()
                onSignIn()
              }}
            >
              <Icon name="login" />
              Sign in
            </motion.button>
            <motion.button
              type="button"
              className="side-menu__item"
              role="menuitem"
              {...popItem(1)}
              onClick={() => {
                onClose()
                onOpenSettings('account')
              }}
            >
              <Icon name="manage_accounts" />
              Account settings
            </motion.button>
            <motion.button
              type="button"
              className="side-menu__item"
              role="menuitem"
              {...popItem(2)}
              onClick={() => {
                onClose()
                onOpenSettings('appearance')
              }}
            >
              <Icon name="palette" />
              Appearance
            </motion.button>
          </>
        )}
      </motion.div>
    </>
  )
}
