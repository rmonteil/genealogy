import { Fragment } from 'react'
import { familyName, fullName, lifeSpan } from '../lib/family'
import { CARD_H, CARD_W, type Dating, type NodeLife } from '../lib/layout'
import { lifeEndText } from '../lib/lives'
import { CARD_TEXT } from '../lib/preferences'
import { PROBABLE_HELP } from '../lib/proof'
import type { CardFact } from '../lib/cardFacts'
import { fitText, SAFETY, wrap, type Frame } from '../lib/textFit'
import { datingText } from '../lib/timeLayout'
import { personTarget } from '../lib/personShortcuts'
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
  /** arbre par vies : la partie colorée de la carte va de la naissance au décès */
  life?: NodeLife
  /** lieux et métier, quand on les a demandés */
  facts?: CardFact[]
  /** carte de rappel : la personne est dessinée en entier ailleurs, un appui y mène */
  repeat?: boolean
}

const datingHelp: Record<Dating['kind'], string> = {
  approx: 'Date de naissance approximative : la place de la carte l’est aussi.',
  estimated: 'Date de naissance inconnue : place estimée d’après les dates de sa famille.',
  shifted: 'Les dates de cette personne et de ses proches ne vont pas ensemble : la carte a été décalée.',
}

// Cadres disponibles pour le nom, en accord avec .person-card (src/index.css) : marges de 12 × 10 px, bord de 2 px
const INNER_W = CARD_W - 28
const NAME_H = CARD_H - 24 - 28
const AVATAR = 48
/** un enfant mort à la naissance garde un trait de couleur */
const MIN_LIFE = 5
/** de loin : marges de 12 × 8 px, bord de 8 px autour de la personne centrale */
const FAR: Frame = { width: CARD_W - 40, height: CARD_H - 32, from: 34, to: 12, lineHeight: 1.15 }

export interface NameFit {
  size: number
  /** un nom très long prend aussi la place du portrait */
  avatar: boolean
}

const fits = new Map<string, NameFit>()

/** Taille à laquelle le nom entier tient sur la carte. */
export function nameFit(first: string, last: string, far: boolean): NameFit {
  const key = `${far ? 'far' : 'near'}|${first}|${last}`
  let fit = fits.get(key)
  if (!fit) {
    const blocks = [{ text: first }, { text: last, bold: true }]
    if (far) fit = { size: fitText(blocks, FAR) ?? FAR.to, avatar: false }
    else {
      const frame = { width: INNER_W - AVATAR - 12, height: NAME_H, from: CARD_TEXT, to: 14, lineHeight: 1.25 }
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

/** Taille des lignes « lieux » et « métier » : celle des dates (.person-card-dates). */
const FACT_SIZE = CARD_TEXT * 0.875
const FACT_LINE = 1.3
/** entre deux lignes, et au-dessus de la première (écart, trait, marge) ; voir .card-facts (src/index.css) */
const FACT_GAP = 3
const FACTS_TOP = 4 + 1 + 6

/** Hauteur de la carte pour que le nom, les dates et toutes ces lignes se lisent en entier (jamais de « … »). */
export function cardHeight(person: Person, facts: CardFact[]): number {
  if (!facts.length) return CARD_H
  const first = person.first_names || 'Sans prénom'
  const last = familyName(person)
  const fit = nameFit(first, last, false)
  const linesOf = (text: string, width: number, size: number, bold = false) =>
    wrap(text, width * SAFETY, size, bold)?.length ?? Math.ceil((text.length * size * 0.7) / width) + 1
  const nameW = fit.avatar ? INNER_W - AVATAR - 12 : INNER_W
  const name = (linesOf(first, nameW, fit.size) + (last ? linesOf(last, nameW, fit.size, true) : 0)) * fit.size * 1.25
  const lines = facts.reduce((s, f) => s + linesOf(`${f.label}\u00a0: ${f.text}`, INNER_W, FACT_SIZE), 0)
  const top = 24 + Math.max(fit.avatar ? AVATAR : 0, name) + 28
  return Math.max(CARD_H, Math.ceil(top + FACTS_TOP + lines * FACT_SIZE * FACT_LINE + (facts.length - 1) * FACT_GAP))
}

export function CardFacts({ facts }: { facts: CardFact[] }) {
  return (
    <span className="card-facts" style={{ fontSize: FACT_SIZE, lineHeight: FACT_LINE }}>
      {facts.map((f) => (
        <span key={f.label + f.text}>
          <span className="card-fact-label">{f.label}{'\u00a0'}:</span> {breakable(f.text)}
        </span>
      ))}
    </span>
  )
}

/** Un retour à la ligne est permis après une barre (« DUPONT/DUPOND »), comme après un tiret. */
export const breakable = (name: string) =>
  name.split(/(?<=[/\\])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ))

/** Carte d'une personne dans l'arbre (carte M3 « outlined »). */
export default function PersonCard({ person, focus, probable, onClick, style, detail = 'full', dating, life, facts, repeat }: Props) {
  const title = `${repeat ? 'Aller à sa place dans l’arbre' : focus ? 'Ouvrir la fiche' : 'Afficher sa famille'}${probable ? `\n${PROBABLE_HELP}` : ''}${dating ? `\n${datingHelp[dating.kind]}` : ''}${life && lifeEndText(life) ? `\n${lifeEndText(life)}` : ''}`
  const cls = `person-card sex-${person.sex}${focus ? ' is-focus' : ''}${probable ? ' is-probable' : ''}${repeat ? ' is-repeat' : ''}${life ? ` has-life ends-${life.kind}` : ''}`
  if (life) style = { ...style, '--life': `${Math.max(MIN_LIFE, life.h)}px` } as React.CSSProperties
  const first = person.first_names || 'Sans prénom'
  if (detail !== 'full') {
    // vue de loin : le nom en grand (lisible même réduit), ou un simple pavé coloré
    return (
      <button {...personTarget(person.id)} className={`${cls} is-${detail}`} style={style} onClick={onClick} title={`${fullName(person)}\n${title}`} aria-label={fullName(person)}>
        {detail === 'name' && (
          <span className="person-card-far" style={{ fontSize: nameFit(first, familyName(person), true).size }}>
            <span>{breakable(first)}</span>
            <strong>{breakable(familyName(person))}</strong>
          </span>
        )}
      </button>
    )
  }
  const fit = nameFit(first, familyName(person), false)
  const span = lifeSpan(person)
  return (
    <button {...personTarget(person.id)} className={cls} style={style} onClick={onClick} title={title}>
      <span className="person-card-main">
        {fit.avatar && <Avatar person={person} size={AVATAR} />}
        <span className="person-card-name" style={{ fontSize: fit.size }}>
          <span>{breakable(first)}</span>
          <strong>{breakable(familyName(person))}</strong>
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
      {facts && facts.length > 0 && <CardFacts facts={facts} />}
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
