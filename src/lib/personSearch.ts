import type { Person } from './types'

const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** Autres façons d'écrire le nom, d'après la ligne « Autres orthographes : … » des notes. */
export function otherSpellings(p: Person): string {
  return /^Autres orthographes\s*:(.*)$/im.exec(p.notes)?.[1].trim() ?? ''
}

/** Personnes dont le nom (y compris ses autres orthographes), le nom de naissance ou le lieu de naissance contient tous les mots cherchés. */
export function searchPersons(persons: Person[], query: string): Person[] {
  const terms = norm(query).split(/\s+/).filter(Boolean)
  if (!terms.length) return []
  return persons.filter((p) => {
    const hay = norm(`${p.first_names} ${p.last_name} ${p.birth_name} ${p.birth_place} ${otherSpellings(p)}`)
    return terms.every((t) => hay.includes(t))
  })
}
