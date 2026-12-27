import { describe, expect, it } from 'vitest'
import { buildIndex } from './family'
import { dateClause, eclairs, eventClause, g, period, personStory } from './reports'
import type { ParentLink, Person, Sex, Union } from './types'

const T = 't1'
function person(id: string, sex: Sex, extra: Partial<Person> = {}): Person {
  return {
    id, tree_id: T, first_names: id, last_name: 'LEROY', birth_name: '', sex,
    birth_date: '', birth_place: '', death_date: '', death_place: '', is_deceased: false,
    occupation: '', notes: '', photo_document_id: null, wikipedia_url: '', ...extra,
  }
}
const link = (parent_id: string, child_id: string): ParentLink => ({ tree_id: T, parent_id, child_id })
const persons = [
  person('André', 'M', { birth_date: '2 juin 1901', birth_place: 'Briey', death_date: '20/02/1985', death_place: 'Mancieulles', is_deceased: true, occupation: 'électricien' }),
  person('Marcelle', 'F', { last_name: 'LEROY', birth_name: 'DEVAUX', birth_date: '1899', birth_place: 'Serémange' }),
  person('Louis', 'M', { birth_place: 'Chérisey', birth_date: '1861' }),
  person('Ginette', 'F', { birth_date: '2 mai 1933', birth_place: 'Bettainvillers' }),
]
const parentLinks = [link('Louis', 'André'), link('André', 'Ginette'), link('Marcelle', 'Ginette')]
const unions: Union[] = [{ id: 'u1', tree_id: T, person1_id: 'André', person2_id: 'Marcelle', kind: 'mariage', date: '21/02/1925', place: 'Bettainvillers', ended: false }]
const index = buildIndex({ persons, parentLinks, unions })

describe('textes', () => {
  it('accorde selon le sexe', () => {
    expect(g('né', 'née', persons[0])).toBe('né')
    expect(g('né', 'née', persons[1])).toBe('née')
    expect(g('né', 'née', person('x', 'U'))).toBe('né(e)')
  })
  it('écrit les dates comme on les dit', () => {
    expect(dateClause('02/06/1901')).toBe('le 2 juin 1901')
    expect(dateClause('1er mars 1921')).toBe('le 1er mars 1921')
    expect(dateClause('1998')).toBe('en 1998')
    expect(dateClause('vers 1850')).toBe('vers 1850')
    expect(eventClause('', 'Briey')).toBe('à Briey')
  })
  it('raconte une vie', () => {
    const s = personStory(index, index.byId.get('André')!)
    expect(s.birth).toBe('Né le 2 juin 1901 à Briey, fils de Louis LEROY. Électricien.')
    expect(s.unions).toEqual(['Marié le 21 février 1925 à Bettainvillers avec Marcelle DEVAUX.'])
    expect(s.death).toBe('Décédé le 20 février 1985 à Mancieulles.')
    expect(s.children).toEqual(['Ginette LEROY (1933)'])
    expect(s.homes).toBe('')
  })
  it('écrit les lieux de vie', () => {
    const home = (id: string, address: string, date: string) => ({ id, tree_id: T, person_id: 'André', place: 'Briey', address, date, citation_id: null })
    const lived = buildIndex({ persons, parentLinks, unions, residences: [home('1', '', '1931'), home('2', '3 rue Haute', '1926')] })
    expect(personStory(lived, persons[0]).homes).toBe('Lieux de vie : 3 rue Haute, Briey (1926) ; Briey (1931).')
  })
})

describe('éclairs', () => {
  it('regroupe par patronyme de naissance et lieu', () => {
    const rows = eclairs(index, ['André', 'Marcelle', 'Louis', 'Ginette'])
    expect(rows.map((r) => [r.surname, r.place, period(r), r.count])).toEqual([
      ['DEVAUX', 'Serémange', '1899', 1],
      ['DEVAUX', 'Bettainvillers', '1925', 1],
      ['LEROY', 'Chérisey', '1861', 1],
      ['LEROY', 'Briey', '1901', 1],
      ['LEROY', 'Bettainvillers', '1925 – 1933', 2],
      ['LEROY', 'Mancieulles', '1985', 1],
    ])
  })
})
