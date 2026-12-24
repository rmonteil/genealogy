import { childrenSorted, orderedParents, partners, type FamilyIndex } from './family'

/**
 * Numérotation Sosa-Stradonitz : la personne de départ (« de cujus ») porte le 1,
 * le père de la personne n porte 2n et sa mère 2n + 1.
 * Une personne peut porter plusieurs numéros quand deux lignées se rejoignent (implexe).
 */

/** Au-delà, les numéros dépassent ce qu'un nombre JavaScript représente exactement. */
export const SOSA_MAX_GENERATIONS = 50

export interface SosaEntry {
  sosa: number
  /** 1 = de cujus, 2 = parents, 3 = grands-parents… */
  generation: number
  personId: string
}

/** Génération d'un numéro Sosa (1 → 1, 2-3 → 2, 4-7 → 3…). */
export function generationOf(sosa: number): number {
  return Math.floor(Math.log2(sosa)) + 1
}

/** Nom courant d'une génération, vue depuis le de cujus ('' au-delà des arrière-grands-parents). */
export function generationName(generation: number): string {
  switch (generation) {
    case 1:
      return 'Personne de départ'
    case 2:
      return 'Parents'
    case 3:
      return 'Grands-parents'
    case 4:
      return 'Arrière-grands-parents'
    default:
      return ''
  }
}

/** Tous les ancêtres connus, triés par numéro Sosa. */
export function sosaList(index: FamilyIndex, rootId: string, maxGenerations = SOSA_MAX_GENERATIONS): SosaEntry[] {
  if (!index.byId.has(rootId)) return []
  const result: SosaEntry[] = []
  let level: Array<{ sosa: number; personId: string }> = [{ sosa: 1, personId: rootId }]
  for (let gen = 1; level.length && gen <= maxGenerations; gen++) {
    const next: typeof level = []
    for (const { sosa, personId } of level) {
      result.push({ sosa, generation: gen, personId })
      const [father, mother] = orderedParents(index, personId)
      if (father) next.push({ sosa: sosa * 2, personId: father })
      if (mother) next.push({ sosa: sosa * 2 + 1, personId: mother })
    }
    level = next
  }
  return result.sort((a, b) => a.sosa - b.sosa)
}

/** Numéros Sosa de chaque ancêtre (plusieurs s'il y a implexe). */
export function sosaNumbers(index: FamilyIndex, rootId: string, maxGenerations = SOSA_MAX_GENERATIONS): Map<string, number[]> {
  const map = new Map<string, number[]>()
  for (const e of sosaList(index, rootId, maxGenerations)) {
    const arr = map.get(e.personId)
    if (arr) arr.push(e.sosa)
    else map.set(e.personId, [e.sosa])
  }
  return map
}

export interface GenerationStats {
  generation: number
  /** ancêtres connus (une personne présente deux fois compte deux fois) */
  known: number
  /** 2^(génération - 1) */
  possible: number
  /** personnes distinctes de la génération */
  distinct: number
}

/** Taux de complétude de l'ascendance génération par génération. */
export function completeness(entries: SosaEntry[]): GenerationStats[] {
  const byGen = new Map<number, SosaEntry[]>()
  for (const e of entries) byGen.set(e.generation, [...(byGen.get(e.generation) ?? []), e])
  return [...byGen.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([generation, list]) => ({
      generation,
      known: list.length,
      possible: 2 ** (generation - 1),
      distinct: new Set(list.map((e) => e.personId)).size,
    }))
}

/** Personnes qui apparaissent plusieurs fois dans l'ascendance (cousins qui se sont mariés). */
export function implexes(entries: SosaEntry[]): Array<{ personId: string; sosas: number[] }> {
  const map = new Map<string, number[]>()
  for (const e of entries) map.set(e.personId, [...(map.get(e.personId) ?? []), e.sosa])
  return [...map.entries()].filter(([, s]) => s.length > 1).map(([personId, sosas]) => ({ personId, sosas }))
}

/** Côté du père ou de la mère : deuxième bit le plus fort (sans opérateur binaire, limité à 32 générations). */
export function sosaSide(sosa: number): 'father' | 'mother' {
  return Math.floor(sosa / 2 ** (generationOf(sosa) - 2)) === 2 ? 'father' : 'mother'
}

/** Lien d'un numéro Sosa vers le de cujus : 6 → « père de la mère ». */
export function sosaRelation(sosa: number): string {
  if (sosa === 1) return 'personne de départ'
  if (sosa === 2) return 'père'
  if (sosa === 3) return 'mère'
  const gen = generationOf(sosa)
  const parent = sosa % 2 === 0 ? 'père' : 'mère'
  const side = sosaSide(sosa) === 'father' ? 'paternel' : 'maternel'
  if (gen === 3) return `grand-${parent} ${side}${parent === 'mère' ? 'le' : ''}`
  const prefix = 'arrière-'.repeat(gen - 3)
  return `${prefix}grand-${parent} ${side}${parent === 'mère' ? 'le' : ''}`
}

// ---------- Descendance (numérotation d'Aboville) ----------

export interface DescendantEntry {
  /** « 1 », « 1.2 », « 1.2.3 » */
  aboville: string
  /** 1 = la personne de départ, 2 = enfants… */
  generation: number
  personId: string
  /** conjoints et co-parents */
  partnerIds: string[]
  /** parent par lequel la personne descend (absent pour la personne de départ) */
  parentId?: string
}

/** Toute la descendance, dans l'ordre de lecture (profondeur d'abord, enfants par âge). */
export function descendantList(index: FamilyIndex, rootId: string, maxGenerations = 30): DescendantEntry[] {
  if (!index.byId.has(rootId)) return []
  const result: DescendantEntry[] = []
  const seen = new Set<string>()
  const walk = (personId: string, aboville: string, generation: number, parentId?: string) => {
    seen.add(personId)
    result.push({ aboville, generation, personId, partnerIds: partners(index, personId), parentId })
    if (generation >= maxGenerations) return
    let i = 0
    for (const child of childrenSorted(index, personId)) {
      if (seen.has(child)) continue
      i += 1
      walk(child, `${aboville}.${i}`, generation + 1, personId)
    }
  }
  walk(rootId, '1', 1)
  return result
}
