import { useMemo, useState } from 'react'
import { addParentLink, addUnion, createPerson } from '../lib/api'
import { fullName, isDescendant, lifeSpan, orderedParents, partners } from '../lib/family'
import type { PlaceholderKind } from '../lib/layout'
import { useTree } from '../lib/TreeContext'
import type { Person, PersonInput } from '../lib/types'
import Icon from './Icon'
import Modal from './Modal'
import PersonForm, { emptyPerson } from './PersonForm'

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

export default function AddRelativeDialog({ kind, relativeId, onClose, onDone }: Props) {
  const { data, index } = useTree()
  const relative = index.byId.get(relativeId)!
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [existingId, setExistingId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const relPartners = partners(index, relativeId)
  const [otherParent, setOtherParent] = useState<string>(relPartners.length === 1 ? relPartners[0] : '')

  const candidates = useMemo(() => {
    return data.persons
      .filter((p) => p.id !== relativeId)
      .filter((p) => {
        if (kind === 'father' || kind === 'mother') return !isDescendant(index, relativeId, p.id)
        if (kind === 'child') return !isDescendant(index, p.id, relativeId) && !(index.parentsOf.get(relativeId) ?? []).includes(p.id)
        return !relPartners.includes(p.id)
      })
      .sort((a, b) => fullName(a).localeCompare(fullName(b), 'fr'))
  }, [data.persons, index, kind, relativeId, relPartners])

  const initial: PersonInput =
    kind === 'father'
      ? emptyPerson('M', relative.last_name)
      : kind === 'mother'
        ? emptyPerson('F')
        : kind === 'child'
          ? emptyPerson('U', relative.sex === 'M' ? relative.last_name : (index.byId.get(otherParent)?.sex === 'M' ? index.byId.get(otherParent)!.last_name : relative.last_name))
          : emptyPerson(relative.sex === 'M' ? 'F' : relative.sex === 'F' ? 'M' : 'U')

  async function link(person: Person | string) {
    const id = typeof person === 'string' ? person : person.id
    const treeId = data.tree.id
    if (kind === 'father' || kind === 'mother') {
      await addParentLink(treeId, id, relativeId)
      // si l'autre parent existe déjà, on crée l'union entre eux
      const [f, m] = orderedParents(index, relativeId)
      const other = kind === 'father' ? m : f
      if (other && other !== id && !(index.unionsOf.get(id) ?? []).some((u) => u.person1_id === other || u.person2_id === other)) {
        await addUnion(treeId, other, id)
      }
    } else if (kind === 'child') {
      await addParentLink(treeId, relativeId, id)
      if (otherParent) await addParentLink(treeId, otherParent, id)
    } else {
      await addUnion(treeId, relativeId, id)
    }
    onDone(id)
  }

  async function createNew(values: PersonInput) {
    const p = await createPerson(data.tree.id, values)
    await link(p)
  }

  async function useExisting() {
    if (!existingId) return
    try {
      await link(existingId)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <Modal title={titles[kind](fullName(relative))} onClose={onClose} wide>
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

      {candidates.length > 0 && (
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
          <ul className="list pick-list" role="radiogroup" aria-label="Choisir la personne">
            {candidates.map((p) => (
              <li key={p.id}>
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
