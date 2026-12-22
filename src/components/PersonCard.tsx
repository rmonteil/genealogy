import { Fragment } from 'react'
import { fullName, lifeSpan } from '../lib/family'
import { CARD_H, CARD_W, type Dating } from '../lib/layout'
import { getTextSize, TEXT_SIZES } from '../lib/preferences'
import { PROBABLE_HELP } from '../lib/proof'
import { fitText, type Frame } from '../lib/textFit'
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

// Cadres disponibles pour le nom, en accord avec .person-card (src/index.css) : marges de 12 × 10 px, bord de 2 px
const INNER_W = CARD_W - 28
const NAME_H = CARD_H - 24 - 28
const AVATAR = 48
/** de loin : marges de 12 × 8 px, bord de 8 px autour de la personne centrale */
const FAR: Frame = { width: CARD_W - 40, height: CARD_H - 32, from: 34, to: 12, lineHeight: 1.15 }

interface NameFit {
  size: number
  /** un nom très long prend aussi la place du portrait */
  avatar: boolean
}

const fits = new Map<string, NameFit>()

/** Taille à laquelle le nom entier tient sur la carte. */
function nameFit(first: string, last: string, far: boolean): NameFit {
  const base = Math.min(18, TEXT_SIZES[getTextSize()].px)
  const key = `${far ? 'far' : base}|${first}|${last}`
  let fit = fits.get(key)
  if (!fit) {
    const blocks = [{ text: first }, { text: last, bold: true }]
    if (far) fit = { size: fitText(blocks, FAR) ?? FAR.to, avatar: false }
    else {
      const frame = { width: INNER_W - AVATAR - 12, height: NAME_H, from: base, to: 14, lineHeight: 1.25 }
      const beside = fitText(blocks, frame)
      fit = beside
        ? { size: beside, avatar: true }
        : { size: fitText(blocks, { ...frame, width: INNER_W, to: 9 }) ?? 9, avatar: false }
    }
    if (fits.size > 20000) fits.clear()
    fits.set(key, fit)
  }
  return fit
}

/** Un retour à la ligne est permis après une barre (« DUPONT/DUPOND »), comme après un tiret. */
const breakable = (name: string) =>
  name.split(/(?<=[/\\])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ))

/** Carte d'une personne dans l'arbre (carte M3 « outlined »). */
export default function PersonCard({ person, focus, probable, onClick, style, detail = 'full', dating }: Props) {
  const title = `${focus ? 'Ouvrir la fiche' : 'Afficher sa famille'}${probable ? `\n${PROBABLE_HELP}` : ''}${dating ? `\n${datingHelp[dating.kind]}` : ''}`
  const cls = `person-card sex-${person.sex}${focus ? ' is-focus' : ''}${probable ? ' is-probable' : ''}`
  const first = person.first_names || 'Sans prénom'
  if (detail !== 'full') {
    // vue de loin : le nom en grand (lisible même réduit), ou un simple pavé coloré
    return (
      <button className={`${cls} is-${detail}`} style={style} onClick={onClick} title={`${fullName(person)}\n${title}`} aria-label={fullName(person)}>
        {detail === 'name' && (
          <span className="person-card-far" style={{ fontSize: nameFit(first, person.last_name, true).size }}>
            <span>{breakable(first)}</span>
            <strong>{breakable(person.last_name)}</strong>
          </span>
        )}
      </button>
    )
  }
  const fit = nameFit(first, person.last_name, false)
  const span = lifeSpan(person)
  return (
    <button className={cls} style={style} onClick={onClick} title={title}>
      <span className="person-card-main">
        {fit.avatar && <Avatar person={person} size={AVATAR} />}
        <span className="person-card-name" style={{ fontSize: fit.size }}>
          <span>{breakable(first)}</span>
          <strong>{breakable(person.last_name)}</strong>
        </span>
      </span>
      {(span || probable || person.wikipedia_url) && (
        <span className="person-card-foot">
          <span className="person-card-dates">{span}</span>
          {probable && <span className="probable-tag">Probable</span>}
          {person.wikipedia_url && (
            <span className="famous-badge" title="Personne connue (page Wikipédia)">
              <Icon name="star-fill" size={18} />
            </span>
          )}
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
