import { lazy, Suspense, useEffect, useState } from 'react'
import { BrowserRouter, HashRouter, Link, Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom'
import ErrorScreen from './components/ErrorScreen'
import Icon from './components/Icon'
import Modal from './components/Modal'
import type { IconName } from './components/icons'
import { UiProvider } from './components/ui'
import { installRipple } from './lib/ripple'
import { isDesktop, isSite } from './lib/api'
import { siteBundle } from './lib/site'
import { useBrowserNavigation } from './lib/navigation'
import { TreeProvider } from './lib/TreeContext'
import { UpdateProvider } from './lib/updates'
import SizeShortcuts from './components/SizeShortcuts'
import UpdateBanner from './components/UpdateBanner'
import { ChangePreviewProvider } from './components/ChangePreview'
import PersonMenuProvider from './components/PersonMenu'
import SyncBanner from './components/SyncBanner'
import { SyncProvider } from './lib/sync'
import { ResearchProvider } from './lib/ResearchContext'
import DiscoverPage from './pages/DiscoverPage'
import DocumentsPage from './pages/DocumentsPage'
import HistoryPage from './pages/HistoryPage'
import LineagePage from './pages/LineagePage'
import KinshipPage from './pages/KinshipPage'
import PersonPage from './pages/PersonPage'
import RemarkablePage from './pages/RemarkablePage'
import ReportsPage from './pages/ReportsPage'
import PrintPage from './pages/PrintPage'
import SettingsPage from './pages/SettingsPage'
import StatsPage from './pages/StatsPage'
import StoryPage from './pages/StoryPage'
import BranchPage from './pages/BranchPage'
import BackupPage from './pages/BackupPage'
import SyncPage from './pages/SyncPage'
import TimelinePage from './pages/TimelinePage'
import CheckPage from './pages/CheckPage'
import MergePage from './pages/MergePage'
import SourcesPage from './pages/SourcesPage'
import StartPage from './pages/StartPage'
import TreePage from './pages/TreePage'
import TreesPage from './pages/TreesPage'
import WorkspacePage from './pages/WorkspacePage'

// la carte (Leaflet, fond du monde) n'est chargée qu'à la première ouverture
const MapPage = lazy(() => import('./pages/MapPage'))

export default function App() {
  useEffect(() => installRipple(), [])
  if (isSite) return <SiteApp />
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
      <SizeShortcuts />
      <UpdateProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
        <UpdateBanner />
      </UpdateProvider>
    </UiProvider>
  )
}

/**
 * Site familial (export en lecture seule, ouvert depuis un fichier) : la même interface, sans les écrans
 * qui modifient l'arbre ou qui ont besoin de l'ordinateur. Adresses après « # » : elles marchent sans serveur.
 */
function SiteApp() {
  const { id: treeId, name } = siteBundle().tree.tree
  useEffect(() => {
    document.title = name
  }, [name])
  return (
    <UiProvider>
      <HashRouter>
        <Routes>
          <Route path="arbre/:treeId" element={<TreeRoute />}>
            <Route index element={<TreePage />} />
            <Route path="personne/:personId" element={<PersonPage />} />
            <Route path="personne/:personId/frise" element={<TimelinePage />} />
            <Route path="personne/:personId/histoire" element={<StoryPage />} />
            <Route path="decouvrir" element={<DiscoverPage />} />
            <Route path="lignees" element={<LineagePage />} />
            <Route path="parente" element={<KinshipPage />} />
            <Route path="rapports" element={<ReportsPage />} />
            <Route path="statistiques" element={<StatsPage />} />
            <Route path="documents" element={<DocumentsPage />} />
            <Route path="carte" element={<Suspense fallback={<div className="page loading">Chargement de la carte…</div>}><MapPage /></Suspense>} />
            <Route path="remarquables" element={<RemarkablePage />} />
            <Route path="sources" element={<SourcesPage />} />
            <Route path="reglages" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to={`/arbre/${treeId}`} replace />} />
        </Routes>
      </HashRouter>
    </UiProvider>
  )
}

