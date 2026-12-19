import { useMemo, useState } from 'react'
import { fullName, lifeSpan } from '../lib/family'
import { useTree } from '../lib/TreeContext'

/** Champ de recherche d'une personne par son nom. */
export default function PersonSearch({ onPick }: { onPick: (id: string) => void }) {
  const { data } = useTree()
  const [q, setQ] = useState('')
  const results = useMemo(() => {
    const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    const terms = norm(q).split(/\s+/).filter(Boolean)
    if (!terms.length) return []
    return data.persons
      .filter((p) => {
        const hay = norm(`${p.first_names} ${p.last_name} ${p.birth_name} ${p.birth_place}`)
        return terms.every((t) => hay.includes(t))
      })
      .slice(0, 8)
  }, [q, data.persons])

  return (
    <div className="search">
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="🔍 Rechercher une personne…"
        aria-label="Rechercher une personne"
      />
      {results.length > 0 && (
        <ul className="search-results">
          {results.map((p) => (
            <li key={p.id}>
              <button
                onClick={() => {
                  onPick(p.id)
                  setQ('')
                }}
              >
                <strong>{fullName(p)}</strong> <span className="muted">{lifeSpan(p)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim() && results.length === 0 && <div className="search-results empty">Personne trouvée</div>}
    </div>
  )
}
