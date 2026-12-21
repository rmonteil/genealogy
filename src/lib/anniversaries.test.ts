import { describe, expect, it } from 'vitest'
import { upcomingAnniversaries } from './anniversaries'
import type { Person, Union } from './types'

const person = (id: string, birth_date: string, death_date = ''): Person => ({
  id,
  tree_id: 't',
  first_names: id,
  last_name: 'Test',
  birth_name: '',
  sex: 'M',
  birth_date,
  birth_place: '',
  death_date,
  death_place: '',
  is_deceased: !!death_date,
  occupation: '',
  notes: '',
  photo_document_id: null,
  wikipedia_url: '',
})

describe('upcomingAnniversaries', () => {
  const today = new Date(2026, 11, 21) // 21 décembre 2026
  it('trouve les anniversaires du jour et des jours suivants', () => {
    const persons = [person('a', '21/12/1950'), person('b', '24 décembre 1888', '21/12/1960'), person('c', 'vers 1900'), person('d', '01/01/1930')]
    const unions: Union[] = [{ id: 'u', tree_id: 't', person1_id: 'a', person2_id: 'd', kind: 'mariage', date: '27/12/1976', place: '', ended: false }]
    const list = upcomingAnniversaries({ persons, unions }, today, 7)
    expect(list.map((a) => [a.key, a.daysAway, a.years])).toEqual([
      ['na', 0, 76],
      ['db', 0, 66],
      ['nb', 3, 138],
      ['uu', 6, 50],
    ])
  })
  it('passe au début de l’année suivante', () => {
    const list = upcomingAnniversaries({ persons: [person('d', '01/01/1930')], unions: [] }, today, 14)
    expect(list[0]).toMatchObject({ daysAway: 11, years: 97 })
  })
})
