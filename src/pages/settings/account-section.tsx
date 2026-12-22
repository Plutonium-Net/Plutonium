import AuthPanel from '@/ui/auth-panel'

export default function AccountSection() {
  return (
    <>
      <div className="settings__header">
        <h1>Account</h1>
        <p>Sign in to sync settings, schemes, history and supported data through Firebase.</p>
      </div>
      <section className="settings-card glass">
        <h2 className="settings-card__title">Your Plutonium account</h2>
        <p className="settings-card__desc">
          One account works across the old client and v4. Password, OAuth and Chirp sign-in use the Plutonium API.
        </p>
        <AuthPanel />
      </section>
    </>
  )
}
