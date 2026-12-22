import Icon from '@/ui/icon'
import Join from './join'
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
      <div className={`side-menu${closing ? ' is-closing' : ''}`} style={{ top }} role="menu" aria-label="Account menu">
        <Join corner="tl" />
        <Join corner="bl" />
        <div className="side-menu__name">{display}</div>
        <div className="side-menu__status">{status}</div>
        <div className="side-menu__rule" />
        {user ? (
          <>
            <button
              type="button"
              className="side-menu__item"
              role="menuitem"
              onClick={() => {
                onClose()
                onOpenSettings('account')
              }}
            >
              <Icon name="manage_accounts" />
              Account settings
            </button>
            <button
              type="button"
              className="side-menu__item"
              role="menuitem"
              onClick={() => {
                onClose()
                onOpenSettings('appearance')
              }}
            >
              <Icon name="palette" />
              Appearance
            </button>
            <button
              type="button"
              className="side-menu__item side-menu__item--danger"
              role="menuitem"
              onClick={() => {
                signOut()
                pushToast('Signed out', 'logout')
                onClose()
              }}
            >
              <Icon name="logout" />
              Sign out
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="side-menu__item"
              role="menuitem"
              onClick={() => {
                onClose()
                onSignIn()
              }}
            >
              <Icon name="login" />
              Sign in
            </button>
            <button
              type="button"
              className="side-menu__item"
              role="menuitem"
              onClick={() => {
                onClose()
                onOpenSettings('account')
              }}
            >
              <Icon name="manage_accounts" />
              Account settings
            </button>
            <button
              type="button"
              className="side-menu__item"
              role="menuitem"
              onClick={() => {
                onClose()
                onOpenSettings('appearance')
              }}
            >
              <Icon name="palette" />
              Appearance
            </button>
          </>
        )}
      </div>
    </>
  )
}
