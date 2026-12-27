import { formatDate, parseDate } from './dates'
import { childrenSorted, familyName, fullName, orderedParents, partners, unionBetween, usageText, yearOf, type FamilyIndex } from './family'
import type { Person, Union } from './types'

/**
 * Textes des rapports imprimables (livre de famille, fiches individuelles, liste des éclairs),
 * rédigés comme on les écrirait à la main : « né le 2 juin 1901 à Briey, fils de… ».
 */

/** Accord selon le sexe : g('né', 'née', p) ; « né(e) » quand le sexe est inconnu. */
export function g(masc: string, fem: string, p: Person): string {
  if (p.sex === 'M') return masc
  if (p.sex === 'F') return fem
  return fem.startsWith(masc) ? `${masc}(${fem.slice(masc.length)})` : `${masc} ou ${fem}`
}

/** « le 2 juin 1901 », « en 1998 », « en mars 1921 », « vers 1850 » ; '' si vide. */
export function dateClause(raw: string): string {
  const s = raw.trim()
  if (!s) return ''
  const d = parseDate(s)
  if (!d.year || d.approx) return s
  if (d.day) return `le ${formatDate(s)}`
  return `en ${formatDate(s)}`
}

/** « le 2 juin 1901 à Briey » */
export function eventClause(date: string, place: string): string {
  return [dateClause(date), place.trim() && `à ${place.trim()}`].filter(Boolean).join(' ')
}

/** Nom pour un titre : prénoms + nom de naissance, avec le nom d'épouse s'il diffère (« épouse LEROY »). */
export function displayName(p: Person): string {
  const usage = usageText(p)
  return usage ? `${fullName(p)} (${usage})` : fullName(p)
}

/** Patronyme de naissance (pour les éclairs et les index). */
export function patronym(p: Person): string {
  return familyName(p).toUpperCase()
}

function sentence(s: string) {
  const t = s.trim()
  return t ? `${t[0].toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? '' : '.'}` : ''
}

function unionWord(u: Union | undefined, p: Person) {
  if (!u) return g('uni', 'unie', p)
  if (u.kind === 'mariage') return g('marié', 'mariée', p)
  if (u.kind === 'pacs') return g('pacsé', 'pacsée', p)
  return g('uni', 'unie', p)
}

/** « 12 rue Blanche, Paris (de 1896 à 1898) », un par lieu de vie */
export function homes(index: FamilyIndex, id: string): string[] {
  return (index.homesOf.get(id) ?? []).map((r) => `${[r.address, r.place].filter(Boolean).join(', ')}${r.date.trim() ? ` (${formatDate(r.date)})` : ''}`)
}

export interface PersonStory {
  /** naissance, filiation, métier */
  birth: string
  /** une phrase par union */
  unions: string[]
  /** lieux de vie, en une phrase */
  homes: string
  death: string
  /** prénoms des enfants, par âge */
  children: string[]
}

/** Paragraphe biographique d'une personne. */
export function personStory(index: FamilyIndex, p: Person): PersonStory {
  const [fatherId, motherId] = orderedParents(index, p.id)
  const parents = [fatherId, motherId].map((id) => (id ? index.byId.get(id) : undefined)).filter((x): x is Person => !!x)
  const parts: string[] = []
  const born = eventClause(p.birth_date, p.birth_place)
  if (born) parts.push(`${g('né', 'née', p)} ${born}`)
  if (parents.length) parts.push(`${g('fils', 'fille', p)} de ${parents.map(fullName).join(' et de ')}`)
  let birth = parts.join(', ')
  if (p.occupation.trim()) birth = birth ? `${birth}. ${sentence(p.occupation)}` : p.occupation
  const unions = partners(index, p.id).map((pid) => {
    const other = index.byId.get(pid)!
    const u = unionBetween(index, p.id, pid)
    const when = u ? eventClause(u.date, u.place) : ''
    const ended = u?.ended ? ' (séparés ensuite)' : ''
    return sentence(`${unionWord(u, p)}${when ? ` ${when}` : ''} avec ${fullName(other)}${ended}`)
  })
  const died = eventClause(p.death_date, p.death_place)
  const death = died ? sentence(`${g('décédé', 'décédée', p)} ${died}`) : p.is_deceased ? sentence(g('décédé', 'décédée', p)) : ''
  const children = childrenSorted(index, p.id).map((id) => {
    const c = index.byId.get(id)!
    const y = yearOf(c.birth_date)
    return y ? `${fullName(c)} (${y})` : fullName(c)
  })
  const lived = homes(index, p.id)
  return { birth: sentence(birth), unions, homes: lived.length ? `${lived.length > 1 ? 'Lieux de vie' : 'Lieu de vie'} : ${lived.join(' ; ')}.` : '', death, children }
}

// ---------- Liste des éclairs ----------

export interface Eclair {
  surname: string
  place: string
  first: number | null
  last: number | null
  /** nombre d'événements (naissances, mariages, décès) */
  count: number
}

/**
 * « Éclairs » : pour chaque patronyme, les lieux où il apparaît et sur quelle période.
 * On compte les naissances, décès et unions des personnes données.
 */
export function eclairs(index: FamilyIndex, personIds: string[]): Eclair[] {
  const ids = new Set(personIds)
  const map = new Map<string, Eclair>()
  const add = (surname: string, place: string, date: string) => {
    const pl = place.trim()
    if (!surname || !pl) return
    const key = `${surname}\u0000${pl.toLowerCase()}`
    const y = yearOf(date)
    const e = map.get(key) ?? { surname, place: pl, first: null, last: null, count: 0 }
    e.count += 1
    if (y) {
      e.first = e.first === null ? y : Math.min(e.first, y)
      e.last = e.last === null ? y : Math.max(e.last, y)
    }
    map.set(key, e)
  }
  const seenUnions = new Set<string>()
  for (const id of ids) {
    const p = index.byId.get(id)
    if (!p) continue
    const s = patronym(p)
    add(s, p.birth_place, p.birth_date)
    add(s, p.death_place, p.death_date)
    for (const u of index.unionsOf.get(id) ?? []) {
      if (seenUnions.has(`${u.id}:${id}`)) continue
      seenUnions.add(`${u.id}:${id}`)
      add(s, u.place, u.date)
    }
  }
  return [...map.values()].sort(
    (a, b) => a.surname.localeCompare(b.surname, 'fr') || (a.first ?? 9999) - (b.first ?? 9999) || a.place.localeCompare(b.place, 'fr'),
  )
}

/** « 1850 – 1968 », « 1850 », « ? » */
export function period(e: Pick<Eclair, 'first' | 'last'>): string {
  if (e.first === null) return 'date inconnue'
  return e.first === e.last ? String(e.first) : `${e.first} – ${e.last}`
}
