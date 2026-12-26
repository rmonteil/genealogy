/**
 * Jusqu'à quand une personne a vécu, pour dessiner sa vie sur une échelle de temps.
 * On ne devine jamais un décès : sans date, la vie s'arrête à la dernière année où un acte la montre vivante.
 */
import { writtenYear, type BirthYear } from './birthYears'
import { parseDate } from './dates'
import type { FamilyIndex } from './family'

export interface LifeEnd {
  year: number
  /**
   * `known` : décès daté ; `approx` : « vers », « avant »… ; `alive` : vivante, sans doute, aujourd'hui ;
   * `atLeast` : décès inconnu, encore vivante cette année-là (mariage, naissance d'un enfant)
   */
  kind: 'known' | 'approx' | 'alive' | 'atLeast'
}

/** au-delà, une personne sans décès connu n'est plus supposée vivante (la règle du reste de l'application) */
const MAX_AGE = 100

export function lifeEnd(index: FamilyIndex, id: string, birth: BirthYear, years: Map<string, BirthYear>, now = new Date().getFullYear()): LifeEnd {
  const p = index.byId.get(id)!
  const died = writtenYear(p.death_date)
  if (died) return { year: Math.max(birth.year, died.year), kind: died.kind === 'known' ? 'known' : 'approx' }
  if (!p.is_deceased && birth.year > now - MAX_AGE) return { year: Math.max(birth.year, now), kind: 'alive' }
  let last = birth.year
  for (const u of index.unionsOf.get(id) ?? []) {
    const d = parseDate(u.date)
    if (d.year && !d.approx) last = Math.max(last, d.year)
  }
  for (const child of index.childrenOf.get(id) ?? []) {
    const born = years.get(child)
    // un père a pu mourir avant la naissance
    if (born?.kind === 'known') last = Math.max(last, p.sex === 'F' ? born.year : born.year - 1)
  }
  return { year: last, kind: 'atLeast' }
}

/** Ce que dit la fin d'une barre, dans l'infobulle de la carte. */
export function lifeEndText({ year, kind }: LifeEnd): string {
  if (kind === 'approx') return `Date de décès approximative : la fin de la barre l’est aussi.`
  if (kind === 'alive') return 'Aucun décès connu : la barre va jusqu’à aujourd’hui.'
  if (kind === 'atLeast') return `Date de décès inconnue : la barre pleine s’arrête en ${year}, dernière année où ses dates la montrent en vie.`
  return ''
}
