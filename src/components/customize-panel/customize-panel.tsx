import { selectBackground, subscribeBackground, getBackgroundChoice } from '@/components/backgrounds/background-store'
import { BACKGROUNDS } from '@/components/backgrounds/registry'
import GlassHighlight from '@/components/glass-highlight/glass-highlight'
import GlassPanel from '@/components/glass-panel/glass-panel'
import { useAccent } from '@/hooks/use-accent'
import { useAccount } from '@/hooks/use-account'
import { useAds } from '@/hooks/use-ads'
import { useDock } from '@/hooks/use-dock'
import { useSeasonal } from '@/hooks/use-season'
import { ACCENTS, selectAccent } from '@/lib/accent'
import { startAdsCheckout, turnAdsOff, turnAdsOn } from '@/lib/ads'
import { setDockVisible, type DockSectionId } from '@/lib/dock'
import { seasonFor, setSeasonal } from '@/lib/season'
import { useSyncExternalStore, useState, type CSSProperties, type FormEvent } from 'react'
import './customize-panel.css'

const DOCK_SECTIONS: { id: DockSectionId; label: string }[] = [
  { id: 'weather', label: 'Weather' },
  { id: 'system', label: 'System' },
]

export default function CustomizePanel({ onClose }: { onClose: () => void }) {
  const choice = useSyncExternalStore(subscribeBackground, getBackgroundChoice, getBackgroundChoice)
  const dock = useDock()
  const accent = useAccent()
  const seasonal = useSeasonal()
  const account = useAccount()
  const ads = useAds()
  const [unlocking, setUnlocking] = useState(false)
  const [password, setPassword] = useState('')
  const [unlockBusy, setUnlockBusy] = useState(false)
  const [adsError, setAdsError] = useState('')
  const signedIn = account.user !== null
  const adsOn = signedIn && !ads.disabled
  const preset = seasonal ? seasonFor() : null
  const locked = preset !== null
  const hint = locked ? preset.name : seasonal ? 'No preset this month' : 'Custom'

  async function applyPassword(event: FormEvent) {
    event.preventDefault()
    if (!password.trim()) return
    setUnlockBusy(true)
    setAdsError('')
    try {
      await turnAdsOff(password)
      setPassword('')
      setUnlocking(false)
    } catch (err) {
      setAdsError(err instanceof Error ? err.message : 'That admin password is not correct')
    } finally {
      setUnlockBusy(false)
    }
  }

  async function stripeCheckout() {
    setAdsError('')
    try {
      await startAdsCheckout()
    } catch (err) {
      setAdsError(err instanceof Error ? err.message : 'Stripe checkout is not available yet')
    }
  }

  return (
    <GlassPanel className="customize-panel" tint>
      <div className="customize-panel__head">
        <span className="customize-panel__title">Customize</span>
        <button className="customize-panel__close" type="button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={seasonal}
        aria-label="Seasonal themes"
        className={`customize-panel__row customize-panel__switch-row${seasonal ? ' is-active' : ''}`}
        onClick={() => setSeasonal(!seasonal)}
      >
        {seasonal && <GlassHighlight />}
        <span className="customize-panel__name">Seasonal</span>
        <span className="customize-panel__hint">{hint}</span>
        <span className={`customize-panel__switch${seasonal ? ' is-on' : ''}`} aria-hidden="true">
          <span className="customize-panel__knob" />
        </span>
      </button>

      <div className={`customize-panel__group${locked ? ' is-locked' : ''}`}>
        <div className="customize-panel__label">Accent</div>
        <div className="customize-panel__swatches">
          {ACCENTS.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`customize-panel__swatch${option.id === accent.id ? ' is-active' : ''}`}
              style={{ '--swatch': option.hex } as CSSProperties}
              aria-label={option.name}
              aria-pressed={option.id === accent.id}
              title={option.name}
              disabled={locked}
              onClick={() => selectAccent(option.id)}
            />
          ))}
        </div>
      </div>

      <div className={`customize-panel__group${locked ? ' is-locked' : ''}`}>
        <div className="customize-panel__label">Background</div>
        <div className="customize-panel__previews">
          {BACKGROUNDS.map((option) => {
            const active = option.id === choice
            const Preview = option.Preview
            return (
              <button
                key={option.id}
                type="button"
                className={`customize-panel__preview${active ? ' is-active' : ''}`}
                style={option.preview ? { backgroundImage: option.preview } : undefined}
                aria-label={option.name}
                aria-pressed={active}
                title={option.name}
                disabled={locked}
                onClick={() => selectBackground(option.id)}
              >
                {Preview && <Preview />}
                <span className="customize-panel__preview-name">{option.name}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="customize-panel__group">
        <div className="customize-panel__label">Dock</div>
        <div className="customize-panel__list">
          {DOCK_SECTIONS.map((section) => {
            const shown = dock[section.id]
            return (
              <button
                key={section.id}
                type="button"
                role="switch"
                aria-checked={shown}
                aria-label={`${section.label} dock section`}
                className="customize-panel__row customize-panel__switch-row"
                onClick={() => setDockVisible(section.id, !shown)}
              >
                <span className="customize-panel__name">{section.label}</span>
                <span className="customize-panel__hint">{shown ? 'Shown' : 'Hidden'}</span>
                <span className={`customize-panel__switch${shown ? ' is-on' : ''}`} aria-hidden="true">
                  <span className="customize-panel__knob" />
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="customize-panel__group">
        <div className="customize-panel__label">Ads</div>
        <div className="customize-panel__list">
          <button
            type="button"
            role="switch"
            aria-checked={adsOn}
            aria-label="Show ads"
            className={`customize-panel__row customize-panel__switch-row${adsOn ? ' is-active' : ''}`}
            onClick={() => {
              if (!signedIn) {
                window.dispatchEvent(new Event('plu:open-account'))
                return
              }
              if (ads.disabled) {
                turnAdsOn()
                setUnlocking(false)
                setPassword('')
                setAdsError('')
                return
              }
              setUnlocking((open) => !open)
              setAdsError('')
            }}
          >
            {adsOn && <GlassHighlight />}
            <span className="customize-panel__name">Show ads</span>
            <span className="customize-panel__hint">
              {!signedIn ? 'Sign in' : !ads.ready ? 'Syncing…' : ads.disabled ? 'Off' : 'On'}
            </span>
            <span className={`customize-panel__switch${adsOn ? ' is-on' : ''}`} aria-hidden="true">
              <span className="customize-panel__knob" />
            </span>
          </button>

          {unlocking && signedIn && !ads.disabled && (
            <form className="customize-panel__unlock" onSubmit={(event) => void applyPassword(event)}>
              <input
                className="customize-panel__unlock-input"
                type="password"
                value={password}
                autoComplete="current-password"
                placeholder="Admin password"
                aria-label="Admin password"
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="submit"
                className="customize-panel__unlock-btn"
                disabled={unlockBusy || !password.trim()}
              >
                {unlockBusy ? 'Checking…' : 'Turn off ads'}
              </button>
              <button
                type="button"
                className="customize-panel__unlock-link"
                onClick={() => void stripeCheckout()}
              >
                Or pay with Stripe
              </button>
              {adsError && (
                <p className="customize-panel__unlock-note" role="alert">
                  {adsError}
                </p>
              )}
            </form>
          )}
        </div>
      </div>
    </GlassPanel>
  )
}
