import { useState } from 'react'
import { fullName, lifeSpan } from '../lib/family'
import { useTree } from '../lib/TreeContext'
import Avatar from './Avatar'
import Icon from './Icon'
import PersonPicker from './PersonPicker'

/**
 * « De qui s'agit-il ? » dans un écran ou un formulaire : la personne choisie, et un appui pour en prendre une autre.
 * `near` : personne dont les proches sont proposés d'emblée quand rien n'est encore choisi.
 */
export default function PersonField({ label, title, personId, near, onPick, onClear }: {
  label: string
  /** titre de la fenêtre de choix (par défaut, le libellé) */
  title?: string
  personId?: string | null
  near?: string | null
  onPick: (id: string) => void
  /** montre une croix : le choix est facultatif */
  onClear?: () => void
}) {
  const { index } = useTree()
  const [picking, setPicking] = useState(false)
  const person = personId ? index.byId.get(personId) : undefined
  return (
    <div className="person-field">
      <span className="person-field-label">{label}</span>
      <div className="person-field-box">
        <button type="button" className="list-item" onClick={() => setPicking(true)}>
          {person ? <Avatar person={person} size={48} /> : <span className="list-icon"><Icon name="person" /></span>}
          <span className="text">
            <span className="headline">{person ? fullName(person) : 'Choisir une personne'}</span>
            {person && lifeSpan(person) && <span className="supporting">{lifeSpan(person)}</span>}
          </span>
          {person && <span className="person-field-change">Changer</span>}
        </button>
        {person && onClear && (
          <button type="button" className="icon-button" aria-label="Ne choisir personne" title="Ne choisir personne" onClick={onClear}>
            <Icon name="close" />
          </button>
        )}
      </div>
      {picking && (
        <PersonPicker
          title={title ?? label}
          currentId={person?.id ?? near ?? undefined}
          onClose={() => setPicking(false)}
          onPick={(id) => {
            setPicking(false)
            onPick(id)
          }}
        />
      )}
    </div>
  )
}
