import { fullName, lifeSpan } from '../lib/family'
import { PROBABLE_HELP } from '../lib/proof'
import type { Person } from '../lib/types'
import Avatar from './Avatar'
import Icon from './Icon'

/** niveau de détail selon le zoom : carte complète, nom seul (de loin), simple pavé (de très loin) */
export type CardDetail = 'full' | 'name' | 'dot'

interface Props {
  person: Person
  focus?: boolean
  /** pas encore confirmée par un acte : bordure en pointillés et étiquette « Probable » */
  probable?: boolean
  onClick?: () => void
  style?: React.CSSProperties
  detail?: CardDetail
}

/** Carte d'une personne dans l'arbre (carte M3 « outlined »). */
export default function PersonCard({ person, focus, probable, onClick, style, detail = 'full' }: Props) {
  const title = `${focus ? 'Ouvrir la fiche' : 'Afficher sa famille'}${probable ? `\n${PROBABLE_HELP}` : ''}`
  const cls = `person-card sex-${person.sex}${focus ? ' is-focus' : ''}${probable ? ' is-probable' : ''}`
  if (detail !== 'full') {
    // vue de loin : le nom en grand (lisible même réduit), ou un simple pavé coloré
    return (
      <button className={`${cls} is-${detail}`} style={style} onClick={onClick} title={`${fullName(person)}\n${title}`} aria-label={fullName(person)}>
        {detail === 'name' && (
          <span className="person-card-far">
            {person.first_names.split(/\s+/)[0] || 'Sans prénom'}
            <strong>{person.last_name}</strong>
          </span>
        )}
      </button>
    )
  }
  return (
    <button
      className={cls}
      style={style}
      onClick={onClick}
      title={title}
    >
      <Avatar person={person} size={56} />
      <span className="person-card-text">
        <span className="person-card-name">
          {person.first_names || 'Sans prénom'}
          <br />
          <strong>{person.last_name}</strong>
        </span>
        <span className="person-card-dates">{lifeSpan(person)}</span>
        {probable && (
          <span>
            <span className="probable-tag">Probable</span>
          </span>
        )}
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
