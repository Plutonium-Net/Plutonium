import { useEffect, useRef, useState } from 'react'
import Icon from '@/ui/icon'
import Switch from '@/ui/switch'
import { useListenParty } from '@/features/hooks/use-listen-party'
import { useMusicPlayer } from '@/features/hooks/use-music-player'
import {
  listenPartyCanControl,
  listenPartyIsAdmin,
  partyAddTrack,
  partyJumpTo,
  partyRemoveTrack,
  setListenPartyControl,
} from '@/features/lib/listen-party'
import { artUrl, searchMusic, type MusicTrack } from '@/features/lib/music/api'
import { trackOf } from '@/features/lib/music/player'
import './listen-party.css'

/* The music page shows this layout while the user is in a music listening
   party. The host owns playback; guests can act when control is turned on. */
export default function MusicPartyView() {
  const party = useListenParty()
  const player = useMusicPlayer()
  const meta = party.meta
  const track = trackOf(player)
  const playing = player.state === 'playing' || player.state === 'loading'
  const canControl = listenPartyCanControl(party)
  const canManage = party.role === 'host' || (party.role === 'guest' && listenPartyIsAdmin(party))

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<MusicTrack[]>([])
  const [searchState, setSearchState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [notice, setNotice] = useState('')
  const noticeTimer = useRef<number | null>(null)

  useEffect(() => {
    const term = query.trim()
    if (term.length < 2) {
      setResults([])
      setSearchState('idle')
      return undefined
    }
    const controller = new AbortController()
    let alive = true
    setSearchState('loading')
    const timer = window.setTimeout(() => {
      searchMusic(term, controller.signal)
        .then((found) => {
          if (!alive) return
          setResults(found.items)
          setSearchState('ready')
        })
        .catch(() => {
          if (alive && !controller.signal.aborted) setSearchState('error')
        })
    }, 320)
    return () => {
      alive = false
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [query])

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
    },
    [],
  )

  function flash(message: string) {
    setNotice(message)
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(''), 2200)
  }

  function addTrack(item: MusicTrack) {
    if (!partyAddTrack(item)) {
      flash('Only the host can add songs right now.')
      return
    }
    flash('Added to the shared queue.')
  }

  const artwork = artUrl(track?.artwork)

  return (
    <div className="party-view">
      <section className="party-view__hero glass">
        <div className="party-view__hero-copy">
          <p className="party-view__eyebrow">Listening party</p>
          <h2>{track?.title || meta?.title || 'Music party'}</h2>
          <p className="party-view__sub">
            {party.role === 'host' ? 'You are hosting' : `Hosted by ${meta?.hostName ?? 'a member'}`}
            {' · '}
            {party.members.length === 1 ? '1 listener' : `${party.members.length} listeners`}
          </p>
        </div>
        {canManage && meta && party.meta?.kind === 'music' && (
          <div className="party-view__switch">
            <div className="party-view__switch-copy">
              <strong>Guest control</strong>
              <span>
                {meta.allowControl ? 'On · guests can change the music' : 'Off · only you and admins'}
              </span>
            </div>
            <Switch
              label="Let guests play, skip, seek and add songs"
              checked={meta.allowControl}
              onChange={(next) => void setListenPartyControl(next)}
            />
          </div>
        )}
      </section>

      <p className={`party-view__status${canControl ? ' is-allowed' : ''}`}>
        <Icon name={canControl ? 'graphic_eq' : 'info'} />
        <span>
          {canControl
            ? party.role === 'host'
              ? 'You control playback and the queue. Invite members from the headphones button in the player bar.'
              : 'You can play, skip, seek and add songs to the shared queue.'
            : 'Only the host can change the music. You can still listen and change your own volume.'}
        </span>
      </p>

      <div className="party-view__grid">
        <section className="party-view__card party-view__now glass">
          <div className="party-view__art">
            {artwork ? (
              <img src={artwork} alt="" draggable={false} />
            ) : (
              <Icon name="music_note" />
            )}
          </div>
          <p className="party-view__eyebrow">{playing ? 'Now playing' : track ? 'Paused' : 'Waiting'}</p>
          <h3>{track?.title ?? 'Nothing playing'}</h3>
          <p className="party-view__sub">
            {track
              ? [track.artist, track.album].filter(Boolean).join(' · ') || 'Unknown artist'
              : 'The host has not started a song yet.'}
          </p>
        </section>

        <section className="party-view__card party-view__queue glass">
          <div className="party-view__card-head">
            <div className="party-view__card-title">
              <Icon name="queue_music" />
              <h3>Shared queue</h3>
            </div>
            <span className="party-view__count">{player.queue.length}</span>
          </div>
          {player.queue.length === 0 && (
            <p className="party-view__note">The queue is empty. Add a song to get started.</p>
          )}
          {player.queue.length > 0 && (
            <ol className="party-view__queue-list">
              {player.queue.map((item, index) => {
                const current = index === player.index
                return (
                  <li
                    key={`${item.source ?? 'track'}:${item.id}:${index}`}
                    className={`party-view__queue-item${current ? ' is-current' : ''}`}
                  >
                    <button
                      type="button"
                      className="party-view__queue-hit"
                      onClick={() => {
                        if (!canControl) {
                          flash('Only the host can change the song right now.')
                          return
                        }
                        partyJumpTo(index)
                      }}
                      disabled={!canControl}
                      title={canControl ? `Play ${item.title}` : 'Only the host can change the song'}
                    >
                      <span className="party-view__queue-index">
                        {current ? <Icon name="graphic_eq" /> : index + 1}
                      </span>
                      <span className="party-view__queue-text">
                        <span className="party-view__queue-title">{item.title}</span>
                        <span className="party-view__queue-artist">{item.artist || 'Unknown artist'}</span>
                      </span>
                    </button>
                    {canControl && (
                      <button
                        type="button"
                        className="party-view__queue-remove"
                        onClick={() => partyRemoveTrack(index)}
                        aria-label={`Remove ${item.title} from the queue`}
                        title="Remove from queue"
                      >
                        <Icon name="close" />
                      </button>
                    )}
                  </li>
                )
              })}
            </ol>
          )}
        </section>

        <section className="party-view__card party-view__add glass">
          <div className="party-view__card-head">
            <div className="party-view__card-title">
              <Icon name="library_add" />
              <h3>Add a song</h3>
            </div>
          </div>
          {!canControl && (
            <p className="party-view__note">
              Only the host can add songs right now. Ask the host for control or to make you an admin.
            </p>
          )}
          <label className="field party-view__search">
            <Icon name="search" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search songs, artists…"
              aria-label="Search songs to add"
              spellCheck={false}
            />
            {query.length > 0 && (
              <button
                type="button"
                className="icon-btn party-view__search-clear"
                onClick={() => setQuery('')}
                aria-label="Clear search"
              >
                <Icon name="close" />
              </button>
            )}
          </label>
          {searchState === 'loading' && <p className="party-view__note">Searching…</p>}
          {searchState === 'error' && <p className="party-view__note">Search is unavailable right now.</p>}
          {searchState === 'ready' && results.length === 0 && (
            <p className="party-view__note">No matches.</p>
          )}
          {results.length > 0 && (
            <ul className="party-view__results">
              {results.map((item, index) => (
                <li key={`${item.source ?? 'track'}:${item.id}:${index}`} className="party-view__result">
                  <span className="party-view__result-text">
                    <span className="party-view__queue-title">{item.title}</span>
                    <span className="party-view__queue-artist">{item.artist || 'Unknown artist'}</span>
                  </span>
                  <button
                    type="button"
                    className="party-view__result-add"
                    onClick={() => addTrack(item)}
                    disabled={!canControl}
                    title={canControl ? 'Add to the shared queue' : 'Only the host can add songs'}
                  >
                    <Icon name="add" />
                    Add
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {notice && (
        <p className="party-view__notice" role="status" aria-live="polite">
          {notice}
        </p>
      )}
    </div>
  )
}
