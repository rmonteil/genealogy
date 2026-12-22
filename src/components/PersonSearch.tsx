import { useMemo, useState } from 'react'
import { fullName, lifeSpan } from '../lib/family'
import { useTree } from '../lib/TreeContext'
import Icon from './Icon'

/** Champ de recherche d'une personne par son nom. */
export default function PersonSearch({ onPick, placeholder = 'Rechercher une personne' }: { onPick: (id: string) => void; placeholder?: string }) {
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
      <label className="search-bar">
        <Icon name="search" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          enterKeyHint="search"
          autoComplete="off"
        />
        {q && (
          <button className="icon-button" aria-label="Effacer" onClick={() => setQ('')}>
            <Icon name="close" />
          </button>
        )}
      </label>
      {results.length > 0 && (
        <ul className="search-results">
          {results.map((p) => (
            <li key={p.id}>
              <button
                className="list-item"
                onClick={() => {
                  onPick(p.id)
                  setQ('')
                }}
              >
                <span className="text">
                  <span className="headline">{fullName(p)}</span>
                  <span className="supporting">{lifeSpan(p)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim() && results.length === 0 && <div className="search-results empty">Aucune personne trouvée</div>}
    </div>
  )
}
