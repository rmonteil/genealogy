/**
 * Contrôles de cohérence de l'arbre : dates impossibles ou improbables, liens qui bouclent…
 *
 * Les dates sont libres et souvent approximatives. Chaque date devient donc un intervalle
 * (« 1921 » couvre toute l'année, « vers 1850 » va de 1845 à 1855, « avant 1900 » n'a pas de début).
 * Un problème n'est signalé que s'il est certain sur tout l'intervalle : pas de fausse alerte
 * parce qu'une date est vague.
 */
import { fullName } from './family'
import { parseDate } from './dates'
import type { Person, TreeData } from './types'

/** Intervalle en années décimales (1921.5 ≈ début juillet 1921). */
export interface DateRange {
  lo: number
  hi: number
}

const strip = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Marge autour d'une date « vers » / « environ ». */
const VERS = 5

export function dateRange(raw: string): DateRange | null {
  const s = strip(raw.trim())
  if (!s) return null
  // entre 1850 et 1860
  const between = s.match(/entre\s+.*?(\d{4}).*?\bet\b.*?(\d{4})/)
  if (between) {
    const a = +between[1]
    const b = +between[2]
    return { lo: Math.min(a, b), hi: Math.max(a, b) + 1 }
  }
  const d = parseDate(raw)
  if (!d.year) return null
  let lo: number
  let hi: number
  if (d.month && d.day) {
    lo = d.year + (d.month - 1) / 12 + (d.day - 1) / 365
    hi = lo + 1 / 365
  } else if (d.month) {
    lo = d.year + (d.month - 1) / 12
    hi = lo + 1 / 12
  } else {
    lo = d.year
    hi = d.year + 1
  }
  if (/\b(avant|av)\b/.test(s)) return { lo: -Infinity, hi }
  if (/\b(apres|ap)\b/.test(s)) return { lo, hi: Infinity }
  if (d.approx) return { lo: lo - VERS, hi: hi + VERS }
  return { lo, hi }
}

/** Âge (en années) au moment de `event` pour quelqu'un né pendant `birth`, au plus juste. */
const minAge = (birth: DateRange, event: DateRange) => event.lo - birth.hi
const maxAge = (birth: DateRange, event: DateRange) => event.hi - birth.lo

export type Severity = 'erreur' | 'attention'

export interface Issue {
  /** identifiant stable, pour pouvoir masquer une alerte vérifiée */
  key: string
  severity: Severity
  /** personnes concernées ; la première est celle dont on ouvre la fiche */
  personIds: string[]
  title: string
  detail: string
}

