import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import { createTree, importFile, listTrees } from '../lib/api'
import { defaultDeviceName, joinTree, syncAvailable } from '../lib/sync'
import type { Tree } from '../lib/types'

type Row = Tree & { person_count: number }

export default function TreesPage() {
  const [trees, setTrees] = useState<Row[] | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const navigate = useNavigate()
  const autoOpened = useRef(false)

  useEffect(() => {
    ;(async () => {
      try {
        const list = await listTrees()
        setTrees(list)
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

  async function join() {
    setImporting(true)
    setError(null)
    try {
      const t = await joinTree(await defaultDeviceName())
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
      title="Mes arbres de famille"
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
            <li key={t.id}>
              <Link to={`/arbre/${t.id}`} className="list-item ripple">
                <span className="list-icon"><Icon name="tree" /></span>
                <span className="text">
                  <span className="headline">{t.name}</span>
                  <span className="supporting">
                    {t.person_count} personne{t.person_count > 1 ? 's' : ''}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>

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
                Un arbre partagé dans un dossier (Dropbox, Google Drive…) depuis un autre ordinateur : choisissez son dossier pour
                le retrouver ici et recevoir ses modifications.
              </p>
              <button className="tonal" disabled={importing} onClick={join}>
                <Icon name="sync" />
                Rejoindre un arbre partagé
              </button>
            </>
          )}
        </div>
      </main>
    </>
  )
}
