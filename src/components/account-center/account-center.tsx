import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Modal from '@/components/modal/modal'
import SignInView from '@/components/account-center/sign-in-view'
import AccountView from '@/components/account-center/account-view'
import { useAccount } from '@/hooks/use-account'
import { useProfilePhoto } from '@/hooks/use-profile-photo'
import './account-center.css'
const GREETINGS_URL = '/data/greetings.json'
const DEFAULT_GREETING = 'Welcome back'

function pickGreeting(list: unknown) {
  if (!Array.isArray(list)) return null
  const options = list.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  if (options.length === 0) return null
  return options[Math.floor(Math.random() * options.length)]
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .map((part) => part[0] ?? '')
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'U'
  )
}

export default function AccountCenter({ showTrigger = true }: { showTrigger?: boolean }) {
  const { user } = useAccount()
  const [open, setOpen] = useState(false)
  const { photo, fileRef, pickPhoto } = useProfilePhoto(user)
  // One pick per page load, from the greetings list.
  const [greeting, setGreeting] = useState(DEFAULT_GREETING)

  useEffect(() => {
    let alive = true
    void fetch(GREETINGS_URL)
      .then((res) => (res.ok ? res.json() : null))
      .then((list: unknown) => {
        const choice = pickGreeting(list)
        if (alive && choice) setGreeting(choice)
      })
      .catch(() => {
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    const openDialog = () => setOpen(true)
    window.addEventListener('plu:open-account', openDialog)
    return () => window.removeEventListener('plu:open-account', openDialog)
  }, [])

  useEffect(() => {
    if (!open) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open])

  const name = user?.displayName || user?.email?.split('@')[0] || 'Account'

  return (
    <>
      {showTrigger && (
        <>
          {/* The greeting is still fetched and kept in state, but it is not
              shown any more. */}
          <div className="account-corner">
          {user ? (
            <>
              {/* The avatar no longer opens the dialog. The dialog itself is
                  kept, and still opens from the plu:open-account event. */}
              <button type="button" className="account-trigger" aria-label={`Account: ${name}`} title={name}>
                {photo ? (
                  <img className="account-trigger__photo" src={photo} alt="" draggable={false} />
                ) : (
                  <span className="account-trigger__initials">{initials(name)}</span>
                )}
              </button>
            </>
          ) : (
            <button type="button" className="account-trigger account-trigger--signin">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="8.5" r="3.5" />
                <path d="M5 20a7 7 0 0 1 14 0" />
              </svg>
              Sign in
            </button>
          )}
        </div>
        </>
      )}

      {/* The trigger now sits in the top bar, which has its own stacking context.
          The dialog goes to the body so it stays above every page. */}
      {open && createPortal(
        <Modal className="account-center" label={user ? 'Account' : 'Sign in'} onClose={() => setOpen(false)}>
          <div className="account-center__head">
            <span className="account-center__title">{user ? 'Account' : 'Welcome to Plutonium'}</span>
            <button className="account-center__close" type="button" aria-label="Close" onClick={() => setOpen(false)}>
              ×
            </button>
          </div>
          <div className="account-center__body">
            {user ? (
              <AccountView user={user} photo={photo} onPickPhoto={() => fileRef.current?.click()} onClose={() => setOpen(false)} />
            ) : (
              <SignInView />
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              pickPhoto(event.target.files?.[0])
              event.target.value = ''
            }}
          />
        </Modal>,
        document.body,
      )}
    </>
  )
}
