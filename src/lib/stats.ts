import { parseDate } from './dates'
import type { FamilyIndex } from './family'
import type { Person, TreeData } from './types'

export interface Count {
  label: string
  count: number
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
    occupations: topCounts(ps.map((p) => p.occupation)),
    birthPlaces: topCounts(ps.map((p) => town(p.birth_place))),
    longevity: [...byPeriod.entries()]
      .sort((a, b) => a[1].first - b[1].first)
      .map(([k, v]) => ({ period: k, average: Math.round(v.sum / v.count), count: v.count })),
    longestLives: lives.sort((a, b) => b.age - a.age).slice(0, 3),
    generations: rootId ? ancestorsPerGeneration(index, rootId) : [],
  }
}
