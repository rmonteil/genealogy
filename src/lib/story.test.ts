import { describe, expect, it } from 'vitest'
import { buildIndex } from './family'
import { enumerate, lifeStory, when } from './story'
import type { Person } from './types'

const person = (id: string, first: string, sex: 'M' | 'F', birth = '', death = '', extra: Partial<Person> = {}): Person => ({
  id, tree_id: 't', first_names: first, last_name: 'Monteil', birth_name: '', sex, birth_date: birth, birth_place: '',
  death_date: death, death_place: '', is_deceased: !!death, occupation: '', notes: '', photo_document_id: null, wikipedia_url: '',
  ...extra,
})

describe('histoire de vie', () => {
  it('formule les dates', () => {
    expect(when('21/12/1888')).toBe('le 21 décembre 1888')
    expect(when('1888')).toBe('en 1888')
    expect(when('Vers 1850')).toBe('vers 1850')
    expect(enumerate(['A', 'B', 'C'])).toBe('A, B et C')
  })
  it('écrit un récit à partir des données', () => {
    const persons = [
      person('pere', 'Jean', 'M', '1852', '03/11/1919', { occupation: 'Cultivateur' }),
      person('mere', 'Marie', 'F', '1855', '1931'),
      person('jd', 'Jean David', 'M', '21/12/1888', '12/04/1960', { birth_place: 'Cardaillac', death_place: 'Figeac', occupation: 'Cultivateur' }),
      person('frere', 'Antoine', 'M', '1880', '1915'),
      person('epouse', 'Julie', 'F', '1861', '1945', { last_name: 'Tillet' }),
      person('fils', 'Firmin', 'M', '1910'),
    ]
    const link = (parent_id: string, child_id: string) => ({ tree_id: 't', parent_id, child_id })
    const index = buildIndex({
      persons,
      parentLinks: [link('pere', 'jd'), link('mere', 'jd'), link('pere', 'frere'), link('mere', 'frere'), link('jd', 'fils'), link('epouse', 'fils')],
      unions: [{ id: 'u', tree_id: 't', person1_id: 'jd', person2_id: 'epouse', kind: 'mariage', date: '15/06/1909', place: 'Cardaillac', ended: false }],
    })
    const text = lifeStory(index, 'jd', []).flatMap((s) => s.paragraphs).join('\n')
    expect(text).toContain('Jean David Monteil naît le 21 décembre 1888 à Cardaillac, fils de Jean Monteil, cultivateur, et de Marie Monteil.')
    expect(text).toContain('Il est le dernier d’une fratrie de deux enfants.')
    expect(text).toContain('Le 15 juin 1909 à Cardaillac, il épouse Julie Tillet. Il a alors 20 ans.')
    expect(text).toContain('Ensemble, ils ont un enfant : Firmin (1910).')
    expect(text).toContain('1914-1918, Première Guerre mondiale : il a 26 ans. Il a l’âge d’être mobilisé.')
    expect(text).toContain('Il perd son père le 3 novembre 1919, à 30 ans.')
    expect(text).toContain('Il meurt le 12 avril 1960 à Figeac, à l’âge de 71 ans.')
  })
  it('dit où la personne a vécu, dans l’ordre', () => {
    const home = (id: string, place: string, address: string, date: string) => ({ id, tree_id: 't', person_id: 'a', place, address, date, citation_id: null })
    const index = buildIndex({
      persons: [person('a', 'Alice', 'F', '1869')], parentLinks: [], unions: [],
      residences: [home('1', 'Nice', '', ''), home('2', 'Paris', '5 rue Blanche', '1911'), home('3', 'Paris', '', 'de 1890 à 1900'), home('4', 'Paris', '5 rue Blanche', '1912')],
    })
    expect(lifeStory(index, 'a', []).find((s) => s.title === 'Où elle a vécu')!.paragraphs).toEqual([
      'De 1890 à 1900, elle habite à Paris.', 'En 1911 et en 1912, elle habite 5 rue Blanche, à Paris.', 'Elle habite à Nice.',
    ])
  })
})
