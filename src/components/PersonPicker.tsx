import { useMemo, useState } from 'react'
import { childrenSorted, fullName, lifeSpan, orderedParents, partners, siblings, usageText } from '../lib/family'
import { searchPersons } from '../lib/personSearch'
import { useTree } from '../lib/TreeContext'
import type { Person } from '../lib/types'
import Avatar from './Avatar'
import Icon from './Icon'
import Modal from './Modal'

/** nombre de réponses affichées ; au-delà, on invite à préciser */
const LIMIT = 30

/**
 * Choisir une personne : par son nom, ou d'un appui parmi la personne principale de l'arbre et les proches
 * de la personne actuelle.
 */
export default function PersonPicker({
  title,
  currentId,
  onPick,
  onClose,
}: {
  title: string
  currentId?: string
  onPick: (id: string) => void
  onClose: () => void
}) {
  const { data, index } = useTree()
  const [q, setQ] = useState('')
  const results = useMemo(() => searchPersons(data.persons, q), [data.persons, q])

  const rootId = data.tree.root_person_id
  const close = useMemo(() => {
    const out: Array<{ person: Person; role: string }> = []
    const add = (id: string | null, role: (p: Person) => string) => {
      const person = id && id !== currentId ? index.byId.get(id) : undefined
      if (person && !out.some((o) => o.person === person)) out.push({ person, role: role(person) })
    }
    const by = (m: string, f: string, u: string) => (p: Person) => (p.sex === 'M' ? m : p.sex === 'F' ? f : u)
    add(rootId, () => 'Personne principale de l’arbre')
    if (currentId) {
      for (const id of orderedParents(index, currentId)) add(id, by('Son père', 'Sa mère', 'Son parent'))
      for (const id of partners(index, currentId)) add(id, by('Son conjoint', 'Sa conjointe', 'Son conjoint'))
      for (const id of childrenSorted(index, currentId)) add(id, by('Son fils', 'Sa fille', 'Son enfant'))
      for (const id of siblings(index, currentId)) add(id, by('Son frère', 'Sa sœur', 'Son frère ou sa sœur'))
    }
    return out
  }, [index, rootId, currentId])

  const row = (p: Person, role?: string) => (
    <li key={p.id}>
      <button type="button" className="list-item" onClick={() => onPick(p.id)}>
        <Avatar person={p} size={48} />
        <span className="text">
          <span className="headline">{fullName(p)}</span>
          <span className="supporting">{[role, usageText(p), lifeSpan(p)].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
    </li>
  )

  return (
    <Modal title={title} onClose={onClose}>
      <div className="person-picker">
        <label className="search-bar">
          <Icon name="search" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nom, prénom ou lieu"
            aria-label="Rechercher une personne"
            enterKeyHint="search"
            autoComplete="off"
            autoFocus
          />
        </label>
        {q.trim() ? (
          results.length ? (
            <>
              <ul className="list">{results.slice(0, LIMIT).map((p) => row(p))}</ul>
              {results.length > LIMIT && (
                <p className="supporting-text">
                  {results.length} personnes trouvées, les {LIMIT} premières sont affichées. Ajoutez un prénom ou un lieu pour préciser.
                </p>
              )}
            </>
          ) : (
            <p className="supporting-text" role="status">Aucune personne trouvée.</p>
          )
        ) : (
          close.length > 0 && (
            <>
              <h3 className="title">Accès rapide</h3>
              <ul className="list">{close.map((c) => row(c.person, c.role))}</ul>
            </>
          )
        )}
      </div>
    </Modal>
  )
}
