import type { Person } from '../lib/types'
import { fullName, lifeSpan } from '../lib/family'
import { personTarget } from '../lib/personShortcuts'
import Avatar from './Avatar'

/** Haut des écrans qui racontent une personne (frise, histoire) : le même que sur sa fiche, en plus petit. */
export default function PersonHead({ person }: { person: Person }) {
  return (
    <header className="timeline-head" {...personTarget(person.id)}>
      <Avatar person={person} size={72} />
      <div className="timeline-head-text">
        <h2 className="headline">{fullName(person)}</h2>
        {lifeSpan(person) && <p className="supporting-text big">{lifeSpan(person)}</p>}
      </div>
    </header>
  )
}
