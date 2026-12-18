import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import CloakCover from './components/cloak-cover/cloak-cover'
import { getCloak } from './lib/cloak'
// Decides whether the ad loader runs, so it has to start before the UI mounts.
import './lib/ads'
import './index.css'
import './seasonal-theme.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    {getCloak().global && <CloakCover />}
  </StrictMode>,
)
