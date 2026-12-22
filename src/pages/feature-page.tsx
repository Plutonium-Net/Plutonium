import Icon from '@/ui/icon'
import { surfaceFor } from '@/lib/launcher'
import type { PlutoRoute } from '@/lib/pluto-routes'

export default function FeaturePage({
  page,
  onHome,
  onOpenSettings,
}: {
  page: PlutoRoute
  onHome: () => void
  onOpenSettings: () => void
}) {
  const surface = surfaceFor(page.id)

  if (!surface) {
    return (
      <div className="feature">
        <div className="feature__hero">
          <span className="feature__icon">
            <Icon name="help" />
          </span>
          <div>
            <h1>Page not found</h1>
            <p>This address is not a Plutonium page. Check the link, go home, or search from the launcher.</p>
          </div>
        </div>
        <div className="feature__actions">
          <button type="button" className="btn btn--tonal" onClick={onHome}>
            <Icon name="home" />
            Go home
          </button>
          <button type="button" className="btn btn--outlined" onClick={onOpenSettings}>
            <Icon name="settings" />
            Open settings
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="feature">
      <div className="feature__hero">
        <span className="feature__icon">
          <Icon name={surface.icon} />
        </span>
        <div>
          <h1>{surface.title}</h1>
          <p>{surface.sub}</p>
        </div>
      </div>

      <div className="feature__status">
        <Icon name="construction" />
        <span>
          <strong>{surface.title}</strong> is next in the v4 rebuild. The new shell, theme, launcher, dashboard and
          settings already run here. This surface keeps its features from the old app and moves into v4 in a later
          step.
        </span>
      </div>

      <section className="card">
        <h2 className="settings-card__title">What moves here</h2>
        <p className="settings-card__desc">The same features as the current app, rebuilt on the v4 tokens and shell.</p>
        <ul className="feature__list">
          {surface.bullets.map((bullet) => (
            <li key={bullet}>
              <Icon name="radio_button_unchecked" />
              <span>{bullet}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="feature__actions">
        <button type="button" className="btn btn--tonal" onClick={onHome}>
          <Icon name="home" />
          Go home
        </button>
        <button type="button" className="btn btn--outlined" onClick={onOpenSettings}>
          <Icon name="settings" />
          Open settings
        </button>
      </div>
    </div>
  )
}
