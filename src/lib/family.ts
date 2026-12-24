import type { Person, TreeData, Union } from './types'

/** Index pratique pour naviguer dans la famille. */
export interface FamilyIndex {
  byId: Map<string, Person>
  parentsOf: Map<string, string[]>
  childrenOf: Map<string, string[]>
  unionsOf: Map<string, Union[]>
}

export function buildIndex(data: Pick<TreeData, 'persons' | 'parentLinks' | 'unions'>): FamilyIndex {
  const byId = new Map(data.persons.map((p) => [p.id, p]))
  const parentsOf = new Map<string, string[]>()
  const childrenOf = new Map<string, string[]>()
  const unionsOf = new Map<string, Union[]>()
  const push = <T>(m: Map<string, T[]>, k: string, v: T) => {
    const arr = m.get(k)
    if (arr) arr.push(v)
    else m.set(k, [v])
  }
  for (const l of data.parentLinks) {
    if (!byId.has(l.parent_id) || !byId.has(l.child_id)) continue
    push(parentsOf, l.child_id, l.parent_id)
    push(childrenOf, l.parent_id, l.child_id)
  }
  for (const u of data.unions) {
    push(unionsOf, u.person1_id, u)
    push(unionsOf, u.person2_id, u)
  }
  return { byId, parentsOf, childrenOf, unionsOf }
}

/** Extrait une année d'une date libre (« vers 1850 », « 12/03/1921 »). */
export function yearOf(date: string): number | null {
  const m = date.match(/(\d{4})/)
  return m ? Number(m[1]) : null
}

type Named = Pick<Person, 'first_names' | 'last_name'> & { birth_name?: string }

/**
 * Nom montré partout (arbre, listes, impression) : le nom de naissance, comme en généalogie.
 * Une femme mariée garde ainsi le nom de ses parents ; son nom d'épouse est donné par usageName.
 */
export function familyName(p: Named): string {
  return p.birth_name?.trim() || p.last_name.trim()
}

/** Nom d'épouse (ou d'usage), seulement s'il diffère du nom de naissance. */
export function usageName(p: Named): string {
  const last = p.last_name.trim()
  return last.toUpperCase() === familyName(p).toUpperCase() ? '' : last
}

/** « épouse DUPONT », « nom d'usage DUPONT », ou rien. */
export function usageText(p: Person): string {
  const name = usageName(p)
  return name && `${p.sex === 'F' ? 'épouse' : 'nom d’usage'} ${name}`
}

export function fullName(p: Named | undefined | null): string {
  if (!p) return ''
  const name = [p.first_names, familyName(p)].filter(Boolean).join(' ').trim()
  return name || 'Sans nom'
}

/** « 1921 – 2004 », « né en 1950 », « † 1890 »... */
export function lifeSpan(p: Person): string {
  const b = yearOf(p.birth_date)
  const d = yearOf(p.death_date)
  if (b && d) return `${b} – ${d}`
  if (b) return p.is_deceased ? `${b} – ?` : `${p.sex === 'F' ? 'née' : 'né'} en ${b}`
  if (d) return `† ${d}`
  return p.is_deceased ? 'décédé(e)' : ''
}

function byBirth(index: FamilyIndex) {
  return (a: string, b: string) => {
    const ya = yearOf(index.byId.get(a)?.birth_date ?? '') ?? 99999
    const yb = yearOf(index.byId.get(b)?.birth_date ?? '') ?? 99999
    return ya - yb
  }
}

/** Parents ordonnés [père, mère] quand le sexe est connu ; null si absent. */
export function orderedParents(index: FamilyIndex, id: string): [string | null, string | null] {
  const parents = index.parentsOf.get(id) ?? []
  let father: string | null = null
  let mother: string | null = null
  const unknown: string[] = []
  for (const pid of parents) {
    const s = index.byId.get(pid)?.sex
    if (s === 'M' && !father) father = pid
    else if (s === 'F' && !mother) mother = pid
    else unknown.push(pid)
  }
  for (const pid of unknown) {
    if (!father) father = pid
    else if (!mother) mother = pid
  }
  return [father, mother]
}

export function childrenSorted(index: FamilyIndex, id: string): string[] {
  return [...(index.childrenOf.get(id) ?? [])].sort(byBirth(index))
}

/** Conjoints déclarés + co-parents des enfants. */
export function partners(index: FamilyIndex, id: string): string[] {
  const result: string[] = []
  for (const u of index.unionsOf.get(id) ?? []) {
    const other = u.person1_id === id ? u.person2_id : u.person1_id
    if (index.byId.has(other) && !result.includes(other)) result.push(other)
  }
  for (const c of index.childrenOf.get(id) ?? []) {
    for (const p of index.parentsOf.get(c) ?? []) {
      if (p !== id && !result.includes(p)) result.push(p)
    }
  }
  return result
}

export function siblings(index: FamilyIndex, id: string): string[] {
  const result = new Set<string>()
  for (const p of index.parentsOf.get(id) ?? []) {
    for (const c of index.childrenOf.get(p) ?? []) if (c !== id) result.add(c)
  }
  return [...result].sort(byBirth(index))
}

/** Oncles et tantes (frères et sœurs des parents, et leurs conjoints) et cousins germains. */
export function unclesAndCousins(index: FamilyIndex, id: string): { uncles: string[]; cousins: string[] } {
  const parents = index.parentsOf.get(id) ?? []
  const near = new Set([id, ...parents, ...siblings(index, id)])
  const blood = new Set(parents.flatMap((p) => siblings(index, p)).filter((u) => !near.has(u)))
  const uncles = new Set([...blood].flatMap((u) => [u, ...partners(index, u)]).filter((u) => !near.has(u)))
  const cousins = new Set([...blood].flatMap((u) => index.childrenOf.get(u) ?? []).filter((c) => !near.has(c) && !uncles.has(c)))
  return { uncles: [...uncles], cousins: [...cousins] }
}

export function unionBetween(index: FamilyIndex, a: string, b: string): Union | undefined {
  return (index.unionsOf.get(a) ?? []).find(
    (u) => (u.person1_id === a && u.person2_id === b) || (u.person1_id === b && u.person2_id === a),
  )
}

/** Vrai si `candidate` est un descendant de `id` (évite de créer des boucles). */
export function isDescendant(index: FamilyIndex, id: string, candidate: string): boolean {
  const stack = [...(index.childrenOf.get(id) ?? [])]
  const seen = new Set<string>()
  while (stack.length) {
    const cur = stack.pop()!
    if (cur === candidate) return true
    if (seen.has(cur)) continue
    seen.add(cur)
    stack.push(...(index.childrenOf.get(cur) ?? []))
  }
  return false
}
