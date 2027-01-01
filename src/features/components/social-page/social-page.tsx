import { useEffect, useState } from 'react'
import ChatPage from '@/features/components/chat-page/chat-page'
import FriendsPage from '@/features/components/friends-page/friends-page'
import PhonePage from '@/features/components/phone-page/phone-page'
import PluIcon from '@/features/components/plu-icon/plu-icon'
import { useSocial } from '@/features/hooks/use-social'
import './social-page.css'

export type SocialSection = 'chats' | 'members' | 'calls'

const TABS: { id: SocialSection; label: string; icon: 'chat' | 'friends' | 'phone' }[] = [
  { id: 'chats', label: 'Chats', icon: 'chat' },
  { id: 'members', label: 'Members', icon: 'friends' },
  { id: 'calls', label: 'Calls', icon: 'phone' },
]

type Props = {
  section?: SocialSection
  conversationId?: string
}

export default function SocialPage({ section = 'chats', conversationId = '' }: Props) {
  const social = useSocial()
  const [tab, setTab] = useState<SocialSection>(section)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setTab(section)
  }, [section])

  async function update(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that setting.')
    } finally {
      setBusy(false)
    }
  }

  const dmsOn = !social.settings.dmsOff
  const showPrivacy = social.status === 'ready' && Boolean(social.account)

  return (
    <section className="social-page" aria-label="Social">
      <div className="social-page__inner">
        <div className="social-page__body">
          <nav className="social-page__nav" aria-label="Social sections">
            <div className="social-page__brand">
              <span className="social-page__brand-orb" aria-hidden="true">
                <PluIcon name="friends" size={16} />
              </span>
              <span className="social-page__brand-copy">
                <span className="social-page__brand-name">Social</span>
                <span className="social-page__brand-vibe">Chats, members and calls</span>
              </span>
            </div>

            <div className="social-page__group" role="tablist" aria-label="Social sections">
              <span className="social-page__group-label">social</span>
              {TABS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === entry.id}
                  className={`social-page__link${tab === entry.id ? ' is-active' : ''}`}
                  onClick={() => setTab(entry.id)}
                >
                  <PluIcon name={entry.icon} size={17} />
                  <span className="social-page__link-text">{entry.label}</span>
                </button>
              ))}
            </div>

            <div className="social-page__rule" aria-hidden="true" />

            <p className="social-page__note">
              Messages are end-to-end encrypted. Calls connect to the best online Plutonium voice relay.
            </p>

            {showPrivacy && (
              <div className="social-page__privacy">
                <span className="social-page__privacy-label">
                  <PluIcon name="lock" size={13} />
                  privacy
                </span>

                <div className="social-page__privacy-item">
                  <div className="social-page__privacy-head">
                    <span className="social-page__privacy-title">Public user list</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={social.listed}
                      aria-label="Public user list"
                      className={`social-page__switch${social.listed ? ' is-on' : ''}`}
                      disabled={busy}
                      onClick={() => void update(() => social.setListed(!social.listed))}
                    >
                      <span />
                    </button>
                  </div>
                  <span className="social-page__privacy-desc">
                    Show your handle, name and photo in the list of people. Turn off to hide yourself from the list.
                    On by default.
                  </span>
                </div>

                <div className="social-page__privacy-item">
                  <div className="social-page__privacy-head">
                    <span className="social-page__privacy-title">Direct messages</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={dmsOn}
                      aria-label="Direct messages"
                      className={`social-page__switch${dmsOn ? ' is-on' : ''}`}
                      disabled={busy}
                      onClick={() => void update(() => social.updateSettings({ dmsOff: dmsOn }))}
                    >
                      <span />
                    </button>
                  </div>
                  <span className="social-page__privacy-desc">
                    When off, nobody can send messages in a DM that includes you.
                  </span>
                </div>

                <div className="social-page__privacy-item">
                  <div className="social-page__privacy-head">
                    <span className="social-page__privacy-title">Share my activity</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={social.account?.shareActivity === true}
                      aria-label="Share my activity"
                      className={`social-page__switch${social.account?.shareActivity === true ? ' is-on' : ''}`}
                      disabled={busy}
                      onClick={() => void update(() => social.setShareActivity(social.account?.shareActivity !== true))}
                    >
                      <span />
                    </button>
                  </div>
                  <span className="social-page__privacy-desc">
                    Let members see what you are doing and join you. Off by default.
                  </span>
                </div>

                {error && <p className="social-page__privacy-error">{error}</p>}
              </div>
            )}
          </nav>

          <div className="social-page__main">
            {tab === 'chats' && <ChatPage conversationId={conversationId} />}
            {tab === 'members' && <FriendsPage />}
            {tab === 'calls' && <PhonePage />}
          </div>
        </div>
      </div>
    </section>
  )
}
