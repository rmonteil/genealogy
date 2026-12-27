import { describe, expect, it } from 'vitest'
import { buildIndex } from './family'
import { lifeTimeline } from './timeline'
import type { Person } from './types'

const person = (id: string, sex: 'M' | 'F', birth: string, death = ''): Person => ({
  id, tree_id: 't', first_names: id, last_name: 'X', birth_name: '', sex, birth_date: birth, birth_place: '',
  death_date: death, death_place: '', is_deceased: !!death, occupation: '', notes: '', photo_document_id: null, wikipedia_url: '',
})

describe('lifeTimeline', () => {
  const persons = [person('pere', 'M', '1860', '1920'), person('jean', 'M', '21/12/1888', '1960'), person('fils', 'M', '1910')]
  const index = buildIndex({
    persons,
    parentLinks: [{ tree_id: 't', parent_id: 'pere', child_id: 'jean' }, { tree_id: 't', parent_id: 'jean', child_id: 'fils' }],
    unions: [],
  })
  it('range les événements de la vie et l’histoire', () => {
    const items = lifeTimeline(index, 'jean', [], { history: true })
    const family = items.filter((i) => i.kind !== 'histoire').map((i) => [i.year, i.title, i.age])
    expect(family).toEqual([
      [1888, 'Naissance', null],
      [1910, 'Naissance de son fils fils', 22],
      [1920, 'Décès de son père pere X', 32],
      [1960, 'Décès', 72],
    ])
    const war = items.find((i) => i.title === 'Première Guerre mondiale')!
    expect(war.detail).toContain('mobilisé')
    expect(items.some((i) => i.year < 1863)).toBe(false)
  })
  it('montre les lieux de vie datés', () => {
    const home = (id: string, date: string) => ({ id, tree_id: 't', person_id: 'jean', place: 'Paris', address: '5 rue Blanche', date, citation_id: null })
    const lived = buildIndex({ persons, parentLinks: [], unions: [], residences: [home('1', 'de 1912 à 1920'), home('2', '')] })
    const items = lifeTimeline(lived, 'jean', [], { history: false }).filter((i) => i.kind === 'residence')
    expect(items.map((i) => [i.year, i.title, i.detail])).toEqual([[1912, 'Vit à Paris', '5 rue Blanche']])
  })
  it('sans l’histoire', () => {
    expect(lifeTimeline(index, 'jean', [], { history: false }).every((i) => i.kind !== 'histoire')).toBe(true)
  })
})
