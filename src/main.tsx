import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './app/App'
import CloakCover from '@/features/components/cloak-cover/cloak-cover'
import { getCloak } from '@/features/lib/cloak'
// Decides whether the ad loader runs, so it has to start before the UI mounts.
import '@/features/lib/ads'
import '@fortawesome/fontawesome-free/css/fontawesome.min.css'
import '@fortawesome/fontawesome-free/css/brands.min.css'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    {getCloak().global && <CloakCover />}
  </StrictMode>,
)
