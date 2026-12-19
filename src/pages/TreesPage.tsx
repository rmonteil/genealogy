import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { acceptInvitations, createTree, listTrees } from '../lib/api'
import type { Role, Tree } from '../lib/types'

type Row = Tree & { role: Role; person_count: number }

export default function TreesPage() {
  const [trees, setTrees] = useState<Row[] | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()
  const autoOpened = useRef(false)

  useEffect(() => {
    ;(async () => {
      await acceptInvitations()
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

  if (!trees && !error) return <div className="page loading">Chargement…</div>

  return (
    <div className="page narrow">
      <h1>Mes arbres de famille</h1>
      {error && <p className="error">{error}</p>}
      <ul className="tree-list">
        {trees?.map((t) => (
          <li key={t.id}>
            <Link to={`/arbre/${t.id}`} className="tree-tile">
              <span className="tree-tile-icon" aria-hidden>🌳</span>
              <span>
                <strong>{t.name}</strong>
                <br />
                <span className="muted">
                  {t.person_count} personne{t.person_count > 1 ? 's' : ''}
                  {t.role === 'viewer' && ' · consultation'}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <section className="card">
        <h2>{trees?.length ? 'Créer un autre arbre' : 'Créer votre premier arbre'}</h2>
        {!trees?.length && (
          <p className="muted">Si quelqu’un de votre famille vous a invité, son arbre apparaîtra ici automatiquement.</p>
        )}
        <form onSubmit={create} className="inline-add">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="ex. Famille Monteil" aria-label="Nom de l’arbre" />
          <button className="btn btn-primary" disabled={!name.trim()}>Créer</button>
        </form>
      </section>
    </div>
  )
}
