import { useMemo, useState } from 'react'
import { useChanged } from '../lib/dialogs'
import { newId, type Op } from '../lib/changes'
import { familyName, fullName, isDescendant, lifeSpan, orderedParents, partners } from '../lib/family'
import type { PlaceholderKind } from '../lib/layout'
import { searchPersons } from '../lib/personSearch'
import { useTree } from '../lib/TreeContext'
import type { PersonInput } from '../lib/types'
import { useChangePreview } from './ChangePreview'
import Icon from './Icon'
import Modal from './Modal'
import PersonForm, { emptyPerson } from './PersonForm'

/** personnes affichées dans « Déjà dans l'arbre » ; au-delà, on invite à taper un nom */
const LIMIT = 60

interface Props {
  kind: PlaceholderKind
  relativeId: string
  onClose: () => void
  onDone: (newPersonId: string) => void
}

const titles: Record<PlaceholderKind, (name: string) => string> = {
  father: (n) => `Ajouter le père de ${n}`,
  mother: (n) => `Ajouter la mère de ${n}`,
  child: (n) => `Ajouter un enfant de ${n}`,
  partner: (n) => `Ajouter un conjoint de ${n}`,
}

const labels: Record<PlaceholderKind, (name: string, who: string) => string> = {
  father: (n, w) => `${w} : père de ${n}`,
  mother: (n, w) => `${w} : mère de ${n}`,
  child: (n, w) => `${w} : enfant de ${n}`,
  partner: (n, w) => `${w} : conjoint de ${n}`,
}

export default function AddRelativeDialog({ kind, relativeId, onClose, onDone }: Props) {
  const { data, index } = useTree()
  const { change } = useChangePreview()
  const relative = index.byId.get(relativeId)!
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [existingId, setExistingId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const relPartners = partners(index, relativeId)
  const [otherParent, setOtherParent] = useState<string>(relPartners.length === 1 ? relPartners[0] : '')
  const unsaved = useChanged([otherParent, existingId])

  // calculé seulement pour « Déjà dans l'arbre » ; les conjoints sont recalculés ici pour ne pas tout refaire à chaque lettre tapée
  const candidates = useMemo(() => {
    if (mode !== 'existing') return []
    const mates = partners(index, relativeId)
    const byName = new Intl.Collator('fr').compare
    return data.persons
      .filter((p) => p.id !== relativeId)
      .filter((p) => {
        if (kind === 'father' || kind === 'mother') return !isDescendant(index, relativeId, p.id)
        if (kind === 'child') return !isDescendant(index, p.id, relativeId) && !(index.parentsOf.get(relativeId) ?? []).includes(p.id)
        return !mates.includes(p.id)
      })
      .sort((a, b) => byName(fullName(a), fullName(b)))
  }, [data.persons, index, kind, relativeId, mode])
  const [q, setQ] = useState('')
  const found = useMemo(() => (q.trim() ? searchPersons(candidates, q) : candidates), [candidates, q])

  const initial: PersonInput =
    kind === 'father'
      ? emptyPerson('M', familyName(relative))
      : kind === 'mother'
        ? emptyPerson('F')
        : kind === 'child'
          ? emptyPerson('U', relative.sex === 'M' ? relative.last_name : (index.byId.get(otherParent)?.sex === 'M' ? index.byId.get(otherParent)!.last_name : relative.last_name))
          : emptyPerson(relative.sex === 'M' ? 'F' : relative.sex === 'F' ? 'M' : 'U')

  /** Opérations qui relient la personne `id` à la fiche de départ. */
  function linkOps(id: string): Op[] {
    if (kind === 'father' || kind === 'mother') {
      const ops: Op[] = [{ op: 'add_parent_link', parent_id: id, child_id: relativeId }]
      // si l'autre parent existe déjà, on crée l'union entre eux
      const [f, m] = orderedParents(index, relativeId)
      const other = kind === 'father' ? m : f
      if (other && other !== id && !(index.unionsOf.get(id) ?? []).some((u) => u.person1_id === other || u.person2_id === other)) {
        ops.push({ op: 'add_union', person1_id: other, person2_id: id })
      }
      return ops
    }
    if (kind === 'child') {
      const ops: Op[] = [{ op: 'add_parent_link', parent_id: relativeId, child_id: id }]
      if (otherParent) ops.push({ op: 'add_parent_link', parent_id: otherParent, child_id: id })
      return ops
    }
    return [{ op: 'add_union', person1_id: relativeId, person2_id: id }]
  }

  async function createNew(values: PersonInput) {
    const id = newId()
    const who = fullName(values)
    const done = await change(labels[kind](fullName(relative), `Ajout de ${who}`), [{ op: 'create_person', person: { ...values, id } }, ...linkOps(id)])
    if (done) onDone(id)
  }

  async function useExisting() {
    if (!existingId) return
    try {
      const done = await change(labels[kind](fullName(relative), fullName(index.byId.get(existingId))), linkOps(existingId))
      if (done) onDone(existingId)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <Modal title={titles[kind](fullName(relative))} onClose={onClose} wide unsaved={unsaved}>
      {kind === 'child' && relPartners.length > 0 && (
        <label className="field">
          <span>Avec qui ?</span>
          <select value={otherParent} onChange={(e) => setOtherParent(e.target.value)}>
            {relPartners.map((id) => (
              <option key={id} value={id}>
                {fullName(index.byId.get(id))}
              </option>
            ))}
            <option value="">Autre parent inconnu</option>
          </select>
        </label>
      )}

      {data.persons.length > 1 && (
        <div className="segmented" role="radiogroup" aria-label="Qui ajouter">
          <button role="radio" aria-checked={mode === 'new'} className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>
            {mode === 'new' && <Icon name="check" size={18} />}
            Nouvelle personne
          </button>
          <button role="radio" aria-checked={mode === 'existing'} className={mode === 'existing' ? 'on' : ''} onClick={() => setMode('existing')}>
            {mode === 'existing' && <Icon name="check" size={18} />}
            Déjà dans l’arbre
          </button>
        </div>
      )}

      {mode === 'new' ? (
        <PersonForm key={otherParent} initial={initial} submitLabel="Ajouter" onSubmit={createNew} onCancel={onClose} />
      ) : (
        <div className="stack">
          <label className="search-bar">
            <Icon name="search" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Nom, prénom ou lieu"
              aria-label="Rechercher une personne"
              autoComplete="off"
              autoFocus
            />
          </label>
          {found.length === 0 && <p className="supporting-text" role="status">Aucune personne trouvée.</p>}
          <ul className="list pick-list" role="radiogroup" aria-label="Choisir la personne">
            {found.slice(0, LIMIT).map((p) => (
              <li key={p.id} role="presentation">
                <button role="radio" aria-checked={existingId === p.id} className={existingId === p.id ? 'list-item on' : 'list-item'} onClick={() => setExistingId(p.id)}>
                  <span className="text">
                    <span className="headline">{fullName(p)}</span>
                    <span className="supporting">{lifeSpan(p)}</span>
                  </span>
                  {existingId === p.id && <Icon name="check" />}
                </button>
              </li>
            ))}
          </ul>
          {found.length > LIMIT && (
            <p className="supporting-text">
              {found.length} personnes possibles, les {LIMIT} premières sont affichées. Tapez un nom pour trouver la bonne.
            </p>
          )}
          {error && <p className="error-text">{error}</p>}
          <div className="form-actions">
            <button className="text" onClick={onClose}>Annuler</button>
            <button className="primary" disabled={!existingId} onClick={useExisting}>
              Relier
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
