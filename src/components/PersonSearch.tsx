import { useMemo, useState } from 'react'
import { fullName, lifeSpan, usageText } from '../lib/family'
import { searchPersons } from '../lib/personSearch'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import Icon from './Icon'

/** Champ de recherche d'une personne par son nom. */
export default function PersonSearch({ onPick, placeholder = 'Rechercher une personne' }: { onPick: (id: string) => void; placeholder?: string }) {
  const { data } = useTree()
  const [q, setQ] = useState('')
  const results = useMemo(() => searchPersons(data.persons, q).slice(0, 8), [q, data.persons])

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
                {...personTarget(p.id)}
                onClick={() => {
                  onPick(p.id)
                  setQ('')
                }}
              >
                <span className="text">
                  <span className="headline">{fullName(p)}</span>
                  <span className="supporting">{[usageText(p), lifeSpan(p)].filter(Boolean).join(' · ')}</span>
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
