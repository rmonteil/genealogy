import { parseDate } from './dates'
import type { FamilyIndex } from './family'
import { countTrades } from './occupations'
import type { Person, TreeData } from './types'

export interface Count {
  label: string
  count: number
  /** ce qui est écrit sur les fiches, quand plusieurs formes sont regroupées */
  forms?: Count[]
}

export interface GenerationRow {
  /** 1 = parents, 2 = grands-parents… */
  generation: number
  found: number
  possible: number
}

export interface TreeStats {
  persons: number
  men: number
  women: number
  documents: number
  places: number
  oldestBirth: { person: Person; year: number } | null
  firstNamesM: Count[]
  firstNamesF: Count[]
  occupations: Count[]
  birthPlaces: Count[]
  /** âge moyen au décès, par période de naissance */
  longevity: Array<{ period: string; average: number; count: number }>
  longestLives: Array<{ person: Person; age: number }>
  generations: GenerationRow[]
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const key = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

/** Compte des valeurs en regroupant majuscules et accents ; garde l'écriture la plus fréquente. */
export function topCounts(values: string[], limit = 10): Count[] {
  const groups = new Map<string, Map<string, number>>()
  for (const raw of values) {
    const v = raw.trim().replace(/\s+/g, ' ')
    if (!v) continue
    const k = key(v)
    const spellings = groups.get(k) ?? new Map<string, number>()
    spellings.set(v, (spellings.get(v) ?? 0) + 1)
    groups.set(k, spellings)
  }
  return [...groups.values()]
    .map((sp) => {
      const count = [...sp.values()].reduce((a, b) => a + b, 0)
      const label = [...sp.entries()].sort((a, b) => b[1] - a[1])[0][0]
      return { label: capitalize(label), count }
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'fr'))
    .slice(0, limit)
}

/** Premier prénom usuel : « Jean David » → « Jean », « Jean-Baptiste » reste entier. */
export const firstName = (p: Person) => p.first_names.trim().split(/\s+/)[0] ?? ''

/** « Cardaillac (Lot) », « Cardaillac, 46 » → « Cardaillac ». */
export const town = (place: string) => place.split(/[,(]/)[0].trim()

/** Âge au décès quand les deux années sont connues. */
export function ageAtDeath(p: Person): number | null {
  const b = parseDate(p.birth_date)
  const d = parseDate(p.death_date)
  if (!b.year || !d.year) return null
  let age = d.year - b.year
  if (b.month && d.month && (d.month < b.month || (d.month === b.month && b.day && d.day && d.day < b.day))) age -= 1
  return age >= 0 && age < 120 ? age : null
}

function period(year: number): string {
  if (year < 1800) return 'Avant 1800'
  if (year >= 1950) return 'Après 1950'
  const start = Math.floor(year / 50) * 50
  return `${start} – ${start + 49}`
}

/** Ancêtres trouvés à chaque génération au-dessus de `rootId` (sans doublons). */
export function ancestorsPerGeneration(index: FamilyIndex, rootId: string, max = 12): GenerationRow[] {
  const rows: GenerationRow[] = []
  let current = [rootId]
  const seen = new Set([rootId])
  for (let g = 1; g <= max; g++) {
    const next: string[] = []
    for (const id of current) {
      for (const p of index.parentsOf.get(id) ?? []) {
        if (seen.has(p)) continue
        seen.add(p)
        next.push(p)
      }
    }
    if (!next.length) break
    rows.push({ generation: g, found: next.length, possible: 2 ** g })
    current = next
  }
  return rows
}

export function computeStats(data: TreeData, index: FamilyIndex, rootId: string | null): TreeStats {
  const ps = data.persons
  let oldest: TreeStats['oldestBirth'] = null
  for (const p of ps) {
    const y = parseDate(p.birth_date).year
    if (y && (!oldest || y < oldest.year)) oldest = { person: p, year: y }
  }
  const byPeriod = new Map<string, { sum: number; count: number; first: number }>()
  const lives: Array<{ person: Person; age: number }> = []
  for (const p of ps) {
    const age = ageAtDeath(p)
    if (age === null) continue
    lives.push({ person: p, age })
    const by = parseDate(p.birth_date).year!
    const k = period(by)
    const cur = byPeriod.get(k) ?? { sum: 0, count: 0, first: by }
    byPeriod.set(k, { sum: cur.sum + age, count: cur.count + 1, first: Math.min(cur.first, by) })
  }
  const places = new Set(
    ps.flatMap((p) => [p.birth_place, p.death_place]).concat(data.unions.map((u) => u.place)).map(town).filter(Boolean).map(key),
  )
  return {
    persons: ps.length,
    men: ps.filter((p) => p.sex === 'M').length,
    women: ps.filter((p) => p.sex === 'F').length,
    documents: data.documents.length,
    places: places.size,
    oldestBirth: oldest,
    firstNamesM: topCounts(ps.filter((p) => p.sex === 'M').map(firstName)),
    firstNamesF: topCounts(ps.filter((p) => p.sex === 'F').map(firstName)),
    occupations: countTrades(ps.map((p) => p.occupation)),
    birthPlaces: topCounts(ps.map((p) => town(p.birth_place))),
    longevity: [...byPeriod.entries()]
      .sort((a, b) => a[1].first - b[1].first)
      .map(([k, v]) => ({ period: k, average: Math.round(v.sum / v.count), count: v.count })),
    longestLives: lives.sort((a, b) => b.age - a.age).slice(0, 3),
    generations: rootId ? ancestorsPerGeneration(index, rootId) : [],
  }
}

// ---------- Dates qui reviennent (grille mois × jour) ----------

export type DateEvent = 'naissance' | 'mariage' | 'deces'

export interface DatedEvent {
  event: DateEvent
  month: number
  day: number
  year: number | null
  /** les personnes concernées (deux pour un mariage) */
  personIds: string[]
}

/** Jours de chaque mois dans une année bissextile (le 29 février existe). */
export const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/** Naissances, mariages et décès dont on connaît le jour et le mois (dates approximatives écartées). */
export function datedEvents(data: Pick<TreeData, 'persons' | 'unions'>): DatedEvent[] {
  const out: DatedEvent[] = []
  const add = (event: DateEvent, raw: string, personIds: string[]) => {
    const d = parseDate(raw)
    if (!d.day || !d.month || d.approx || d.day > DAYS_IN_MONTH[d.month - 1]) return
    out.push({ event, month: d.month, day: d.day, year: d.year, personIds })
  }
  for (const p of data.persons) {
    add('naissance', p.birth_date, [p.id])
    add('deces', p.death_date, [p.id])
  }
  for (const u of data.unions) if (u.kind === 'mariage') add('mariage', u.date, [u.person1_id, u.person2_id])
  return out
}

export interface DateGrid {
  /** counts[mois - 1][jour - 1] */
  counts: number[][]
  total: number
  max: number
  /** seuils des 4 niveaux de couleur (quartiles des cases non vides) */
  thresholds: number[]
  months: number[]
}

export function dateGrid(events: DatedEvent[]): DateGrid {
  const counts = DAYS_IN_MONTH.map((n) => Array<number>(n).fill(0))
  const months = Array<number>(12).fill(0)
  for (const e of events) {
    counts[e.month - 1][e.day - 1] += 1
    months[e.month - 1] += 1
  }
  const filled = counts.flat().filter((c) => c > 0).sort((a, b) => a - b)
  const q = (f: number) => filled[Math.min(filled.length - 1, Math.floor(f * filled.length))] ?? 0
  return { counts, total: events.length, max: filled.at(-1) ?? 0, thresholds: [q(0.25), q(0.5), q(0.75)], months }
}

/** Niveau de couleur d'une case : 0 (vide) à 4 (les plus fréquentes). */
export function gridLevel(count: number, thresholds: number[]): number {
  if (count === 0) return 0
  return 1 + thresholds.filter((t) => count > t).length
}