function AppRoutes() {
  useBrowserNavigation()
  return (
    <Routes>
      <Route index element={<TreesPage />} />
      <Route path="reglages" element={<SettingsPage />} />
      <Route path="arbre/:treeId" element={<TreeRoute />}>
        <Route index element={<TreePage />} />
        <Route path="personne/:personId" element={<PersonPage />} />
        <Route path="personne/:personId/frise" element={<TimelinePage />} />
        <Route path="personne/:personId/histoire" element={<StoryPage />} />
        <Route path="decouvrir" element={<DiscoverPage />} />
        <Route path="lignees" element={<LineagePage />} />
        <Route path="parente" element={<KinshipPage />} />
        <Route path="rapports" element={<ReportsPage />} />
        <Route path="statistiques" element={<StatsPage />} />
        <Route path="impression" element={<PrintPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="carte" element={<Suspense fallback={<div className="page loading">Chargement de la carte…</div>}><MapPage /></Suspense>} />
        <Route path="recherches" element={<WorkspacePage />} />
        <Route path="depart" element={<StartPage />} />
        <Route path="remarquables" element={<RemarkablePage />} />
        <Route path="verifier" element={<CheckPage />} />
        <Route path="fusionner" element={<MergePage />} />
        <Route path="sources" element={<SourcesPage />} />
        <Route path="historique" element={<HistoryPage />} />
        <Route path="sauvegarde" element={<BackupPage />} />
        <Route path="synchronisation" element={<SyncPage />} />
        <Route path="envoyer" element={<BranchPage />} />
        <Route path="reglages" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

/**
 * Barre de navigation : 8 entrées au plus (voir docs/AUDIT-UX.md). Un nouvel outil va dans l'écran
 * qui lui correspond, pas dans un nouvel onglet. `also` : écrans enfants qui allument l'onglet.
 * `phone` : gardé dans la barre du bas sur téléphone ; les autres sont dans « Plus ».
 */
type Destination = { to: string; label: string; icon: IconName; iconOn: IconName; also?: string[]; phone?: boolean }
const APP_DESTINATIONS: Destination[] = [
  { phone: true, to: '', label: 'Arbre', icon: 'tree', iconOn: 'tree-fill', also: ['personne'] },
  { to: 'lignees', label: 'Lignées', icon: 'fan', iconOn: 'fan' },
  { phone: true, to: 'decouvrir', label: 'Découvrir', icon: 'explore', iconOn: 'explore-fill', also: ['parente', 'rapports', 'remarquables', 'statistiques', 'impression'] },
  { phone: true, to: 'documents', label: 'Documents', icon: 'folder', iconOn: 'folder-fill', also: ['sources'] },
  { to: 'carte', label: 'Carte', icon: 'map', iconOn: 'map-fill' },
  { to: 'recherches', label: 'Recherches', icon: 'lightbulb', iconOn: 'lightbulb-fill' },
  { to: 'verifier', label: 'Vérifier', icon: 'fact-check', iconOn: 'fact-check-fill', also: ['fusionner'] },
  { to: 'reglages', label: 'Réglages', icon: 'settings', iconOn: 'settings-fill', also: ['synchronisation', 'sauvegarde', 'envoyer', 'historique'] },
]
/** Site familial : seulement ce qui se consulte. */
const SITE_DESTINATIONS: Destination[] = [
  { phone: true, to: '', label: 'Arbre', icon: 'tree', iconOn: 'tree-fill', also: ['personne'] },
  { to: 'lignees', label: 'Lignées', icon: 'fan', iconOn: 'fan' },
  { phone: true, to: 'decouvrir', label: 'Découvrir', icon: 'explore', iconOn: 'explore-fill', also: ['parente', 'rapports', 'remarquables', 'statistiques'] },
  { phone: true, to: 'documents', label: 'Documents', icon: 'folder', iconOn: 'folder-fill', also: ['sources'] },
  { to: 'carte', label: 'Carte', icon: 'map', iconOn: 'map-fill' },
  { to: 'reglages', label: 'Affichage', icon: 'settings', iconOn: 'settings-fill' },
]
const DESTINATIONS = isSite ? SITE_DESTINATIONS : APP_DESTINATIONS

/** « Aller au contenu » : place le focus sur le premier élément utilisable de l'écran. */
function skipToContent(e: React.MouseEvent) {
  e.preventDefault()
  const first = document.querySelector<HTMLElement>('#contenu :is(a[href], button, input, select, textarea, [tabindex="0"]):not([disabled])')
  ;(first ?? document.getElementById('contenu'))?.focus()
}

/** Onglet allumé : premier segment après /arbre/:id, ou l'écran Arbre lui-même. */
function activeDestination(pathname: string, base: string): string {
  const first = pathname.slice(base.length).split('/').filter(Boolean)[0] ?? ''
  return DESTINATIONS.find((d) => d.to === first || d.also?.includes(first))?.to ?? ''
}

function TreeRoute() {
  const { treeId } = useParams()
  const base = `/arbre/${treeId}`
  const { pathname } = useLocation()
  const active = activeDestination(decodeURI(pathname), base)
  return (
    <TreeProvider treeId={treeId!}>
      <ChangePreviewProvider>
      <SyncProvider>
      <ResearchProvider>
      <PersonMenuProvider>
      <div className="shell">
        <a className="skip-link" href="#contenu" onClick={skipToContent}>Aller au contenu</a>
        <nav className="nav" aria-label="Navigation principale">
          {DESTINATIONS.map((d) => {
            const isActive = active === d.to
            return (
              <Link key={d.label} to={d.to ? `${base}/${d.to}` : base} className={['nav-item', isActive && 'on', !d.phone && 'secondary'].filter(Boolean).join(' ')} aria-current={isActive ? 'page' : undefined}>
                <span className="indicator">
                  <Icon name={isActive ? d.iconOn : d.icon} />
                </span>
                <span className="label">{d.label}</span>
              </Link>
            )
          })}
          <MoreDestinations base={base} active={active} />
        </nav>
        <div className="content" id="contenu" tabIndex={-1}>
          <ErrorScreen home={base}>
            <Outlet />
          </ErrorScreen>
        </div>
      </div>
      </PersonMenuProvider>
      </ResearchProvider>
      <SyncBanner />
      </SyncProvider>
      </ChangePreviewProvider>
    </TreeProvider>
  )
}

/** Bouton « Plus » de la barre du bas (téléphone) : les destinations qui n'y tiennent pas. */
function MoreDestinations({ base, active }: { base: string; active: string }) {
  const [open, setOpen] = useState(false)
  const others = DESTINATIONS.filter((d) => !d.phone)
  const current = others.some((d) => d.to === active)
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
                <Link to={`${base}/${d.to}`} className="list-item ripple" onClick={() => setOpen(false)}>
                  <span className="list-icon"><Icon name={d.icon} /></span>
                  <span className="text">
                    <span className="headline">{d.label}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  )
}
