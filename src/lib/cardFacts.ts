import { childrenSorted, type FamilyIndex } from './family'
import { placeKey } from './places'
import type { Person, UnionKind } from './types'

/** Ce qu'on a demandé d'écrire en plus sur les cartes de l'arbre. */
export interface ShownFacts {
  places: boolean
  trades: boolean
}

/** Une ligne d'une carte : « Naissance et décès : Figeac (Lot) ». */
export interface CardFact {
  label: string
  text: string
}

const UNION_LABEL: Record<UnionKind, string> = { mariage: 'Mariage', pacs: 'PACS', union: 'Union', autre: 'Union' }

/** au-delà, une grande famille qui a souvent déménagé remplirait sa carte */
const MAX_CHILD_PLACES = 3

/** « Naissance, mariage et décès » */
function joinLabels(labels: string[]): string {
  const words = labels.map((l, i) => (i === 0 || l === 'PACS' ? l : l.toLowerCase()))
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} et ${words[words.length - 1]}`
}

/**
 * Lieux et métier d'une personne, tels qu'ils sont écrits sur sa fiche. Un même lieu n'est écrit qu'une fois.
 * Il n'y a pas de champ « résidence » : la ligne « Enfants » donne les autres lieux où ses enfants sont nés,
 * et le dit ; l'application n'affirme pas que la personne y habitait.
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
    for (const { text, labels } of places.values()) facts.push({ label: joinLabels(labels), text })

    const others = new Map<string, string>()
    for (const id of childrenSorted(index, p.id)) {
      const place = index.byId.get(id)!.birth_place
      const key = placeKey(place)
      if (key && !places.has(key) && !others.has(key)) others.set(key, place.trim())
    }
    if (others.size) {
      const more = others.size - MAX_CHILD_PLACES
      const text = [...others.values()].slice(0, MAX_CHILD_PLACES).join('\u00a0; ')
      facts.push({ label: 'Enfants', text: more > 0 ? `${text}\u00a0; et ${more} autre${more > 1 ? 's' : ''} lieu${more > 1 ? 'x' : ''}` : text })
    }
  }
  if (show.trades && p.occupation.trim()) facts.push({ label: 'Métier', text: p.occupation.trim() })
  return facts
}
