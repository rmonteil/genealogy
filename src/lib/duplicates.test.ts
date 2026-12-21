import { describe, expect, it } from 'vitest'
import { person } from './test-helpers'
import { findDuplicates, simplifyName } from './duplicates'

describe('simplifyName', () => {
  it('rapproche les orthographes', () => {
    expect(simplifyName('Périer')).toBe(simplifyName('PERIE'))
    expect(simplifyName('de Sanoit')).toBe(simplifyName('Sanoit'))
    expect(simplifyName('Mathieu')).toBe(simplifyName('Matthieu'))
  })
})

describe('findDuplicates', () => {
  it('trouve deux fiches de la même personne', () => {
    const persons = [
      person('a', 'M', '25/07/1888', '', { first_names: 'Jean David', last_name: 'MONTEIL', birth_place: 'Cardaillac' }),
      person('b', 'M', '1888', '', { first_names: 'Jean', last_name: 'Monteil' }),
      person('c', 'M', '1950', '', { first_names: 'Jean', last_name: 'Monteil' }),
      person('d', 'F', '1888', '', { first_names: 'Jeanne', last_name: 'Monteil' }),
      person('e', 'U', '', '', { first_names: 'Élise', last_name: 'Périer' }),
      person('f', 'F', '1902', '', { first_names: 'Elise', last_name: 'Perie' }),
      person('g', 'M', '', '1813', { first_names: 'Jean', last_name: 'Monteil' }),
    ]
    const pairs = findDuplicates({ persons, parentLinks: [], unions: [] })
    expect(pairs.map((p) => [p.a, p.b])).toEqual([
      ['a', 'b'],
      ['f', 'e'],
    ])
    expect(pairs[0].reasons).toContain('même nom')
  })

  it('ignore un parent et son enfant homonymes', () => {
    const persons = [person('a', 'M', '', '', { first_names: 'Jean', last_name: 'Monteil' }), person('b', 'M', '', '', { first_names: 'Jean', last_name: 'Monteil' })]
    expect(findDuplicates({ persons, parentLinks: [{ tree_id: 't', parent_id: 'a', child_id: 'b' }], unions: [] })).toEqual([])
    expect(findDuplicates({ persons, parentLinks: [], unions: [] })).toHaveLength(1)
  })
})
