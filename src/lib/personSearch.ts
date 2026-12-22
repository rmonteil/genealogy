import type { Person } from './types'

const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** Personnes dont le nom, le nom de naissance ou le lieu de naissance contient tous les mots cherchés. */
export function searchPersons(persons: Person[], query: string): Person[] {
  const terms = norm(query).split(/\s+/).filter(Boolean)
  if (!terms.length) return []
  return persons.filter((p) => {
    const hay = norm(`${p.first_names} ${p.last_name} ${p.birth_name} ${p.birth_place}`)
    return terms.every((t) => hay.includes(t))
  })
}
