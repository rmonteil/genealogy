import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import SyncSection from '../components/SyncSection'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { deleteTree, exportArchive, exportGedcom, exportSite } from '../lib/api'
import { useChangePreview } from '../components/ChangePreview'
import { useTree } from '../lib/TreeContext'

export default function BackupPage() {
  const { data } = useTree()
  const { change } = useChangePreview()
  const { confirm, snackbar } = useUi()
  const navigate = useNavigate()
  const [name, setName] = useState(data.tree.name)
  const [busy, setBusy] = useState<null | 'zip' | 'ged'>(null)
  const [error, setError] = useState<string | null>(null)
  const [hideLiving, setHideLiving] = useState(true)
  const [withDocs, setWithDocs] = useState(true)
  const [siteBusy, setSiteBusy] = useState(false)
  const [siteError, setSiteError] = useState<string | null>(null)

  async function shareSite() {
    setSiteBusy(true)
    setSiteError(null)
    try {
      const r = await exportSite(data.tree, { hide_living: hideLiving, include_documents: withDocs })
      if (r) {
        const hidden = r.hidden ? `, dont ${r.hidden} vivante${r.hidden > 1 ? 's' : ''} réduite${r.hidden > 1 ? 's' : ''} au nom` : ''
        snackbar(`Site familial enregistré : ${r.persons} personne${r.persons > 1 ? 's' : ''}${hidden}.`)
      }
    } catch (e) {
      setSiteError((e as Error).message)
    } finally {
      setSiteBusy(false)
    }
  }

  async function run(kind: 'zip' | 'ged') {
    setBusy(kind)
    setError(null)
    try {
      const done = kind === 'zip' ? await exportArchive(data.tree) : await exportGedcom(data.tree)
      if (done) snackbar(kind === 'zip' ? 'Sauvegarde enregistrée.' : 'Fichier GEDCOM enregistré.')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <TopAppBar title="Sauvegarde et partage" onBack={() => navigate(`/arbre/${data.tree.id}/reglages`)} />
      <main className="page narrow">
        <div className="banner">
          <Icon name="info" />
          <p>
            Votre arbre est enregistré uniquement sur cet ordinateur. Faites régulièrement une sauvegarde sur une clé USB
            ou un disque externe : elle permet aussi de l’envoyer à quelqu’un de la famille.
          </p>
        </div>

        <h2 className="section-title">Enregistrer une copie</h2>
        <ul className="list">
          <li>
            <button className="list-item ripple" disabled={busy !== null} onClick={() => run('zip')}>
              <span className="list-icon"><Icon name="save" /></span>
              <span className="text">
                <span className="headline">{busy === 'zip' ? 'Sauvegarde en cours…' : 'Sauvegarde complète'}</span>
                <span className="supporting">
                  Toutes les personnes, photos et documents dans un seul fichier .zip. Il pourra être ouvert sur un autre
                  ordinateur avec « Importer » sur l’écran des arbres.
                </span>
              </span>
            </button>
          </li>
          <li>
            <button className="list-item ripple" disabled={busy !== null} onClick={() => run('ged')}>
              <span className="list-icon"><Icon name="tree" /></span>
              <span className="text">
                <span className="headline">{busy === 'ged' ? 'Export en cours…' : 'Fichier GEDCOM'}</span>
                <span className="supporting">
                  Le format commun aux logiciels et sites de généalogie (Geneanet, Heredis…). Contient les personnes et les
                  liens, sans les documents.
                </span>
              </span>
            </button>
          </li>
        </ul>
        {error && <p className="error-text" role="alert">{error}</p>}

        <h2 className="section-title">Partager avec la famille</h2>
        <div className="settings-block stretch">
          <p>
            Crée un petit site à consulter dans un navigateur, sans installer l’application : fiches, liens de famille,
            photos et documents, en lecture seule. Envoyez le fichier .zip (clé USB, e-mail, Dropbox…) ; il suffit de le
            décompresser puis d’ouvrir <strong>index.html</strong>.
          </p>
          <label className="switch-row">
            <span>Ne montrer que le nom des personnes vivantes</span>
            <input type="checkbox" role="switch" className="switch" checked={hideLiving} onChange={(e) => setHideLiving(e.target.checked)} />
          </label>
          <label className="switch-row">
            <span>Joindre les photos et documents</span>
            <input type="checkbox" role="switch" className="switch" checked={withDocs} onChange={(e) => setWithDocs(e.target.checked)} />
          </label>
          <button disabled={siteBusy} onClick={shareSite}>
            <Icon name="share" />
            {siteBusy ? 'Création du site…' : 'Créer le site familial'}
          </button>
          {siteError && <p className="error-text" role="alert">{siteError}</p>}
        </div>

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
              const ok = await confirm({
                title: 'Supprimer l’arbre ?',
                text: 'Toutes les personnes et tous les documents de cet arbre seront définitivement effacés de cet ordinateur. Pensez à faire une sauvegarde avant.',
                confirmLabel: 'Supprimer',
                danger: true,
                typeToConfirm: data.tree.name,
              })
              if (!ok) return
              await deleteTree(data.tree.id)
              navigate('/')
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
