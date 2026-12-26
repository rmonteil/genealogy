/**
 * Une année de naissance pour chaque personne, pour la placer sur une échelle de temps.
 * Quand la fiche n'a pas de date, l'année est estimée d'après les proches (et toujours signalée comme telle).
 */
import { parseDate } from './dates'
import type { FamilyIndex } from './family'

export interface BirthYear {
  year: number
  /** date écrite sur la fiche, date approximative (« vers », « avant »…), ou aucune date : année estimée */
  kind: 'known' | 'approx' | 'estimated'
}

/** écart habituel entre un parent et son enfant */
const GENERATION = 28
/** âge habituel au mariage */
const MARRIAGE_AGE = 25
/** âge le plus bas retenu pour avoir un enfant, dans les estimations */
const MIN_PARENT_AGE = 16

export function writtenYear(raw: string): BirthYear | null {
  const between = raw.match(/(?:entre|vers)\s.*?(\d{4})\s*(?:et|-|–)\s*.*?(\d{4})/i)
  if (between) return { year: Math.round((+between[1] + +between[2]) / 2), kind: 'approx' }
  const d = parseDate(raw)
  return d.year ? { year: d.year, kind: d.approx ? 'approx' : 'known' } : null
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

/**
 * Années de naissance écrites ou estimées. Une personne n'est absente du résultat que si
 * aucun de ses proches, même lointain, n'a de date.
 */
export function birthYears(index: FamilyIndex): Map<string, BirthYear> {
  const years = new Map<string, BirthYear>()
  const deathOf = (id: string) => {
    const d = parseDate(index.byId.get(id)?.death_date ?? '')
    return d.year ?? Infinity
  }
  for (const [id, p] of index.byId) {
    const y = writtenYear(p.birth_date)
    if (y) years.set(id, y)
  }

  const matesOf = (id: string) => (index.unionsOf.get(id) ?? []).map((u) => (u.person1_id === id ? u.person2_id : u.person1_id))
  const yearsOf = (ids: string[]) => ids.map((id) => years.get(id)?.year).filter((y): y is number => y !== undefined)

  // bornes données par les dates écrites, même à plusieurs générations : au moins MIN_PARENT_AGE ans par génération
  const written = new Map([...years].map(([id, y]) => [id, y.year]))
  const bound = (next: Map<string, string[]>, sign: 1 | -1) => {
    const memo = new Map<string, number>()
    const walk = (id: string): number => {
      const done = memo.get(id)
      if (done !== undefined) return done
      const none = sign * -Infinity
      memo.set(id, none) // des liens qui bouclent ne tournent pas sans fin
      let best = none
      for (const n of next.get(id) ?? []) {
        const y = (written.get(n) ?? walk(n)) + sign * MIN_PARENT_AGE
        best = sign > 0 ? Math.max(best, y) : Math.min(best, y)
      }
      memo.set(id, best)
      return best
    }
    return walk
  }
  const earliest = bound(index.parentsOf, 1)
  const latest = bound(index.childrenOf, -1)

  const estimate = (id: string): number | null => {
    const kids = yearsOf(index.childrenOf.get(id) ?? [])
    const parents = yearsOf(index.parentsOf.get(id) ?? [])
    const weddings = (index.unionsOf.get(id) ?? []).map((u) => parseDate(u.date).year).filter((y): y is number => y !== null)
    const guesses: number[] = []
    if (weddings.length) guesses.push(Math.min(...weddings) - MARRIAGE_AGE)
    else if (kids.length) guesses.push(Math.min(...kids) - GENERATION)
    if (parents.length) guesses.push(mean(parents) + GENERATION)
    if (!guesses.length) guesses.push(...yearsOf(matesOf(id)))
    if (!guesses.length) return null
    let y = mean(guesses)
    // jamais trop près de ses parents, ni surtout de ses enfants, ni après son décès
    if (parents.length) y = Math.max(y, Math.max(...parents) + MIN_PARENT_AGE)
    if (kids.length) y = Math.min(y, Math.min(...kids) - MIN_PARENT_AGE)
    y = Math.min(y, deathOf(id))
    return Math.round(Math.min(Math.max(y, earliest(id)), latest(id)))
  }

  // de proche en proche, à partir des personnes datées : d'abord celles qui ont un proche daté, puis leurs proches…
  let frontier = new Set<string>()
  const around = (id: string) => [...(index.childrenOf.get(id) ?? []), ...(index.parentsOf.get(id) ?? []), ...matesOf(id)]
  const missing = (id: string) => index.byId.has(id) && !years.has(id)
  for (const id of index.byId.keys()) if (missing(id)) frontier.add(id)
  const pass = () => {
    const found: Array<[string, number]> = []
    for (const id of frontier) {
      const y = estimate(id)
      if (y !== null) found.push([id, y])
    }
    // ajoutées ensemble : le résultat ne dépend pas de l'ordre des fiches
    for (const [id, year] of found) years.set(id, { year, kind: 'estimated' })
    frontier = new Set(found.flatMap(([id]) => around(id)).filter(missing))
    return found.length > 0
  }
  while (pass());

  // il reste des familles entières sans naissance ni mariage : partir des décès, puis recommencer
  for (const id of index.byId.keys()) {
    const d = deathOf(id)
    if (missing(id) && d !== Infinity) {
      years.set(id, { year: Math.min(d - 60, latest(id)), kind: 'estimated' })
      frontier = new Set(around(id).filter(missing))
      while (pass());
    }
  }
  return years
}
