import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/m3.css'
import './index.css'
import './styles/responsive.css'
import './styles/acte.css'
import './styles/recherche.css'
import App from './App.tsx'
import { applyPreferences } from './lib/preferences'

// taille du texte et thème choisis, appliqués dès le démarrage
applyPreferences()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
