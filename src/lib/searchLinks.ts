/**
 * Liens de recherche pré-remplis vers les grands sites de généalogie. On ouvre simplement
 * la page dans le navigateur : pas d'accès automatique (interdit par les conditions de
 * Geneanet, réservé aux partenaires chez FamilySearch).
 */
import { familyName } from './family'
import { parseDate } from './dates'
import type { Person } from './types'

export interface SearchLink {
  site: string
  url: string
}

const firstWord = (s: string) => s.trim().split(/\s+/)[0] ?? ''
/** « Cardaillac (46) » ou « Cardaillac, Lot » → « Cardaillac » */
const town = (s: string) => s.split(/[,(]/)[0].trim()

export function searchLinks(p: Person): SearchLink[] {
  const surname = familyName(p)
  if (!surname) return []
  const given = firstWord(p.first_names)
  const birth = parseDate(p.birth_date).year
  const death = parseDate(p.death_date).year
  const place = town(p.birth_place)

  const g = new URLSearchParams({ go: '1', nom: surname })
  if (given) g.set('prenom', given)
  if (place) g.set('place__0__', place)

  const f = new URLSearchParams({ count: '20', 'q.surname': surname })
  if (given) f.set('q.givenName', given)
  if (birth) {
    f.set('q.birthLikeDate.from', String(birth - 2))
    f.set('q.birthLikeDate.to', String(birth + 2))
  }
  if (death) {
    f.set('q.deathLikeDate.from', String(death - 1))
    f.set('q.deathLikeDate.to', String(death + 1))
  }
  if (place) f.set('q.birthLikePlace', place)

  return [
    { site: 'Geneanet', url: `https://www.geneanet.org/fonds/individus/?${g}` },
    { site: 'FamilySearch', url: `https://www.familysearch.org/search/record/results?${f}` },
  ]
}
