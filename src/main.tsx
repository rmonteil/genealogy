import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/atkinson-hyperlegible/400.css'
import '@fontsource/atkinson-hyperlegible/700.css'
import './index.css'
import App from './App.tsx'

// applique la taille de texte choisie dès le démarrage
const sizes = [18, 20, 23, 26]
document.documentElement.style.fontSize = `${sizes[Number(localStorage.getItem('text.size') ?? 1)] ?? 20}px`

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
