import { fullName, lifeSpan } from '../lib/family'
import type { Dating } from '../lib/layout'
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
  /** arbre selon les dates : place de la carte approximative ou estimée */
  dating?: Dating
}

const datingHelp: Record<Dating['kind'], string> = {
  approx: 'Date de naissance approximative : la place de la carte l’est aussi.',
  estimated: 'Date de naissance inconnue : place estimée d’après les dates de sa famille.',
  shifted: 'Les dates de cette personne et de ses proches ne vont pas ensemble : la carte a été décalée.',
}

function datingText({ kind, year }: Dating, person: Person): string {
  if (kind === 'approx') return `vers ${year}`
  if (kind === 'shifted') return 'Dates à vérifier'
  // personne peut-être vivante : on n'écrit pas d'âge deviné
  if (!person.is_deceased && year > new Date().getFullYear() - 100) return 'Sans date'
  return `${year} ?`
}

/** Carte d'une personne dans l'arbre (carte M3 « outlined »). */
export default function PersonCard({ person, focus, probable, onClick, style, detail = 'full', dating }: Props) {
  const title = `${focus ? 'Ouvrir la fiche' : 'Afficher sa famille'}${probable ? `\n${PROBABLE_HELP}` : ''}${dating ? `\n${datingHelp[dating.kind]}` : ''}`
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

/** Étiquette à cheval sur le haut d'une carte, à côté d'elle dans le dessin (la carte coupe ce qui dépasse). */
export function DatingTag({ dating, person, x, y }: { dating: Dating; person: Person; x: number; y: number }) {
  return (
    <span className="dating-tag" style={{ left: x + 8, top: y - 12 }}>
      {datingText(dating, person)}
    </span>
  )
}

export function personLabel(p: Person) {
  const span = lifeSpan(p)
  return span ? `${fullName(p)} (${span})` : fullName(p)
}
