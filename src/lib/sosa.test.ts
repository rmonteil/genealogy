import { describe, expect, it } from 'vitest'
import { buildIndex } from './family'
import { completeness, descendantList, generationOf, implexes, sosaList, sosaNumbers, sosaRelation, sosaSide } from './sosa'
import type { ParentLink, Person, Sex } from './types'

const T = 't1'
function person(id: string, sex: Sex, birth = ''): Person {
  return {
    id, tree_id: T, first_names: id, last_name: 'Test', birth_name: '', sex,
    birth_date: birth, birth_place: '', death_date: '', death_place: '', is_deceased: false,
    occupation: '', notes: '', photo_document_id: null, wikipedia_url: '',
  }
}
const link = (parent_id: string, child_id: string): ParentLink => ({ tree_id: T, parent_id, child_id })

// ME <- P (père), M (mère) ; P <- GP, GM ; M <- MGM seule
// implexe : X est à la fois père de GM et père de MGM (GM et MGM sont sœurs)
const persons = [
  person('ME', 'M', '1987'), person('P', 'M'), person('M', 'F'), person('GP', 'M'), person('GM', 'F'),
  person('MGM', 'F'), person('X', 'M'), person('K1', 'F', '2019'), person('K2', 'M', '2023'), person('GK', 'F'),
]
const parentLinks = [
  link('P', 'ME'), link('M', 'ME'), link('GP', 'P'), link('GM', 'P'), link('MGM', 'M'),
  link('X', 'GM'), link('X', 'MGM'),
  link('ME', 'K2'), link('ME', 'K1'), link('K1', 'GK'),
]
const index = buildIndex({ persons, parentLinks, unions: [] })

describe('sosa', () => {
  it('numérote père 2n et mère 2n+1', () => {
    const list = sosaList(index, 'ME')
    expect(list.map((e) => [e.sosa, e.personId])).toEqual([
      [1, 'ME'], [2, 'P'], [3, 'M'], [4, 'GP'], [5, 'GM'], [7, 'MGM'], [10, 'X'], [14, 'X'],
    ])
    expect(list.find((e) => e.sosa === 10)!.generation).toBe(4)
  })
  it('repère les implexes', () => {
    expect(sosaNumbers(index, 'ME').get('X')).toEqual([10, 14])
    expect(implexes(sosaList(index, 'ME'))).toEqual([{ personId: 'X', sosas: [10, 14] }])
  })
  it('calcule la complétude par génération', () => {
    expect(completeness(sosaList(index, 'ME'))).toEqual([
      { generation: 1, known: 1, possible: 1, distinct: 1 },
      { generation: 2, known: 2, possible: 2, distinct: 2 },
      { generation: 3, known: 3, possible: 4, distinct: 3 },
      { generation: 4, known: 2, possible: 8, distinct: 1 },
    ])
  })
  it('limite le nombre de générations', () => {
    expect(sosaList(index, 'ME', 2).map((e) => e.sosa)).toEqual([1, 2, 3])
    expect(sosaList(index, 'inconnu')).toEqual([])
  })
  it('nomme les générations et les liens', () => {
    expect(generationOf(1)).toBe(1)
    expect(generationOf(7)).toBe(3)
    expect(generationOf(8)).toBe(4)
    expect(sosaRelation(2)).toBe('père')
    expect(sosaRelation(5)).toBe('grand-mère paternelle')
    expect(sosaRelation(6)).toBe('grand-père maternel')
    expect(sosaRelation(14)).toBe('arrière-grand-père maternel')
    expect(sosaRelation(16)).toBe('arrière-arrière-grand-père paternel')
  })
})

describe('descendance', () => {
  it('numérote à la d’Aboville, enfants par âge', () => {
    expect(descendantList(index, 'ME').map((e) => [e.aboville, e.personId, e.generation])).toEqual([
      ['1', 'ME', 1], ['1.1', 'K1', 2], ['1.1.1', 'GK', 3], ['1.2', 'K2', 2],
    ])
  })
})

describe('côté du père ou de la mère', () => {
  it('reste juste au-delà de 32 générations', () => {
    expect([2, 3, 5, 6].map(sosaSide)).toEqual(['father', 'mother', 'father', 'mother'])
    expect(sosaSide(2 ** 40)).toBe('father')
    expect(sosaSide(2 ** 40 + 2 ** 39)).toBe('mother')
  })
})
