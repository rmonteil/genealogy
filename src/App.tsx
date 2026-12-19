import { useEffect } from 'react'
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useParams } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth/AuthProvider'
import Icon from './components/Icon'
import type { IconName } from './components/icons'
import { UiProvider } from './components/ui'
import { installRipple } from './lib/ripple'
import { isConfigured } from './lib/supabase'
import { TreeProvider } from './lib/TreeContext'
import DocumentsPage from './pages/DocumentsPage'
import LoginPage from './pages/LoginPage'
import PersonPage from './pages/PersonPage'
import SettingsPage from './pages/SettingsPage'
import SharePage from './pages/SharePage'
import TreePage from './pages/TreePage'
import TreesPage from './pages/TreesPage'

export default function App() {
  useEffect(() => installRipple(), [])
  if (!isConfigured) {
    return (
      <main className="page narrow">
        <h1 className="headline">Configuration manquante</h1>
        <p>
          Copiez <code>.env.example</code> en <code>.env.local</code> et renseignez l’URL et la clé publique de votre projet
          Supabase.
        </p>
      </main>
    )
  }
  return (
    <AuthProvider>
      <UiProvider>
        <BrowserRouter>
          <Gate />
        </BrowserRouter>
      </UiProvider>
    </AuthProvider>
  )
}

function Gate() {
  const { session, loading } = useAuth()
  if (loading) return <div className="page loading">Chargement…</div>
  if (!session) return <LoginPage />
  return (
    <Routes>
      <Route index element={<TreesPage />} />
      <Route path="reglages" element={<SettingsPage />} />
      <Route path="arbre/:treeId" element={<TreeRoute />}>
        <Route index element={<TreePage />} />
        <Route path="personne/:personId" element={<PersonPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="partage" element={<SharePage />} />
        <Route path="reglages" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

const DESTINATIONS: Array<{ to: string; label: string; icon: IconName; iconOn: IconName; end?: boolean }> = [
  { to: '', label: 'Arbre', icon: 'tree', iconOn: 'tree-fill', end: true },
  { to: 'documents', label: 'Documents', icon: 'folder', iconOn: 'folder-fill' },
  { to: 'partage', label: 'Partage', icon: 'group', iconOn: 'group-fill' },
  { to: 'reglages', label: 'Réglages', icon: 'settings', iconOn: 'settings-fill' },
]

function TreeRoute() {
  const { treeId } = useParams()
  const base = `/arbre/${treeId}`
  return (
    <TreeProvider treeId={treeId!}>
      <div className="shell">
        <nav className="nav" aria-label="Navigation principale">
          {DESTINATIONS.map((d) => (
            <NavLink key={d.label} to={d.to ? `${base}/${d.to}` : base} end={d.end} className={({ isActive }) => (isActive ? 'nav-item on' : 'nav-item')}>
              {({ isActive }) => (
                <>
                  <span className="indicator">
                    <Icon name={isActive ? d.iconOn : d.icon} />
                  </span>
                  <span className="label">{d.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="content">
          <Outlet />
        </div>
      </div>
    </TreeProvider>
  )
}
