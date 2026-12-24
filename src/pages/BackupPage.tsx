import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import SyncSection from '../components/SyncSection'
import TopAppBar from '../components/TopAppBar'
import UpdateFromBackup from '../components/UpdateFromBackup'
import { useUi } from '../components/ui'
import type { IconName } from '../components/icons'
import { exportArchive, isMobile } from '../lib/api'
import type { BranchFormat } from '../lib/branch'
import { useSync } from '../lib/sync'
import { useChangePreview } from '../components/ChangePreview'
import { useTree } from '../lib/TreeContext'
import { useDeleteTree } from '../lib/useDeleteTree'

const EXPORTS: Array<{ format: BranchFormat; icon: IconName; title: string; help: string }> = [
  { format: 'gedcom', icon: 'tree', title: 'Geneanet ou un autre logiciel', help: 'Fichier GEDCOM : les personnes et les liens, sans les photos ni les documents.' },
  { format: 'site', icon: 'public', title: 'Un site pour la famille', help: 'À consulter dans un navigateur, sans installer l’application ni Internet, en lecture seule.' },
  { format: 'zip', icon: 'share', title: 'Quelqu’un qui a l’application', help: 'Un fichier à importer, pour continuer l’arbre de son côté.' },
]

export default function BackupPage() {
  const { data } = useTree()
  const { change } = useChangePreview()
  const { snackbar } = useUi()
  const { status: sync } = useSync()
  const removeTree = useDeleteTree()
  const navigate = useNavigate()
  const [name, setName] = useState(data.tree.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function backup() {
    setBusy(true)
    setError(null)
    try {
      if (await exportArchive(data.tree)) snackbar('Sauvegarde enregistrée.')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <TopAppBar title="Sauvegarde et partage" backTo={`/arbre/${data.tree.id}/reglages`} />
      <main className="page narrow">
        <div className="banner">
          <Icon name="info" />
          <p>
            {isMobile
              ? 'Votre arbre est enregistré uniquement sur cet appareil. Faites régulièrement une sauvegarde et gardez-la ailleurs'
              : sync?.link
                ? 'Votre arbre est synchronisé avec vos autres ordinateurs. Gardez tout de même une sauvegarde de temps en temps, sur une clé USB ou un disque externe'
                : 'Votre arbre est enregistré uniquement sur cet ordinateur. Faites régulièrement une sauvegarde sur une clé USB ou un disque externe'}.
          </p>
        </div>

        <h2 className="section-title">Enregistrer une copie</h2>
        <ul className="list">
          <li>
            <button className="list-item ripple" disabled={busy} onClick={backup}>
              <span className="list-icon"><Icon name="save" /></span>
              <span className="text">
                <span className="headline">{busy ? 'Sauvegarde en cours…' : 'Sauvegarde complète'}</span>
                <span className="supporting">
                  Toutes les personnes, photos et documents dans un seul fichier .zip. Il pourra être ouvert sur un autre
                  ordinateur avec « Importer » sur l’écran des arbres. Il contient tout, même vos notes personnelles :
                  pour l’envoyer à quelqu’un, passez plutôt par « Exporter ou partager », plus bas.
                </span>
              </span>
            </button>
          </li>
        </ul>
        {error && <p className="error-text" role="alert">{error}</p>}

        <UpdateFromBackup />

        <h2 className="section-title">Exporter ou partager</h2>
        <p className="supporting-text">
          Vous choisissez tout l’arbre ou une branche. Les données personnelles sont retirées, sauf si vous décochez.
        </p>
        <ul className="list">
          {EXPORTS.map((e) => (
            <li key={e.format}>
              <Link className="list-item ripple" to={`/arbre/${data.tree.id}/envoyer?forme=${e.format}`}>
                <span className="list-icon"><Icon name={e.icon} /></span>
                <span className="text">
                  <span className="headline">{e.title}</span>
                  <span className="supporting">{e.help}</span>
                </span>
                <Icon name="chevron-right" />
              </Link>
            </li>
          ))}
        </ul>

        <SyncSection />

        <h2 className="section-title">Arbre</h2>
        <div className="settings-block stretch">
          <form
            className="inline-form"
            onSubmit={async (e) => {
              e.preventDefault()
              await change('Nouveau nom de l’arbre', [{ op: 'rename_tree', name }], { doneText: 'Arbre renommé.' })
            }}
          >
            <label className="field">
              <span>Nom de l’arbre</span>
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <button disabled={!name.trim() || name === data.tree.name}>Renommer</button>
          </form>
          <button
            className="danger"
            onClick={async () => {
              if (await removeTree(data.tree)) navigate('/')
            }}
          >
            <Icon name="delete" />
            Supprimer l’arbre
          </button>
        </div>
      </main>
    </>
  )
}
