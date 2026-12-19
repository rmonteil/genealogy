import { fullName, lifeSpan } from '../lib/family'
import type { Person } from '../lib/types'
import Avatar from './Avatar'

interface Props {
  person: Person
  focus?: boolean
  onClick?: () => void
  style?: React.CSSProperties
  label?: string
}

export default function PersonCard({ person, focus, onClick, style, label }: Props) {
  return (
    <button
      className={`person-card sex-${person.sex}${focus ? ' is-focus' : ''}${person.is_deceased ? ' is-deceased' : ''}`}
      style={style}
      onClick={onClick}
      title={focus ? 'Ouvrir la fiche' : 'Afficher sa famille'}
    >
      <Avatar person={person} size={56} />
      <span className="person-card-text">
        {label && <span className="person-card-label">{label}</span>}
        <span className="person-card-name">
          {person.first_names || <em>Sans prénom</em>}
          <br />
          <strong>{person.last_name}</strong>
        </span>
        <span className="person-card-dates">{lifeSpan(person)}</span>
      </span>
    </button>
  )
}

export function personLabel(p: Person) {
  const span = lifeSpan(p)
  return span ? `${fullName(p)} (${span})` : fullName(p)
}
