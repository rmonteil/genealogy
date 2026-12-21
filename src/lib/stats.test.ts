import { describe, expect, it } from 'vitest'
import { buildIndex } from './family'
import { ancestorsPerGeneration, ageAtDeath, firstName, topCounts, town } from './stats'
import type { Person } from './types'

const person = (id: string, first = 'Jean', birth = '', death = ''): Person => ({
  id, tree_id: 't', first_names: first, last_name: 'X', birth_name: '', sex: 'M', birth_date: birth, birth_place: '',
  death_date: death, death_place: '', is_deceased: !!death, occupation: '', notes: '', photo_document_id: null, wikipedia_url: '',
})

describe('statistiques', () => {
  it('regroupe les valeurs sans tenir compte des accents ni des majuscules', () => {
    expect(topCounts(['cultivateur', 'Cultivateur', 'Cultivateur', 'ménagère', 'Menagere', ''])).toEqual([
      { label: 'Cultivateur', count: 3 },
      { label: 'Ménagère', count: 2 },
    ])
  })
  it('prénom usuel, commune, âge au décès', () => {
    expect(firstName(person('a', 'Jean David'))).toBe('Jean')
    expect(firstName(person('a', 'Jean-Baptiste Louis'))).toBe('Jean-Baptiste')
    expect(town('Cardaillac (Lot)')).toBe('Cardaillac')
    expect(ageAtDeath(person('a', 'J', '21/12/1888', '12/04/1960'))).toBe(71)
    expect(ageAtDeath(person('a', 'J', '1888'))).toBeNull()
  })
  it('compte les ancêtres par génération', () => {
    const persons = ['me', 'f', 'm', 'gf'].map((id) => person(id))
    const index = buildIndex({
      persons,
      parentLinks: [
        { tree_id: 't', parent_id: 'f', child_id: 'me' },
        { tree_id: 't', parent_id: 'm', child_id: 'me' },
        { tree_id: 't', parent_id: 'gf', child_id: 'f' },
      ],
      unions: [],
    })
    expect(ancestorsPerGeneration(index, 'me')).toEqual([
      { generation: 1, found: 2, possible: 2 },
      { generation: 2, found: 1, possible: 4 },
    ])
  })
})
