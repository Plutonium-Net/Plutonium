import { useCallback, useEffect, useRef, useState } from 'react'
import Toggle from '@/features/components/settings-page/toggle'
import { useNet } from '@/features/hooks/use-net'
import { isSignedIn, onAuthChange } from '@/lib/cloud-store'
import { installExtensionFile, onExtensionsChange, removeExtension, setExtensionOn } from '@/features/lib/extensions/sapphire'
import { listStored, type StoredExtension } from '@/features/lib/extensions/store'
import { lastSyncedAt, pullExtensions, pushExtensions } from '@/features/lib/extensions/sync'
import { getPref, setPref } from '@/lib/prefs'
import './extensions.css'

const SYNC_KEY = 'extSync'

function size(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function when(date: Date | null) {
  if (!date) return 'never synced'
  return `last synced ${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
}

/*
 * Settings, extensions. Install a package, see what is installed, and keep the
 * set on the account. Extensions only run in the Scramjet V2 engine, so the
 * section says when that engine is not the current one.
 */
export default function Extensions() {
  const { engine } = useNet()
  const [items, setItems] = useState<StoredExtension[]>([])
  const [signedIn, setSignedIn] = useState(isSignedIn)
  const [syncOn, setSyncOn] = useState(() => getPref<boolean>(SYNC_KEY) === true)
  const [busy, setBusy] = useState<'install' | 'sync' | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [synced, setSynced] = useState<Date | null>(null)
  const picker = useRef<HTMLInputElement>(null)

  const refresh = useCallback(() => {
    void listStored().then(setItems)
  }, [])

  useEffect(() => {
    refresh()
    return onExtensionsChange(refresh)
  }, [refresh])

  useEffect(() => onAuthChange((user) => setSignedIn(!!user)), [])

  useEffect(() => {
    if (!signedIn) return
    void lastSyncedAt().then(setSynced)
  }, [signedIn])

  // A signed-in account with sync on brings its extensions in on open.
  useEffect(() => {
    if (!signedIn || !syncOn) return
    let live = true
    void pullExtensions()
      .then((added) => {
        if (!live || !added) return
        refresh()
        setNote(`${added} ${added === 1 ? 'extension' : 'extensions'} came from your account.`)
        void lastSyncedAt().then(setSynced)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [signedIn, syncOn, refresh])

  async function pushIfSynced() {
    if (!signedIn || !syncOn) return
    try {
      await pushExtensions()
      setSynced(new Date())
    } catch (err) {
      console.warn('[extensions] push failed:', err)
    }
  }

  async function pick(file: File) {
    setError('')
    setNote('')
    setBusy('install')
    try {
      await installExtensionFile(file)
      setNote(`${file.name} is installed.`)
      refresh()
      await pushIfSynced()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That file did not install.')
    } finally {
      setBusy(null)
    }
  }

  async function toggle(extension: StoredExtension, on: boolean) {
    setError('')
    setNote('')
    setItems((current) => current.map((item) => (item.id === extension.id ? { ...item, enabled: on } : item)))
    await setExtensionOn(extension.id, on)
    setNote(`${extension.name} is ${on ? 'on' : 'off'}.`)
    refresh()
  }

  async function remove(extension: StoredExtension) {
    setError('')
    setNote('')
    await removeExtension(extension.id)
    setNote(`${extension.name} was removed.`)
    refresh()
    void pushIfSynced()
  }

  async function syncNow() {
    setError('')
    setNote('')
    setBusy('sync')
    try {
      const pulled = await pullExtensions()
      const pushed = await pushExtensions()
      refresh()
      setSynced(new Date())
      setNote(`${pushed} sent, ${pulled} received.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed.')
    } finally {
      setBusy(null)
    }
  }

  function changeSync(on: boolean) {
    setSyncOn(on)
    setPref(SYNC_KEY, on)
  }

  return (
    <div className="settings-page__account">
      <div className="settings-page__grid">
        <section className="settings-page__row settings-page__row--wide">
          <h2 className="settings-page__row-title">add an extension</h2>
          <p className="settings-page__row-desc">
            a packed .crx file, or a zipped extension folder. it runs inside the scramjet v2 engine.
          </p>
          <div className="settings-ext__actions">
            <input
              ref={picker}
              className="settings-ext__file"
              type="file"
              accept=".crx,.zip,application/x-chrome-extension,application/zip"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void pick(file)
              }}
            />
            <button
              type="button"
              className="settings-ext__add"
              disabled={busy === 'install'}
              onClick={() => picker.current?.click()}
            >
              {busy === 'install' ? 'installing…' : 'choose file'}
            </button>
            <span className="settings-ext__hint">
              {engine === 'runtimev2'
                ? 'the scramjet v2 engine is on.'
                : 'extensions need the scramjet v2 engine. switch to it under proxy engine.'}
            </span>
          </div>
          {error && <p className="settings-ext__error">{error}</p>}
          {note && !error && <p className="settings-ext__note">{note}</p>}
        </section>

        <section className="settings-page__row settings-page__row--wide">
          <h2 className="settings-page__row-title">installed</h2>
          <p className="settings-page__row-desc">
            {items.length === 0
              ? 'nothing installed yet.'
              : `${items.length} ${items.length === 1 ? 'extension' : 'extensions'}.`}
          </p>

          {items.length > 0 && (
            <ul className="settings-ext__list">
              {items.map((extension) => (
                <li className="settings-ext__item" key={extension.id}>
                  <span className="settings-ext__mark" aria-hidden="true">
                    {extension.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="settings-ext__meta">
                    <span className="settings-ext__name">{extension.name}</span>
                    <span className="settings-ext__sub">
                      {extension.version ? `v${extension.version} · ` : ''}
                      {size(extension.bytes.byteLength)} · {extension.filename}
                    </span>
                  </span>
                  <span className="settings-ext__tag">
                    {extension.enabled === false ? 'off' : 'installed'}
                  </span>
                  <Toggle
                    on={extension.enabled !== false}
                    onChange={(on) => void toggle(extension, on)}
                    label={`${extension.name} on`}
                  />
                  <button
                    type="button"
                    className="settings-ext__remove"
                    onClick={() => void remove(extension)}
                    aria-label={`Remove ${extension.name}`}
                  >
                    remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="settings-page__row settings-page__row--wide">
          <h2 className="settings-page__row-title">cloud sync</h2>
          <p className="settings-page__row-desc">
            keep your extensions on your account, so they come back on any device you sign in to.
            {signedIn ? '' : ' sign in first.'}
          </p>
          <div className="settings-ext__sync">
            <Toggle on={syncOn} onChange={changeSync} label="Sync extensions" disabled={!signedIn} />
            <span className="settings-ext__hint">{signedIn ? when(synced) : 'not signed in'}</span>
            <button
              type="button"
              className="settings-ext__sync-now"
              onClick={() => void syncNow()}
              disabled={!signedIn || busy !== null}
            >
              {busy === 'sync' ? 'syncing…' : 'sync now'}
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
