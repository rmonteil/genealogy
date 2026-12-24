import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import SyncSection from '../components/SyncSection'
import TopAppBar from '../components/TopAppBar'
import UpdateFromBackup from '../components/UpdateFromBackup'
import { useUi } from '../components/ui'
import { exportArchive, exportGedcom, exportSite, isMobile, listPlaces } from '../lib/api'
import { useSync } from '../lib/sync'
import { placeGroups } from '../lib/places'
import type { LivingMode } from '../lib/site'
import { useChangePreview } from '../components/ChangePreview'
import { useTree } from '../lib/TreeContext'
import { useDeleteTree } from '../lib/useDeleteTree'

export default function BackupPage() {
  const { data } = useTree()
  const { change } = useChangePreview()
  const { snackbar } = useUi()
  const { status: sync } = useSync()
  const removeTree = useDeleteTree()
  const navigate = useNavigate()
  const [name, setName] = useState(data.tree.name)
  const [busy, setBusy] = useState<null | 'zip' | 'ged'>(null)
  const [error, setError] = useState<string | null>(null)
  const [living, setLiving] = useState<LivingMode>('nom')
  const [withDocs, setWithDocs] = useState(true)
  const [siteBusy, setSiteBusy] = useState(false)
  const [siteError, setSiteError] = useState<string | null>(null)
  // lieux pas encore placés : la carte du site ne cherche rien elle-même
  const [unplaced, setUnplaced] = useState(0)
  useEffect(() => {
    const names = placeGroups(data).map((g) => g.name)
    listPlaces(names)
      .then((known) => setUnplaced(names.length - known.filter((p) => p.lat != null || p.status === 'introuvable').length))
      .catch(() => setUnplaced(0))
  }, [data])

  async function shareSite() {
    setSiteBusy(true)
    setSiteError(null)
    try {
      const r = await exportSite(data.tree, { living, include_documents: withDocs })
      if (r) {
        const s = r.hidden > 1 ? 's' : ''
        const hidden = r.hidden ? `, dont ${r.hidden} vivante${s} ${living === 'anonyme' ? `rendue${s} anonyme${s}` : `réduite${s} au nom`}` : ''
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
      <TopAppBar title="Sauvegarde et partage" backTo={`/arbre/${data.tree.id}/reglages`} />
      <main className="page narrow">
        <div className="banner">
          <Icon name="info" />
          <p>
            {isMobile
              ? 'Votre arbre est enregistré uniquement sur cet appareil. Faites régulièrement une sauvegarde et gardez-la ailleurs'
              : sync?.link
                ? 'Votre arbre est synchronisé avec vos autres ordinateurs. Gardez tout de même une sauvegarde de temps en temps, sur une clé USB ou un disque externe'
                : 'Votre arbre est enregistré uniquement sur cet ordinateur. Faites régulièrement une sauvegarde sur une clé USB ou un disque externe'}{' '}
            : elle permet aussi de l’envoyer à quelqu’un de la famille.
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
                  ordinateur avec « Importer » sur l’écran des arbres. Vos notes personnelles y sont aussi : pour l’envoyer à
                  quelqu’un sans elles, choisissez « Envoyer une branche » ou le site familial.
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

        <UpdateFromBackup />

        <h2 className="section-title">Partager avec la famille</h2>
        <ul className="list">
          <li>
            <Link className="list-item ripple" to={`/arbre/${data.tree.id}/envoyer`}>
              <span className="list-icon"><Icon name="share" /></span>
              <span className="text">
                <span className="headline">Envoyer une branche</span>
                <span className="supporting">
                  Seulement une partie de l’arbre, à partir d’une personne : ses ancêtres, toute sa branche ou ses descendants.
                </span>
              </span>
              <Icon name="chevron-right" />
            </Link>
          </li>
        </ul>
        <div className="settings-block stretch">
          <p>
            <strong>Site familial de tout l’arbre.</strong> Crée un site à consulter dans un navigateur, sans installer l’application ni Internet, sur ordinateur, tablette ou
            téléphone : l’arbre, les fiches avec leurs sources, les photos et documents avec leurs lectures, la frise et
            l’histoire de chaque vie, les lignées, la carte, les statistiques… en lecture seule. Envoyez le fichier .zip
            (clé USB, e-mail, Dropbox…) ; il suffit de le décompresser puis d’ouvrir <strong>index.html</strong>.
          </p>
          <label className="field">
            <span>Personnes vivantes</span>
            <select value={living} onChange={(e) => setLiving(e.target.value as LivingMode)}>
              <option value="nom">Seulement leur nom (conseillé)</option>
              <option value="anonyme">Sans leur nom : « Personne vivante »</option>
              <option value="tout">Tout montrer (dates, lieux, photos…)</option>
            </select>
          </label>
          {living === 'tout' && (
            <p className="supporting-text">
              Les dates, lieux, photos et documents des personnes vivantes partiront avec le site. Demandez-leur d’abord leur accord.
            </p>
          )}
          {unplaced > 0 && (
            <p className="supporting-text">
              {unplaced === 1 ? 'Un lieu n’est' : `${unplaced} lieux ne sont`} pas encore sur la carte. Ouvrez une fois la{' '}
              <Link to={`/arbre/${data.tree.id}/carte`}>Carte</Link> avec Internet pour {unplaced === 1 ? 'le' : 'les'} placer :{' '}
              {unplaced === 1 ? 'il sera' : 'ils seront'} aussi sur la carte du site.
            </p>
          )}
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