/** Seuils retenus (années). */
export const LIMITS = {
  motherMin: 12,
  motherMax: 55,
  fatherMin: 14,
  fatherMax: 80,
  spouseMin: 14,
  lifeMax: 110,
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`
const years = (x: number) => plural(Math.floor(x), 'an')
const ne = (p: Person) => (p.sex === 'F' ? 'née' : 'né')
const decede = (p: Person) => (p.sex === 'F' ? 'décédée' : 'décédé')

export function checkTree(data: Pick<TreeData, 'persons' | 'parentLinks' | 'unions'>, today = new Date()): Issue[] {
  const issues: Issue[] = []
  const byId = new Map(data.persons.map((p) => [p.id, p]))
  const birth = new Map<string, DateRange | null>()
  const death = new Map<string, DateRange | null>()
  for (const p of data.persons) {
    birth.set(p.id, dateRange(p.birth_date))
    death.set(p.id, dateRange(p.death_date))
  }
  const now = today.getFullYear() + today.getMonth() / 12 + (today.getDate() - 1) / 365
  const add = (i: Issue) => issues.push(i)

  // ---------- Chaque personne ----------
  for (const p of data.persons) {
    const b = birth.get(p.id)
    const d = death.get(p.id)
    const name = fullName(p)
    if (p.birth_date.trim() && !b) {
      add({ key: `date-illisible-n:${p.id}`, severity: 'attention', personIds: [p.id], title: `Date de naissance illisible pour ${name}`, detail: `« ${p.birth_date} » ne contient pas d’année. Écrivez par exemple « 12/03/1921 » ou « vers 1850 ».` })
    }
    if (p.death_date.trim() && !d) {
      add({ key: `date-illisible-d:${p.id}`, severity: 'attention', personIds: [p.id], title: `Date de décès illisible pour ${name}`, detail: `« ${p.death_date} » ne contient pas d’année. Écrivez par exemple « 12/03/1921 » ou « vers 1850 ».` })
    }
    if (b && b.lo > now) {
      add({ key: `naissance-future:${p.id}`, severity: 'erreur', personIds: [p.id], title: `${name} : naissance dans le futur`, detail: `Date de naissance : ${p.birth_date}.` })
    }
    if (d && d.lo > now) {
      add({ key: `deces-futur:${p.id}`, severity: 'erreur', personIds: [p.id], title: `${name} : décès dans le futur`, detail: `Date de décès : ${p.death_date}.` })
    }
    if (b && d && d.hi <= b.lo) {
      add({ key: `deces-avant-naissance:${p.id}`, severity: 'erreur', personIds: [p.id], title: `${name} : décès avant la naissance`, detail: `${ne(p)} ${p.birth_date}, ${decede(p)} ${p.death_date}.` })
    } else if (b && d && minAge(b, d) > LIMITS.lifeMax) {
      add({ key: `trop-vieux:${p.id}`, severity: 'attention', personIds: [p.id], title: `${name} : plus de ${LIMITS.lifeMax} ans au décès`, detail: `${ne(p)} ${p.birth_date}, ${decede(p)} ${p.death_date}, soit au moins ${years(minAge(b, d))}.` })
    }
    if (b && !d && !p.is_deceased && now - b.hi > LIMITS.lifeMax) {
      add({ key: `toujours-vivant:${p.id}`, severity: 'attention', personIds: [p.id], title: `${name} est indiqué${p.sex === 'F' ? 'e' : ''} vivant${p.sex === 'F' ? 'e' : ''}`, detail: `${ne(p)} ${p.birth_date}, il faudrait avoir plus de ${LIMITS.lifeMax} ans. Il manque sans doute le décès.` })
    }
  }

  // ---------- Parents et enfants ----------
  const parentsOf = new Map<string, string[]>()
  for (const l of data.parentLinks) {
    if (!byId.has(l.parent_id) || !byId.has(l.child_id)) continue
    parentsOf.set(l.child_id, [...(parentsOf.get(l.child_id) ?? []), l.parent_id])
  }
  for (const [childId, parents] of parentsOf) {
    const c = byId.get(childId)!
    const cb = birth.get(childId)
    const cname = fullName(c)
    if (parents.length > 2) {
      add({ key: `trop-de-parents:${childId}`, severity: 'erreur', personIds: [childId, ...parents], title: `${cname} a ${parents.length} parents`, detail: `Parents enregistrés : ${parents.map((id) => fullName(byId.get(id))).join(', ')}. Il y a peut-être un doublon ou un lien en trop.` })
    }
    for (const sex of ['M', 'F'] as const) {
      const same = parents.filter((id) => byId.get(id)!.sex === sex)
      if (same.length > 1) {
        add({ key: `deux-${sex === 'M' ? 'peres' : 'meres'}:${childId}`, severity: 'attention', personIds: [childId, ...same], title: `${cname} a deux ${sex === 'M' ? 'pères' : 'mères'}`, detail: `${same.map((id) => fullName(byId.get(id))).join(' et ')}. Si c’est la même personne, fusionnez les deux fiches.` })
      }
    }
    for (const pid of parents) {
      const p = byId.get(pid)!
      const pb = birth.get(pid)
      const pd = death.get(pid)
      const pname = fullName(p)
      const role = p.sex === 'F' ? 'sa mère' : p.sex === 'M' ? 'son père' : 'son parent'
      const pair = [childId, pid]
      if (!cb) continue
      if (pb && cb.hi <= pb.lo) {
        add({ key: `ne-avant-parent:${childId}:${pid}`, severity: 'erreur', personIds: pair, title: `${cname} est ${ne(c)} avant ${role}`, detail: `${cname} : ${c.birth_date}. ${pname} : ${p.birth_date}.` })
        continue
      }
      if (pb) {
        const lo = p.sex === 'F' ? LIMITS.motherMin : LIMITS.fatherMin
        const hi = p.sex === 'F' ? LIMITS.motherMax : LIMITS.fatherMax
        if (maxAge(pb, cb) < lo) {
          add({ key: `parent-jeune:${childId}:${pid}`, severity: 'attention', personIds: pair, title: `${pname} n’avait pas ${lo} ans à la naissance de ${cname}`, detail: `${pname} : ${p.birth_date}. ${cname} : ${c.birth_date}. Âge du parent : ${years(Math.max(0, maxAge(pb, cb)))} au plus.` })
        } else if (minAge(pb, cb) > hi) {
          add({ key: `parent-age:${childId}:${pid}`, severity: 'attention', personIds: pair, title: `${pname} avait plus de ${hi} ans à la naissance de ${cname}`, detail: `${pname} : ${p.birth_date}. ${cname} : ${c.birth_date}. Âge du parent : au moins ${years(minAge(pb, cb))}.` })
        }
      }
      // une mère ne peut pas accoucher après sa mort ; un père peut mourir pendant la grossesse (9 mois)
      const margin = p.sex === 'F' ? 0 : 0.75
      if (pd && cb.lo >= pd.hi + margin) {
        add({ key: `ne-apres-deces-parent:${childId}:${pid}`, severity: 'erreur', personIds: pair, title: `${cname} est ${ne(c)} après le décès de ${role}`, detail: `${pname} ${decede(p)} ${p.death_date}. ${cname} ${ne(c)} ${c.birth_date}.` })
      }
    }
  }

  // ---------- Boucles : quelqu'un qui serait son propre ancêtre ----------
  const color = new Map<string, 1 | 2>()
  const inCycle = new Set<string>()
  const visit = (id: string, path: string[]) => {
    color.set(id, 1)
    for (const par of parentsOf.get(id) ?? []) {
      const c = color.get(par)
      if (c === 1) {
        const start = path.indexOf(par)
        const cycle = start >= 0 ? path.slice(start) : [par]
        if (!cycle.some((x) => inCycle.has(x))) {
          cycle.forEach((x) => inCycle.add(x))
          add({ key: `boucle:${[...cycle].sort().join(',')}`, severity: 'erreur', personIds: cycle, title: `${fullName(byId.get(par))} est son propre ancêtre`, detail: `Les liens de parenté forment une boucle : ${cycle.map((x) => fullName(byId.get(x))).join(' → ')}.` })
        }
      } else if (!c) visit(par, [...path, par])
    }
    color.set(id, 2)
  }
  for (const p of data.persons) if (!color.get(p.id)) visit(p.id, [p.id])

  // ---------- Unions ----------
  for (const u of data.unions) {
    const a = byId.get(u.person1_id)
    const b = byId.get(u.person2_id)
    if (!a || !b) continue
    const ud = dateRange(u.date)
    if (!ud) continue
    const what = u.kind === 'mariage' ? 'Mariage' : u.kind === 'pacs' ? 'PACS' : 'Union'
    const couple = `${fullName(a)} et ${fullName(b)}`
    for (const p of [a, b]) {
      const pb = birth.get(p.id)
      const pd = death.get(p.id)
      if (pb && ud.hi <= pb.lo) {
        add({ key: `union-avant-naissance:${u.id}:${p.id}`, severity: 'erreur', personIds: [p.id, p === a ? b.id : a.id], title: `${what} de ${couple} avant la naissance de ${fullName(p)}`, detail: `${what} : ${u.date}. ${fullName(p)} ${ne(p)} ${p.birth_date}.` })
      } else if (pb && maxAge(pb, ud) < LIMITS.spouseMin) {
        add({ key: `union-jeune:${u.id}:${p.id}`, severity: 'attention', personIds: [p.id, p === a ? b.id : a.id], title: `${fullName(p)} avait moins de ${LIMITS.spouseMin} ans à son ${what.toLowerCase()}`, detail: `${what} : ${u.date}. ${fullName(p)} ${ne(p)} ${p.birth_date}.` })
      }
      if (pd && ud.lo >= pd.hi) {
        add({ key: `union-apres-deces:${u.id}:${p.id}`, severity: 'erreur', personIds: [p.id, p === a ? b.id : a.id], title: `${what} de ${couple} après le décès de ${fullName(p)}`, detail: `${what} : ${u.date}. ${fullName(p)} ${decede(p)} ${p.death_date}.` })
      }
    }
  }

  const order: Record<Severity, number> = { erreur: 0, attention: 1 }
  return issues.sort((x, y) => order[x.severity] - order[y.severity])
}
