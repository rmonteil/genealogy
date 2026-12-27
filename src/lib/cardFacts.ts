import { formatDate } from './dates'
import { childrenSorted, type FamilyIndex } from './family'
import { placeKey } from './places'
import type { Person, Residence, UnionKind } from './types'

/** Ce qu'on a demandé d'écrire en plus sur les cartes de l'arbre. */
export interface ShownFacts {
  places: boolean
  trades: boolean
}

/** Une ligne d'une carte : « Naissance et décès : Figeac (Lot) », ou « Enfants nés à Hayange » (`phrase`, sans deux-points). */
export interface CardFact {
  label: string
  text: string
  phrase?: boolean
}

const UNION_LABEL: Record<UnionKind, string> = { mariage: 'Mariage', pacs: 'PACS', union: 'Union', autre: 'Union' }

/** au-delà, une famille qui a souvent déménagé remplirait sa carte */
const MAX_PLACES = 3

/** Le début de la ligne, jusqu'au texte. */
export const factLead = (f: CardFact) => (f.phrase ? f.label : `${f.label}\u00a0:`)

/** « Paris ; Nice ; Rome ; et 2 autres lieux » */
function placeList(names: string[]): string {
  const more = names.length - MAX_PLACES
  const text = names.slice(0, MAX_PLACES).join('\u00a0; ')
  return more > 0 ? `${text}\u00a0; et ${more} autre${more > 1 ? 's' : ''} lieu${more > 1 ? 'x' : ''}` : text
}

/** Communes où quelqu'un a habité, avec les adresses connues dans chacune. */
function towns(homes: Residence[]): Map<string, { name: string; addresses: Set<string> }> {
  const found = new Map<string, { name: string; addresses: Set<string> }>()
  for (const r of homes) {
    const name = r.place.trim() || r.address.trim()
    const key = placeKey(name)
    const town = found.get(key) ?? { name, addresses: new Set<string>() }
    if (r.place.trim() && r.address.trim()) town.addresses.add(placeKey(r.address))
    found.set(key, town)
  }
  return found
}

/** « Naissance, mariage et décès » */
function joinLabels(labels: string[]): string {
  const words = labels.map((l, i) => (i === 0 || l === 'PACS' ? l : l.toLowerCase()))
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} et ${words[words.length - 1]}`
}

/**
 * Lieux et métier d'une personne, tels qu'ils sont écrits sur sa fiche. Un même lieu n'est écrit qu'une fois.
 * Un seul lieu de vie connu est écrit avec son adresse et sa date ; s'il y en a plusieurs, seulement les communes.
 * Sans lieu de vie, la ligne « Enfants nés à… » donne les autres lieux où ses enfants sont nés : un indice,
 * l'application n'affirme pas que la personne y habitait.
 */
export function factsOf(index: FamilyIndex, p: Person, show: ShownFacts): CardFact[] {
  const facts: CardFact[] = []
  if (show.places) {
    const places = new Map<string, { text: string; labels: string[] }>()
    const add = (label: string, place: string) => {
      const key = placeKey(place)
      if (!key) return
      const known = places.get(key)
      if (!known) places.set(key, { text: place.trim(), labels: [label] })
      else if (!known.labels.includes(label)) known.labels.push(label)
    }
    add('Naissance', p.birth_place)
    for (const u of index.unionsOf.get(p.id) ?? []) add(UNION_LABEL[u.kind], u.place)
    add('Décès', p.death_place)
    const homes = index.homesOf.get(p.id) ?? []
    const lived: string[] = []
    if (homes.length === 1 && homes[0].address.trim()) {
      const [r] = homes
      lived.push(`${[r.address, r.place].map((x) => x.trim()).filter(Boolean).join(', ')}${r.date.trim() ? ` (${formatDate(r.date)})` : ''}`)
    } else {
      // une commune déjà écrite pour sa naissance ou son décès n'est pas répétée
      for (const [key, { name, addresses }] of towns(homes)) {
        if (addresses.size > 1) lived.push(`${name} (${addresses.size}\u00a0adresses)`)
        else if (places.has(key)) places.get(key)!.labels.push('Lieu de vie')
        else lived.push(name)
      }
    }
    for (const { text, labels } of places.values()) facts.push({ label: joinLabels(labels), text })
    if (lived.length) facts.push({ label: lived.length > 1 ? 'Lieux de vie' : 'Lieu de vie', text: placeList(lived) })

    if (!homes.length) {
      const others = new Map<string, string>()
      const kids: Person[] = []
      for (const id of childrenSorted(index, p.id)) {
        const kid = index.byId.get(id)!
        const key = placeKey(kid.birth_place)
        if (!key || places.has(key)) continue
        kids.push(kid)
        if (!others.has(key)) others.set(key, kid.birth_place.trim())
      }
      const born = kids.length > 1 ? 'Enfants nés à' : kids[0]?.sex === 'F' ? 'Enfant née à' : 'Enfant né à'
      if (kids.length) facts.push({ label: born, text: placeList([...others.values()]), phrase: true })
    }
  }
  if (show.trades && p.occupation.trim()) facts.push({ label: 'Métier', text: p.occupation.trim() })
  return facts
}
