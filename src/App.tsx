import { lazy, Suspense, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom'
import Icon from './components/Icon'
import Modal from './components/Modal'
import type { IconName } from './components/icons'
import { UiProvider } from './components/ui'
import { installRipple } from './lib/ripple'
import { isDesktop } from './lib/api'
import { TreeProvider } from './lib/TreeContext'
import { UpdateProvider } from './lib/updates'
import UpdateBanner from './components/UpdateBanner'
import { ChangePreviewProvider } from './components/ChangePreview'
import SyncBanner from './components/SyncBanner'
import { SyncProvider } from './lib/sync'
import DiscoverPage from './pages/DiscoverPage'
import DocumentsPage from './pages/DocumentsPage'
import FamousPage from './pages/FamousPage'
import HistoryPage from './pages/HistoryPage'
import LineagePage from './pages/LineagePage'
import KinshipPage from './pages/KinshipPage'
import PersonPage from './pages/PersonPage'
import ReportsPage from './pages/ReportsPage'
import SettingsPage from './pages/SettingsPage'
import StatsPage from './pages/StatsPage'
import BackupPage from './pages/BackupPage'
import TimelinePage from './pages/TimelinePage'
import CheckPage from './pages/CheckPage'
import MergePage from './pages/MergePage'
import SourcesPage from './pages/SourcesPage'
import TreePage from './pages/TreePage'
import TreesPage from './pages/TreesPage'
import WorkspacePage from './pages/WorkspacePage'

// la carte (Leaflet, fond du monde) n'est chargée qu'à la première ouverture
const MapPage = lazy(() => import('./pages/MapPage'))

export default function App() {
  useEffect(() => installRipple(), [])
  if (!isDesktop) {
    return (
      <main className="page narrow">
        <h1 className="headline">Application de bureau</h1>
        <p>
          Cette interface fonctionne dans l’application « Arbre de famille ». Pour la lancer en développement :{' '}
          <code>npm run tauri dev</code>.
        </p>
      </main>
    )
  }
  return (
    <UiProvider>
      <UpdateProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
        <UpdateBanner />
      </UpdateProvider>
    </UiProvider>
  )
}

function AppRoutes() {
  return (
    <Routes>
      <Route index element={<TreesPage />} />
      <Route path="reglages" element={<SettingsPage />} />
      <Route path="arbre/:treeId" element={<TreeRoute />}>
        <Route index element={<TreePage />} />
        <Route path="personne/:personId" element={<PersonPage />} />
        <Route path="personne/:personId/frise" element={<TimelinePage />} />
        <Route path="decouvrir" element={<DiscoverPage />} />
        <Route path="lignees" element={<LineagePage />} />
        <Route path="parente" element={<KinshipPage />} />
        <Route path="rapports" element={<ReportsPage />} />
        <Route path="statistiques" element={<StatsPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="carte" element={<Suspense fallback={<div className="page loading">Chargement de la carte…</div>}><MapPage /></Suspense>} />
        <Route path="recherches" element={<WorkspacePage />} />
        <Route path="connues" element={<FamousPage />} />
        <Route path="verifier" element={<CheckPage />} />
        <Route path="fusionner" element={<MergePage />} />
        <Route path="sources" element={<SourcesPage />} />
        <Route path="historique" element={<HistoryPage />} />
        <Route path="sauvegarde" element={<BackupPage />} />
        <Route path="reglages" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

// Sur téléphone, la barre du bas ne garde que les destinations marquées `phone` ;
// les autres sont dans « Plus ».
const DESTINATIONS: Array<{ to: string; label: string; icon: IconName; iconOn: IconName; end?: boolean; phone?: boolean }> = [
  { phone: true, to: '', label: 'Arbre', icon: 'tree', iconOn: 'tree-fill', end: true },
  { to: 'lignees', label: 'Lignées', icon: 'fan', iconOn: 'fan' },
  { phone: true, to: 'decouvrir', label: 'Découvrir', icon: 'explore', iconOn: 'explore-fill' },
  { phone: true, to: 'documents', label: 'Documents', icon: 'folder', iconOn: 'folder-fill' },
  { to: 'carte', label: 'Carte', icon: 'map', iconOn: 'map-fill' },
  { to: 'recherches', label: 'Recherches', icon: 'lightbulb', iconOn: 'lightbulb-fill' },
  { to: 'connues', label: 'Célébrités', icon: 'star', iconOn: 'star-fill' },
  { to: 'verifier', label: 'Vérifier', icon: 'fact-check', iconOn: 'fact-check-fill' },
  { to: 'historique', label: 'Historique', icon: 'history', iconOn: 'history' },
  { to: 'sauvegarde', label: 'Sauvegarde', icon: 'save', iconOn: 'save-fill' },
  { to: 'reglages', label: 'Réglages', icon: 'settings', iconOn: 'settings-fill' },
]

function TreeRoute() {
  const { treeId } = useParams()
  const base = `/arbre/${treeId}`
  return (
    <TreeProvider treeId={treeId!}>
      <ChangePreviewProvider>
      <SyncProvider>
      <div className="shell">
        <nav className="nav" aria-label="Navigation principale">
          {DESTINATIONS.map((d) => (
            <NavLink
              key={d.label}
              to={d.to ? `${base}/${d.to}` : base}
              end={d.end}
              className={({ isActive }) => ['nav-item', isActive && 'on', !d.phone && 'secondary'].filter(Boolean).join(' ')}
            >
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
          <MoreDestinations base={base} />
        </nav>
        <div className="content">
          <Outlet />
        </div>
      </div>
      <SyncBanner />
      </SyncProvider>
      </ChangePreviewProvider>
    </TreeProvider>
  )
}

/** Bouton « Plus » de la barre du bas (téléphone) : les destinations qui n'y tiennent pas. */
function MoreDestinations({ base }: { base: string }) {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const others = DESTINATIONS.filter((d) => !d.phone)
  const current = others.some((d) => pathname.startsWith(`${base}/${d.to}`))
  return (
    <>
      <button className={current ? 'nav-item nav-more on' : 'nav-item nav-more'} onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span className="indicator">
          <Icon name="more" />
        </span>
        <span className="label">Plus</span>
      </button>
      {open && (
        <Modal title="Aller à…" onClose={() => setOpen(false)}>
          <ul className="list">
            {others.map((d) => (
              <li key={d.label}>
                <NavLink to={`${base}/${d.to}`} className="list-item ripple" onClick={() => setOpen(false)}>
                  <span className="list-icon"><Icon name={d.icon} /></span>
                  <span className="text">
                    <span className="headline">{d.label}</span>
                  </span>
                </NavLink>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  )
}
