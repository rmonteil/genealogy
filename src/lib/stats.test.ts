import { describe, expect, it } from 'vitest'
import { buildIndex } from './family'
import { ancestorsPerGeneration, ageAtDeath, dateGrid, datedEvents, firstName, gridLevel, topCounts, town } from './stats'
import type { Person, Union } from './types'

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

describe('dates qui reviennent', () => {
  const persons = [
    person('a', 'Jean', '25 décembre 1850', '3 mars 1920'),
    person('b', 'Marie', '25/12/1860', 'vers 1930'),
    person('c', 'Rose', 'mars 1870', '30 février 1900'),
    person('d', 'Louis', '29 février 1880'),
  ]
  const unions: Union[] = [
    { id: 'u', tree_id: 't', person1_id: 'a', person2_id: 'b', kind: 'mariage', date: '12 mai 1880', place: '', ended: false },
    { id: 'v', tree_id: 't', person1_id: 'c', person2_id: 'd', kind: 'pacs', date: '1 juin 2001', place: '', ended: false },
  ]

  it('garde seulement les jours connus et existants', () => {
    const ev = datedEvents({ persons, unions })
    expect(ev.map((e) => `${e.event} ${e.day}/${e.month}`).sort()).toEqual([
      'deces 3/3',
      'mariage 12/5',
      'naissance 25/12',
      'naissance 25/12',
      'naissance 29/2',
    ])
    expect(ev.find((e) => e.event === 'mariage')?.personIds).toEqual(['a', 'b'])
  })

  it('compte par mois et par jour, avec des niveaux de couleur', () => {
    const g = dateGrid(datedEvents({ persons, unions }))
    expect(g.counts[11][24]).toBe(2)
    expect(g.max).toBe(2)
    expect(g.months[11]).toBe(2)
    expect(g.total).toBe(5)
    expect(gridLevel(0, g.thresholds)).toBe(0)
    expect(gridLevel(1, g.thresholds)).toBeLessThan(gridLevel(2, g.thresholds))
  })
})
