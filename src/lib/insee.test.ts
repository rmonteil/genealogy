import { describe, expect, it } from 'vitest'
import { looksLike, proposeChanges, queryFor, valuesFor, worthSearching, type InseeDeath } from './insee'
import type { Person } from './types'

const base: Person = {
  id: 'p',
  tree_id: 't',
  first_names: 'Jean David',
  last_name: 'Monteil',
  birth_name: '',
  sex: 'M',
  birth_date: '1910',
  birth_place: 'Cardaillac',
  death_date: '',
  death_place: '',
  is_deceased: false,
  occupation: '',
  notes: 'Cultivateur.',
  photo_document_id: null,
  wikipedia_url: '',
}

const acte: InseeDeath = {
  id: 'abc',
  first_names: 'Jean David',
  last_name: 'MONTEIL',
  sex: 'M',
  birth_date: '25/02/1910',
  birth_place: 'Cardaillac (46)',
  death_date: '17/07/1981',
  death_place: 'Figeac (46)',
  age: 71,
  url: 'https://deces.matchid.io/id/abc',
  score: 0.9,
}

describe('fichier des décès INSEE', () => {
  it('pré-remplit la recherche avec la fiche', () => {
    expect(queryFor({ ...base, birth_name: 'Monteil-Bis' })).toEqual({
      last_name: 'Monteil-Bis',
      first_names: 'Jean David',
      sex: 'M',
      birth_year: 1910,
      birth_place: 'Cardaillac',
      fuzzy: true,
    })
  })

  it('ne propose la recherche que si le décès a pu avoir lieu depuis 1970', () => {
    expect(worthSearching({ ...base, death_date: '1965' })).toBe(false)
    expect(worthSearching({ ...base, death_date: '1975' })).toBe(true)
    expect(worthSearching({ ...base, birth_date: '1820' })).toBe(false)
    expect(worthSearching({ ...base, birth_date: '' })).toBe(true)
    expect(worthSearching({ ...base, birth_date: '2010' }, 2026)).toBe(false)
  })

  it('propose de compléter une fiche, sans écraser d’office', () => {
    const c = proposeChanges(base, acte)
    const by = Object.fromEntries(c.map((x) => [x.field, x]))
    // 1910 → 25/02/1910 : plus précis et compatible
    expect(by.birth_date).toMatchObject({ before: '1910', after: '25/02/1910', suggested: true })
    // lieu déjà saisi et compatible : on n'y touche pas
    expect(by.birth_place).toBeUndefined()
    expect(by.death_date).toMatchObject({ after: '17/07/1981', suggested: true })
    expect(by.death_place).toMatchObject({ after: 'Figeac (46)', suggested: true })
    expect(by.is_deceased.suggested).toBe(true)
    expect(by.notes.after).toContain(acte.url)

    // date contradictoire : proposée mais pas cochée
    const other = proposeChanges({ ...base, birth_date: '3 mars 1910', birth_place: 'Lyon' }, acte)
    const o = Object.fromEntries(other.map((x) => [x.field, x]))
    expect(o.birth_date.suggested).toBe(false)
    expect(o.birth_place.suggested).toBe(false)
  })

  it('ne repropose rien quand la fiche est déjà à jour', () => {
    const done = { ...base, birth_date: '25 février 1910', death_date: '17/07/1981', death_place: 'Figeac', is_deceased: true, notes: acte.url }
    expect(proposeChanges(done, acte)).toEqual([])
  })

  it('calcule les valeurs à enregistrer', () => {
    const c = proposeChanges(base, acte).filter((x) => x.field !== 'is_deceased')
    const v = valuesFor(base, c)
    expect(v.is_deceased).toBe(true)
    expect(v.notes).toMatch(/^Cultivateur\.\n\nSource : fichier des décès/)
    expect(v.death_place).toBe('Figeac (46)')
  })

  it('repère les résultats qui ressemblent à la personne', () => {
    expect(looksLike(base, acte)).toBe(true)
    expect(looksLike(base, { ...acte, first_names: 'Pierre' })).toBe(false)
    expect(looksLike(base, { ...acte, birth_date: '01/01/1912' })).toBe(false)
  })
})
