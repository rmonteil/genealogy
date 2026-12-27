// Lieux de l'arbre pour la carte : naissances, mariages, lieux de vie et décès regroupés par lieu.
import { yearOf, type FamilyIndex } from './family'
import type { TreeData } from './types'

export type EventKind = 'naissance' | 'mariage' | 'residence' | 'deces'

export interface PlaceEvent {
  kind: EventKind
  date: string
  /** une personne (naissance, décès) ou les deux conjoints (mariage) */
  personIds: string[]
  /** lieu de vie : l'adresse, si on la connaît (la carte ne montre que la commune) */
  address?: string
}

export interface PlaceGroup {
  /** le lieu tel qu'il est écrit (l'orthographe la plus fréquente dans l'arbre) */
  name: string
  key: string
  events: PlaceEvent[]
}

export const EVENT_LABEL: Record<EventKind, string> = {
  naissance: 'Naissance',
  mariage: 'Mariage',
  residence: 'Lieu de vie',
  deces: 'Décès',
}

/** Même clé que le cache des lieux côté Rust (src-tauri/src/places.rs). */
/** « Meurthe-et-Moselle » et « Meurthe et Moselle », « l’Isle » et « l'Isle » donnent la même clé. */
export function placeKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[-_\u2010-\u2015]/g, ' ')
    .replace(/[\u2018\u2019\u02bc`´]/g, "'")
    .split(/\s+/)
    .filter(Boolean)
    .join(' ')
}

/** Regroupe les événements de l'arbre par lieu, dans l'ordre chronologique. */
export function placeGroups(data: Pick<TreeData, 'persons' | 'unions' | 'residences'>, onlyIds?: Set<string>): PlaceGroup[] {
  const groups = new Map<string, PlaceGroup>()
  // orthographes rencontrées pour chaque lieu, avec leur nombre
  const spellings = new Map<string, Map<string, number>>()
  const add = (place: string, ev: PlaceEvent) => {
    const key = placeKey(place)
    if (!key) return
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { name: place.trim(), key, events: [] }))
    g.events.push(ev)
    const name = place.trim().split(/\s+/).join(' ')
    const seen = spellings.get(key) ?? new Map<string, number>()
    seen.set(name, (seen.get(name) ?? 0) + 1)
    spellings.set(key, seen)
  }
  for (const p of data.persons) {
    if (onlyIds && !onlyIds.has(p.id)) continue
    add(p.birth_place, { kind: 'naissance', date: p.birth_date, personIds: [p.id] })
    add(p.death_place, { kind: 'deces', date: p.death_date, personIds: [p.id] })
  }
  for (const u of data.unions) {
    if (onlyIds && !onlyIds.has(u.person1_id) && !onlyIds.has(u.person2_id)) continue
    add(u.place, { kind: 'mariage', date: u.date, personIds: [u.person1_id, u.person2_id] })
  }
  for (const r of data.residences ?? []) {
    if (onlyIds && !onlyIds.has(r.person_id)) continue
    add(r.place, { kind: 'residence', date: r.date, personIds: [r.person_id], address: r.address })
  }
  for (const g of groups.values()) {
    // à égalité, la première orthographe rencontrée reste
    let best = 0
    for (const [name, n] of spellings.get(g.key)!) if (n > best) [g.name, best] = [name, n]
  }
  for (const g of groups.values()) g.events.sort((a, b) => (yearOf(a.date) ?? 99999) - (yearOf(b.date) ?? 99999))
  return [...groups.values()].sort((a, b) => b.events.length - a.events.length || a.name.localeCompare(b.name, 'fr'))
}

/** Une personne et tous ses ancêtres connus. */
export function ancestorsOf(index: FamilyIndex, id: string): Set<string> {
  const seen = new Set<string>()
  const stack = [id]
  while (stack.length) {
    const cur = stack.pop()!
    if (seen.has(cur)) continue
    seen.add(cur)
    stack.push(...(index.parentsOf.get(cur) ?? []))
  }
  return seen
}

/** Première et dernière année des événements d'un lieu (« 1852 – 1921 »). */
export function yearsOf(events: PlaceEvent[]): string {
  const ys = events.map((e) => yearOf(e.date)).filter((y): y is number => y !== null)
  if (!ys.length) return ''
  const min = Math.min(...ys)
  const max = Math.max(...ys)
  return min === max ? String(min) : `${min} – ${max}`
}
