import { parseDate } from './dates'
import type { TreeData, UnionKind } from './types'

export type AnniversaryKind = 'naissance' | 'deces' | 'union'

export interface Anniversary {
  key: string
  kind: AnniversaryKind
  /** une personne, ou les deux conjoints pour une union */
  personIds: string[]
  unionKind?: UnionKind
  year: number | null
  month: number
  day: number
  /** 0 = aujourd'hui, 1 = demain… */
  daysAway: number
  /** nombre d'années fêtées ce jour-là (null si l'année est inconnue) */
  years: number | null
}

const DAY = 24 * 60 * 60 * 1000

/** Jours entre `today` et la prochaine fois que tombe le jour/mois donné (29 février : 28 février les autres années). */
function daysUntil(today: Date, month: number, day: number): { days: number; year: number } {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  for (const y of [start.getFullYear(), start.getFullYear() + 1]) {
    let d = new Date(y, month - 1, day)
    if (d.getMonth() !== month - 1) d = new Date(y, month - 1, day - 1) // 29/02 hors année bissextile
    const diff = Math.round((d.getTime() - start.getTime()) / DAY)
    if (diff >= 0) return { days: diff, year: y }
  }
  return { days: 366, year: start.getFullYear() + 1 }
}

/**
 * Naissances, décès et unions dont l'anniversaire tombe aujourd'hui ou dans les `days` jours suivants.
 * Seules les dates précises (jour et mois connus, sans « vers ») comptent.
 */
export function upcomingAnniversaries(data: Pick<TreeData, 'persons' | 'unions'>, today: Date, days = 7): Anniversary[] {
  const result: Anniversary[] = []
  const add = (key: string, kind: AnniversaryKind, personIds: string[], raw: string, unionKind?: UnionKind) => {
    const d = parseDate(raw)
    if (!d.month || !d.day || d.approx) return
    const next = daysUntil(today, d.month, d.day)
    if (next.days > days) return
    result.push({
      key,
      kind,
      personIds,
      unionKind,
      year: d.year,
      month: d.month,
      day: d.day,
      daysAway: next.days,
      years: d.year ? next.year - d.year : null,
    })
  }
  const known = new Set(data.persons.map((p) => p.id))
  for (const p of data.persons) {
    add(`n${p.id}`, 'naissance', [p.id], p.birth_date)
    add(`d${p.id}`, 'deces', [p.id], p.death_date)
  }
  for (const u of data.unions) {
    if (!known.has(u.person1_id) || !known.has(u.person2_id)) continue
    add(`u${u.id}`, 'union', [u.person1_id, u.person2_id], u.date, u.kind)
  }
  const order: Record<AnniversaryKind, number> = { naissance: 0, union: 1, deces: 2 }
  return result.sort((a, b) => a.daysAway - b.daysAway || order[a.kind] - order[b.kind] || (a.year ?? 0) - (b.year ?? 0))
}
