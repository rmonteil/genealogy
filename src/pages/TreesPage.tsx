import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import Menu from '../components/Menu'
import TextSizePicker from '../components/TextSizePicker'
import TopAppBar from '../components/TopAppBar'
import { createTree, importFile, listTrees } from '../lib/api'
import { JoinTreeDialog } from '../components/GoogleDrive'
import { folderSyncAvailable, syncAvailable, syncedTrees } from '../lib/sync'
import { useDeleteTree } from '../lib/useDeleteTree'
import type { Tree } from '../lib/types'

type Row = Tree & { person_count: number }

export default function TreesPage() {
  const [trees, setTrees] = useState<Row[] | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [joining, setJoining] = useState(false)
  const [synced, setSynced] = useState<string[]>([])
  const navigate = useNavigate()
  const autoOpened = useRef(false)
  const removeTree = useDeleteTree()

  useEffect(() => {
    ;(async () => {
      try {
        const list = await listTrees()
        setTrees(list)
        if (syncAvailable) syncedTrees().then(setSynced).catch(() => {})
        // une seule famille : on l'ouvre directement (plus simple pour tout le monde)
        if (list.length === 1 && !autoOpened.current && !sessionStorage.getItem('trees.visited')) {
          autoOpened.current = true
          sessionStorage.setItem('trees.visited', '1')
          navigate(`/arbre/${list[0].id}`, { replace: true })
        }
      } catch (e) {
        setError((e as Error).message)
      }
    })()
  }, [navigate])

  async function remove(t: Row) {
    setError(null)
    try {
      if (await removeTree(t)) setTrees((list) => list?.filter((x) => x.id !== t.id) ?? null)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  async function importTree() {
    setImporting(true)
    setError(null)
    try {
      const t = await importFile()
      if (t) navigate(`/arbre/${t.id}`)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setImporting(false)
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    try {
      const t = await createTree(name)
      navigate(`/arbre/${t.id}`)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const appBar = (
    <TopAppBar
      title={trees?.length ? 'Ouvrir un arbre' : 'Arbre de famille'}
      actions={
        <Link to="/reglages" className="button icon-button" aria-label="Réglages" title="Réglages">
          <Icon name="settings" />
        </Link>
      }
    />
  )

  if (!trees && !error) return <>{appBar}<div className="page loading">Chargement…</div></>

  return (
    <>
      {appBar}
      <main className="page narrow">
        {error && <p className="error-text">{error}</p>}
        <ul className="list">
          {trees?.map((t) => (
            <li key={t.id} className="tree-row">
              <Link to={`/arbre/${t.id}`} className="list-item ripple">
                <span className="list-icon"><Icon name="tree" /></span>
                <span className="text">
                  <span className="headline">{t.name}</span>
                  <span className="supporting">
                    {t.person_count.toLocaleString('fr-FR')} personne{t.person_count > 1 ? 's' : ''}
                    {synced.includes(t.id) && ', synchronisé'}
                  </span>
                </span>
              </Link>
              <Menu
                label={`Actions pour l’arbre ${t.name}`}
                items={[{ label: 'Supprimer l’arbre', icon: 'delete', danger: true, onSelect: () => void remove(t) }]}
              />
            </li>
          ))}
        </ul>

        {trees?.length === 0 && (
          <>
            <h2 className="section-title">Cette taille vous convient-elle ?</h2>
            <div className="settings-block stretch">
              <TextSizePicker />
              <p className="supporting-text">Vous pourrez la changer à tout moment dans les réglages.</p>
            </div>
          </>
        )}

        <h2 className="section-title">{trees?.length ? 'Créer un autre arbre' : 'Créer votre premier arbre'}</h2>
        <div className="settings-block">
          <form onSubmit={create} className="inline-form">
            <label className="field">
              <span>Nom de l’arbre</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="ex. Famille Monteil" />
            </label>
            <button className="primary" disabled={!name.trim()}>
              <Icon name="add" />
              Créer
            </button>
          </form>
        </div>

        <h2 className="section-title">Ouvrir un arbre reçu</h2>
        <div className="settings-block">
          <p className="supporting-text">
            Une sauvegarde (.zip) faite avec cette application, ou un fichier GEDCOM (.ged) venant d’un autre logiciel de
            généalogie. L’arbre est ajouté à côté des vôtres, sans rien remplacer.
          </p>
          <button className="tonal" disabled={importing} onClick={importTree}>
            <Icon name="upload" />
            {importing ? 'Import en cours…' : 'Importer un fichier'}
          </button>
          {syncAvailable && (
            <>
              <p className="supporting-text">
                {folderSyncAvailable
                  ? 'Un arbre partagé depuis un autre appareil, par Google Drive ou un dossier partagé (Dropbox…) : retrouvez-le ici et recevez ses modifications.'
                  : 'L’arbre de votre ordinateur, partagé par Google Drive : retrouvez-le ici, avec ses photos et ses documents. Les modifications passent ensuite de l’un à l’autre.'}
              </p>
              <button className="tonal" disabled={importing} onClick={() => setJoining(true)}>
                <Icon name="sync" />
                Rejoindre un arbre partagé
              </button>
            </>
          )}
        </div>
      </main>
      {joining && <JoinTreeDialog onClose={() => setJoining(false)} />}
    </>
  )
}
