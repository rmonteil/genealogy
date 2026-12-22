/**
 * Recherche des doublons possibles : deux fiches qui semblent décrire la même personne
 * (même nom à l'orthographe près, mêmes prénoms, dates compatibles…).
 */
import { dateRange, type DateRange } from './checks'
import { perTree } from './perTree'
import type { Person, TreeData } from './types'

/** Forme simplifiée d'un nom : sans accents ni ponctuation, orthographes anciennes rapprochées. */
export function simplifyName(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^(de|du|des|d|le|la|van|von)\s+/g, '')
    .replace(/[^a-z]/g, '')
    .replace(/ph/g, 'f')
    .replace(/th/g, 't')
    .replace(/y/g, 'i')
    .replace(/(ss|ç)/g, 's')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/(ier|iez)$/, 'i')
    .replace(/(e|s|x|t|d|z)$/, '')
}

/** Distance d'édition (Levenshtein), arrêtée dès qu'elle dépasse `max`. */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      best = Math.min(best, cur[j])
    }
    if (best > max) return max + 1
    prev = cur
  }
  return prev[b.length]
}

function similarNames(a: string, b: string): boolean {
  if (!a || !b) return false
  if (a === b) return true
  const len = Math.min(a.length, b.length)
  return len >= 4 && editDistance(a, b, 1) <= 1
}

/** une fiche est comparée à beaucoup d'autres : ses noms simplifiés sont gardés */
const firstNames = perTree((p: Person) =>
  p.first_names
    .split(/[\s,-]+/)
    .map(simplifyName)
    .filter((x) => x.length > 1),
)

const surnames = perTree((p: Person) => [...new Set([p.last_name, p.birth_name].map(simplifyName).filter(Boolean))])

/** Écart (en années) entre deux intervalles de dates ; 0 s'ils se recouvrent. */
function gap(a: DateRange, b: DateRange): number {
  if (a.hi < b.lo) return b.lo - a.hi
  if (b.hi < a.lo) return a.lo - b.hi
  return 0
}

const samePlace = (a: string, b: string) => {
  const x = simplifyName(a.split(/[,(]/)[0])
  return x.length > 2 && x === simplifyName(b.split(/[,(]/)[0])
}

export interface DuplicatePair {
  key: string
  /** a : la fiche la plus complète, à garder de préférence */
  a: string
  b: string
  /** 0 à 100 */
  score: number
  reasons: string[]
}

const filled = (p: Person) =>
  [p.first_names, p.last_name, p.birth_name, p.birth_date, p.birth_place, p.death_date, p.death_place, p.occupation, p.notes].filter((x) => x.trim()).length

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)

export function findDuplicates(data: Pick<TreeData, 'persons' | 'parentLinks' | 'unions'>, minScore = 50): DuplicatePair[] {
  const parents = new Map<string, Set<string>>()
  const children = new Map<string, Set<string>>()
  const add = (m: Map<string, Set<string>>, k: string, v: string) => m.set(k, (m.get(k) ?? new Set()).add(v))
  for (const l of data.parentLinks) {
    add(parents, l.child_id, l.parent_id)
    add(children, l.parent_id, l.child_id)
  }
  const spouses = new Map<string, Set<string>>()
  for (const u of data.unions) {
    add(spouses, u.person1_id, u.person2_id)
    add(spouses, u.person2_id, u.person1_id)
  }
  const linked = (a: string, b: string) =>
    parents.get(a)?.has(b) || parents.get(b)?.has(a) || spouses.get(a)?.has(b)

  // regroupement par début de nom simplifié pour ne pas comparer tout le monde avec tout le monde
  const buckets = new Map<string, Person[]>()
  for (const p of data.persons) {
    for (const s of surnames(p).length ? surnames(p) : ['']) {
      const k = s.slice(0, 2)
      buckets.set(k, [...(buckets.get(k) ?? []), p])
    }
  }

  const seen = new Set<string>()
  const result: DuplicatePair[] = []
  for (const group of buckets.values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const p = group[i]
        const q = group[j]
        const key = pairKey(p.id, q.id)
        if (p.id === q.id || seen.has(key)) continue
        seen.add(key)
        const r = compare(p, q)
        if (!r || linked(p.id, q.id)) continue
        let { score } = r
        const reasons = r.reasons
        // mêmes parents ou mêmes enfants : très parlant
        const pp = parents.get(p.id)
        const qp = parents.get(q.id)
        if (pp && qp && [...pp].some((x) => qp.has(x))) {
          score += 20
          reasons.push('mêmes parents')
        }
        const pc = children.get(p.id)
        const qc = children.get(q.id)
        if (pc && qc && [...pc].some((x) => qc.has(x))) {
          score += 20
          reasons.push('mêmes enfants')
        }
        const ps = spouses.get(p.id)
        const qs = spouses.get(q.id)
        if (ps && qs && [...ps].some((x) => qs.has(x))) {
          score += 15
          reasons.push('même conjoint')
        }
        score = Math.min(100, score)
        if (score < minScore) continue
        const [a, b] = filled(q) > filled(p) ? [q, p] : [p, q]
        result.push({ key, a: a.id, b: b.id, score, reasons })
      }
    }
  }
  return result.sort((x, y) => y.score - x.score)
}

/** Ressemblance de deux fiches prises seules, ou null si elles sont incompatibles. */
function compare(p: Person, q: Person): { score: number; reasons: string[] } | null {
  if (p.sex !== 'U' && q.sex !== 'U' && p.sex !== q.sex) return null
  const reasons: string[] = []
  let score = 0

  const ps = surnames(p)
  const qs = surnames(q)
  const exact = ps.some((x) => qs.includes(x))
  if (exact) {
    score += 30
    reasons.push('même nom')
  } else if (ps.some((x) => qs.some((y) => similarNames(x, y)))) {
    score += 20
    reasons.push('nom presque identique')
  } else return null

  const pf = firstNames(p)
  const qf = firstNames(q)
  if (!pf.length || !qf.length) {
    score += 5
  } else if (pf[0] === qf[0]) {
    score += 30
    reasons.push('même prénom')
  } else if (pf.some((x) => qf.includes(x))) {
    score += 20
    reasons.push('un prénom en commun')
  } else if (pf.some((x) => qf.some((y) => similarNames(x, y)))) {
    score += 15
    reasons.push('prénom presque identique')
  } else return null

  // l'un mort avant la naissance de l'autre : forcément deux personnes
  const [pb, pd, qb, qd] = [p.birth_date, p.death_date, q.birth_date, q.death_date].map(dateRange)
  if ((pd && qb && pd.hi < qb.lo) || (qd && pb && qd.hi < pb.lo)) return null

  for (const [label, x, y] of [
    ['naissance', p.birth_date, q.birth_date],
    ['décès', p.death_date, q.death_date],
  ] as const) {
    const a = dateRange(x)
    const b = dateRange(y)
    if (!a || !b) continue
    const g = gap(a, b)
    if (g === 0) {
      const precise = a.hi - a.lo < 0.01 && b.hi - b.lo < 0.01
      score += precise ? 25 : 15
      reasons.push(precise ? `même date de ${label}` : `${label} à la même époque`)
    } else if (g <= 2) {
      score += 5
    } else if (g > 10) {
      return null
    } else score -= 20
  }
  if (p.birth_place && q.birth_place && samePlace(p.birth_place, q.birth_place)) {
    score += 10
    reasons.push('même lieu de naissance')
  }
  if (p.death_place && q.death_place && samePlace(p.death_place, q.death_place)) {
    score += 10
    reasons.push('même lieu de décès')
  }
  return { score, reasons }
}
