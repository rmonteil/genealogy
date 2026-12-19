import { useEffect, useState } from 'react'
import { BrowserRouter, Link, NavLink, Navigate, Outlet, Route, Routes, useParams } from 'react-router-dom'
import { AuthProvider, signOut, useAuth } from './auth/AuthProvider'
import { isConfigured } from './lib/supabase'
import { TreeProvider, useTree } from './lib/TreeContext'
import DocumentsPage from './pages/DocumentsPage'
import LoginPage from './pages/LoginPage'
import PersonPage from './pages/PersonPage'
import SharePage from './pages/SharePage'
import TreePage from './pages/TreePage'
import TreesPage from './pages/TreesPage'

export default function App() {
  if (!isConfigured) {
    return (
      <main className="page narrow">
        <h1>Configuration manquante</h1>
        <p>
          Copiez <code>.env.example</code> en <code>.env.local</code> et renseignez l’URL et la clé publique de votre projet
          Supabase.
        </p>
      </main>
    )
  }
  return (
    <AuthProvider>
      <BrowserRouter>
        <Gate />
      </BrowserRouter>
    </AuthProvider>
  )
}

function Gate() {
  const { session, loading } = useAuth()
  if (loading) return <div className="page loading">Chargement…</div>
  if (!session) return <LoginPage />
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<TreesPage />} />
        <Route path="arbre/:treeId" element={<TreeRoute />}>
          <Route index element={<TreePage />} />
          <Route path="personne/:personId" element={<PersonPage />} />
          <Route path="documents" element={<DocumentsPage />} />
          <Route path="partage" element={<SharePage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

function Shell() {
  return (
    <div className="app">
      <Outlet />
    </div>
  )
}

function TreeRoute() {
  const { treeId } = useParams()
  return (
    <TreeProvider treeId={treeId!}>
      <TreeHeader />
      <main className="main">
        <Outlet />
      </main>
    </TreeProvider>
  )
}

function TreeHeader() {
  const { data } = useTree()
  const base = `/arbre/${data.tree.id}`
  return (
    <header className="topbar">
      <Link to="/" className="brand" title="Mes arbres">
        🌳 <span>{data.tree.name}</span>
      </Link>
      <nav className="mainnav">
        <NavLink to={base} end>👪 L’arbre</NavLink>
        <NavLink to={`${base}/documents`}>🗂️ Documents</NavLink>
        <NavLink to={`${base}/partage`}>✉️ Partager</NavLink>
      </nav>
      <div className="topbar-right">
        <TextSize />
        <button className="btn btn-ghost" onClick={() => void signOut()}>Se déconnecter</button>
      </div>
    </header>
  )
}

const SIZES = [18, 20, 23, 26]
function TextSize() {
  const [i, setI] = useState(() => Number(localStorage.getItem('text.size') ?? 1))
  useEffect(() => {
    document.documentElement.style.fontSize = `${SIZES[i]}px`
    localStorage.setItem('text.size', String(i))
  }, [i])
  return (
    <div className="text-size" role="group" aria-label="Taille du texte">
      <button className="btn" disabled={i === 0} onClick={() => setI(i - 1)} aria-label="Texte plus petit">A−</button>
      <button className="btn" disabled={i === SIZES.length - 1} onClick={() => setI(i + 1)} aria-label="Texte plus grand">A+</button>
    </div>
  )
}
