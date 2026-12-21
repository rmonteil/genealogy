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
