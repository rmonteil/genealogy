import { fullName, lifeSpan } from '../lib/family'
import type { Person } from '../lib/types'
import Avatar from './Avatar'
import Icon from './Icon'

interface Props {
  person: Person
  focus?: boolean
  onClick?: () => void
  style?: React.CSSProperties
}

/** Carte d'une personne dans l'arbre (carte M3 « outlined »). */
export default function PersonCard({ person, focus, onClick, style }: Props) {
  return (
    <button
      className={`person-card sex-${person.sex}${focus ? ' is-focus' : ''}`}
      style={style}
      onClick={onClick}
      title={focus ? 'Ouvrir la fiche' : 'Afficher sa famille'}
    >
      <Avatar person={person} size={56} />
      <span className="person-card-text">
        <span className="person-card-name">
          {person.first_names || 'Sans prénom'}
          <br />
          <strong>{person.last_name}</strong>
        </span>
        <span className="person-card-dates">{lifeSpan(person)}</span>
      </span>
      {person.wikipedia_url && (
        <span className="famous-badge" title="Personne connue (page Wikipédia)">
          <Icon name="star-fill" size={18} />
        </span>
      )}
    </button>
  )
}

export function personLabel(p: Person) {
  const span = lifeSpan(p)
  return span ? `${fullName(p)} (${span})` : fullName(p)
}
