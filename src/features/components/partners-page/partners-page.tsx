import { useEffect, useMemo, useState } from 'react'
import {
  fetchPartners,
  linkLabel,
  partnerMarkdown,
  type DiscordInvite,
  type Partner,
} from '@/features/lib/partners'
import { renderMarkdown } from '@/features/lib/markdown'
import './partners-page.css'

const DiscordMark = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path
      d="M19.3 5.6A16 16 0 0 0 15.3 4.4l-.2.4a12 12 0 0 1 3.5 1.8 14.5 14.5 0 0 0-13.2 0 12 12 0 0 1 3.5-1.8l-.2-.4a16 16 0 0 0-4 1.2C2.3 9.7 1.5 13.7 1.9 17.7a16.2 16.2 0 0 0 4.9 2.5l.7-1.2a10.5 10.5 0 0 1-1.7-.8l.4-.3a11.6 11.6 0 0 0 9.6 0l.4.3a10.5 10.5 0 0 1-1.7.8l.7 1.2a16.2 16.2 0 0 0 4.9-2.5c.5-4.6-.8-8.6-2.7-12.1ZM8.5 15.3c-.9 0-1.7-.8-1.7-1.9s.8-1.9 1.7-1.9 1.7.9 1.7 1.9-.8 1.9-1.7 1.9Zm7 0c-.9 0-1.7-.8-1.7-1.9s.8-1.9 1.7-1.9 1.7.9 1.7 1.9-.8 1.9-1.7 1.9Z"
      fill="currentColor"
      stroke="none"
    />
  </svg>
)

type PartnerEntry = {
  partner: Partner
  invite: DiscordInvite | null
}

function DiscordEmbed({ partner, invite }: { partner: Partner; invite: DiscordInvite | null }) {
  const href = partner.discord

  if (!href) return null

  return (
    <a className="partners-discord" href={href} target="_blank" rel="noopener noreferrer">
      <span className="partners-discord__head">
        <span className="partners-discord__mark">
          {invite?.icon ? (
            <img className="partners-discord__photo" src={invite.icon} alt="" draggable={false} />
          ) : (
            <DiscordMark />
          )}
        </span>
        <span className="partners-discord__titles">
          <span className="partners-discord__eyebrow">discord</span>
          <span className="partners-discord__title">{invite?.name ?? partner.name}</span>
        </span>
      </span>

      {(invite?.members != null || invite?.online != null) && (
        <span className="partners-discord__counts">
          {invite.online != null && (
            <span className="partners-discord__count">
              <span className="partners-discord__online-dot" aria-hidden="true" />
              {invite.online.toLocaleString()} online
            </span>
          )}
          {invite.members != null && (
            <span className="partners-discord__count">{invite.members.toLocaleString()} members</span>
          )}
        </span>
      )}

      <span className="partners-discord__invite">{href.replace(/^https?:\/\//, '')}</span>
      <span className="partners-discord__join">join the server</span>
    </a>
  )
}

/* pluto://partners: one big card for each partner post in the Stelena forum
   channel (GET /partners on the bot). The whole ad text is rendered as
   GitHub-flavoured Markdown. The list is sorted by Discord member count, most
   members first; partners with no count known go last in name order. */
export default function PartnersPage() {
  const [entries, setEntries] = useState<PartnerEntry[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    fetchPartners()
      .then((list) => {
        // Stelena sends the invite details with every partner, so all member
        // counts are there as soon as the list has loaded.
        const withInvites = list.map((partner) => ({ partner, invite: partner.invite }))
        withInvites.sort((a, b) => {
          const membersA = a.invite?.members ?? -1
          const membersB = b.invite?.members ?? -1
          if (membersB !== membersA) return membersB - membersA
          return a.partner.name.localeCompare(b.partner.name)
        })
        if (alive) setEntries(withInvites)
      })
      .catch(() => {
        if (!alive) return
        setEntries([])
        setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [])

  const rendered = useMemo(
    () =>
      (entries ?? []).map(({ partner, invite }) => ({
        ...partner,
        invite,
        html: renderMarkdown(partnerMarkdown(partner.markdown)),
      })),
    [entries],
  )

  /* Count every listed partner and add up the members of all of them. */
  const stats = useMemo(() => {
    const list = entries ?? []
    return {
      projects: list.length,
      members: list.reduce((sum, entry) => sum + (entry.invite?.members ?? 0), 0),
    }
  }, [entries])

  return (
    <div className="partners-page">
      <div className="partners-page__inner">
        <header className="partners-page__head">
          <h1 className="partners-page__title">partners</h1>
          <p className="partners-page__lede">Projects that work with Plutonium Network.</p>
          {entries !== null && !failed && entries.length > 0 && (
            <p className="partners-page__stats">
              We are partnered with <strong>{stats.projects.toLocaleString()}</strong>{' '}
              {stats.projects === 1 ? 'project' : 'projects'} with a total amount of{' '}
              <strong>{stats.members.toLocaleString()}</strong> members.
            </p>
          )}
        </header>

        {entries === null && <p className="partners-page__empty">Loading partners…</p>}

        {entries !== null && failed && (
          <p className="partners-page__empty">Could not load partners from Stelena. Try again in a moment.</p>
        )}

        {entries !== null && !failed && entries.length === 0 && (
          <p className="partners-page__empty">No partners yet. Add a post to the partner forum on Discord.</p>
        )}

        <ul className="partners-page__list">
          {rendered.map((partner) => (
            <li key={partner.id}>
              <article className="partner-card">
                <div className="partner-card__main">
                  <h2 className="partner-card__name">{partner.name}</h2>
                  <div className="partner-markdown" dangerouslySetInnerHTML={{ __html: partner.html }} />

                  {partner.links.length > 0 && (
                    <div className="partner-card__links">
                      {partner.links.map((href) => (
                        <a
                          key={href}
                          className="partner-card__link"
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {linkLabel(href)}
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M7 17 17 7M9 7h8v8" />
                          </svg>
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                <aside className="partner-card__side">
                  <DiscordEmbed partner={partner} invite={partner.invite} />
                </aside>
              </article>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
