// Lieux de l'arbre pour la carte : naissances, mariages et décès regroupés par lieu.
import { yearOf, type FamilyIndex } from './family'
import type { TreeData } from './types'

export type EventKind = 'naissance' | 'mariage' | 'deces'

export interface PlaceEvent {
  kind: EventKind
  date: string
  /** une personne (naissance, décès) ou les deux conjoints (mariage) */
  personIds: string[]
}

export interface PlaceGroup {
  /** le lieu tel qu'il est écrit (première orthographe rencontrée) */
  name: string
  key: string
  events: PlaceEvent[]
}

export const EVENT_LABEL: Record<EventKind, string> = {
  naissance: 'Naissance',
  mariage: 'Mariage',
  deces: 'Décès',
}

/** Même clé que le cache des lieux côté Rust (src-tauri/src/places.rs). */
export function placeKey(name: string): string {
  return name.split(/\s+/).filter(Boolean).join(' ').toLowerCase()
}

/** Regroupe les événements de l'arbre par lieu, dans l'ordre chronologique. */
export function placeGroups(data: Pick<TreeData, 'persons' | 'unions'>, onlyIds?: Set<string>): PlaceGroup[] {
  const groups = new Map<string, PlaceGroup>()
  const add = (place: string, ev: PlaceEvent) => {
    const key = placeKey(place)
    if (!key) return
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { name: place.trim(), key, events: [] }))
    g.events.push(ev)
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
