import type { Citation, CitationEvent, Person, Union } from './types'

/**
 * Niveau de preuve d'un fait (naissance, mariage, décès), d'après les sources citées.
 *
 * Inspiré du Genealogical Proof Standard et des principes de la Coalition for Responsible
 * AI in Genealogy (voir docs/RECHERCHE.md) : un acte original vaut mieux qu'un relevé, un
 * relevé mieux qu'un arbre en ligne, et une lecture faite par une IA ne compte comme
 * « vu sur l'acte » qu'une fois relue par une personne.
 */
export type ProofLevel = 'acte' | 'releve' | 'a-verifier' | 'sans-source'

export const PROOF_LEVELS: Record<ProofLevel, { label: string; help: string }> = {
  acte: { label: 'Vu sur l’acte', help: 'Une personne a lu l’acte original (ou sa photo).' },
  releve: { label: 'D’après un relevé', help: 'Une copie, un relevé ou un index : fiable, mais pas l’acte lui-même.' },
  'a-verifier': { label: 'À vérifier', help: 'Un arbre en ligne, un souvenir, une supposition, ou une lecture par l’IA pas encore relue.' },
  'sans-source': { label: 'Sans source', help: 'Aucune source citée pour ce fait.' },
}

const ORDER: ProofLevel[] = ['acte', 'releve', 'a-verifier', 'sans-source']

export type Fact = 'naissance' | 'mariage' | 'deces'
export const FACT_LABELS: Record<Fact, string> = { naissance: 'Naissance', mariage: 'Mariage', deces: 'Décès' }

/** Événements des citations qui renseignent chaque fait. */
const EVENTS_OF: Record<Fact, CitationEvent[]> = {
  naissance: ['naissance', 'bapteme'],
  mariage: ['mariage'],
  deces: ['deces', 'inhumation'],
}

/** Ce que vaut une citation, seule. */
export function citationLevel(c: Pick<Citation, 'quality' | 'ai_reading'>): ProofLevel {
  if (c.ai_reading === 'a-verifier') return 'a-verifier'
  if (c.quality === 'original') return 'acte'
  if (c.quality === 'copie') return 'releve'
  return 'a-verifier'
}

/** La meilleure des citations ; « sans source » s'il n'y en a pas. */
export function bestLevel(citations: Array<Pick<Citation, 'quality' | 'ai_reading'>>): ProofLevel {
  return citations.map(citationLevel).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0] ?? 'sans-source'
}

/** Les faits connus d'une personne et leur niveau de preuve. */
export function personProof(person: Person, citations: Citation[], unions: Union[]): Array<{ fact: Fact; level: ProofLevel }> {
  const mine = citations.filter((c) => c.person_id === person.id)
  const known: Record<Fact, boolean> = {
    naissance: Boolean(person.birth_date.trim() || person.birth_place.trim()),
    mariage: unions.some((u) => (u.person1_id === person.id || u.person2_id === person.id) && u.kind === 'mariage' && Boolean(u.date.trim() || u.place.trim())),
    deces: Boolean(person.death_date.trim() || person.death_place.trim()),
  }
  return (Object.keys(EVENTS_OF) as Fact[])
    .filter((f) => known[f] || mine.some((c) => EVENTS_OF[f].includes(c.event)))
    .map((fact) => ({ fact, level: bestLevel(mine.filter((c) => EVENTS_OF[fact].includes(c.event))) }))
}

/**
 * Personne « probable » : rattachée à l'arbre d'après un arbre en ligne, un témoignage ou une
 * déduction, sans acte ni relevé qui la confirme encore.
 *
 * - Le statut écrit dans les notes (« Statut : probable », « Statut : prouvé… ») l'emporte :
 *   c'est la conclusion de la personne qui fait la recherche.
 * - Sinon, une personne dont toutes les sources citées sont des arbres, des témoignages ou des
 *   suppositions est probable. Sans aucune source, on ne dit rien (ni probable, ni prouvée).
 */
export function isProbable(person: Pick<Person, 'notes'>, citations: Array<Pick<Citation, 'quality'>>): boolean {
  const status = person.notes.match(/^\s*statut\s*:\s*(.+)$/im)?.[1].toLowerCase()
  if (status) {
    if (/prouv/.test(status)) return false
    if (/probable/.test(status)) return true
  }
  return citations.length > 0 && citations.every((c) => c.quality === 'indirect' || c.quality === 'supposition')
}

/** Identifiants des personnes probables de l'arbre. */
export function probableIds(persons: Array<Pick<Person, 'id' | 'notes'>>, citations: Array<Pick<Citation, 'person_id' | 'quality'>>): Set<string> {
  const byPerson = new Map<string, Array<Pick<Citation, 'quality'>>>()
  for (const c of citations) byPerson.set(c.person_id, [...(byPerson.get(c.person_id) ?? []), c])
  return new Set(persons.filter((p) => isProbable(p, byPerson.get(p.id) ?? [])).map((p) => p.id))
}

export const PROBABLE_HELP =
  'Probable : trouvé dans un arbre en ligne, un souvenir ou une déduction, pas encore confirmé par un acte.'
