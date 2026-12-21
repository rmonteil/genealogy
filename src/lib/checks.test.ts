import { describe, expect, it } from 'vitest'
import { checkTree, dateRange } from './checks'
import { person } from './test-helpers'

const link = (parent_id: string, child_id: string) => ({ tree_id: 't', parent_id, child_id })
const today = new Date(2026, 11, 21)
const kinds = (issues: { key: string }[]) => issues.map((i) => i.key.split(':')[0]).sort()

describe('dateRange', () => {
  it('transforme une date libre en intervalle', () => {
    expect(dateRange('1921')).toEqual({ lo: 1921, hi: 1922 })
    expect(dateRange('vers 1850')).toEqual({ lo: 1845, hi: 1856 })
    expect(dateRange('avant 1900')?.lo).toBe(-Infinity)
    expect(dateRange('après 1900')?.hi).toBe(Infinity)
    expect(dateRange('entre 1850 et 1860')).toEqual({ lo: 1850, hi: 1861 })
    expect(dateRange('12/03/1921')!.hi - dateRange('12/03/1921')!.lo).toBeLessThan(0.01)
    expect(dateRange('')).toBeNull()
    expect(dateRange('inconnue')).toBeNull()
  })
})

describe('checkTree', () => {
  it('ne signale rien pour une famille ordinaire', () => {
    const persons = [person('pere', 'M', '1900', '1970'), person('mere', 'F', '05/02/1902', '1980'), person('enfant', 'F', '1925')]
    const issues = checkTree({ persons, parentLinks: [link('pere', 'enfant'), link('mere', 'enfant')], unions: [] }, today)
    expect(issues).toEqual([])
  })

  it('repère les dates impossibles ou improbables', () => {
    const persons = [
      person('a', 'M', '1900', '1890'),
      person('b', 'F', '1800', '1925'),
      person('c', 'M', '1880', '', { is_deceased: false }),
      person('d', 'M', '2030', '', { is_deceased: false }),
      person('e', 'F', 'le jour de Noël'),
    ]
    expect(kinds(checkTree({ persons, parentLinks: [], unions: [] }, today))).toEqual([
      'date-illisible-n',
      'deces-avant-naissance',
      'naissance-future',
      'toujours-vivant',
      'trop-vieux',
    ])
  })

  it('ne crie pas au loup quand les dates sont vagues', () => {
    const persons = [person('a', 'M', 'vers 1900', '1897')]
    expect(checkTree({ persons, parentLinks: [], unions: [] }, today)).toEqual([])
  })

  it('vérifie l’âge des parents et les décès', () => {
    const persons = [
      person('mere', 'F', '1900', '1930'),
      person('pere', 'M', '1850', '03/02/1920'),
      person('enfant', 'M', '1910'),
      person('tard', 'F', '1935'),
      person('posthume', 'M', '15/06/1920'),
    ]
    const parentLinks = [link('mere', 'enfant'), link('pere', 'tard'), link('mere', 'tard'), link('pere', 'posthume')]
    expect(kinds(checkTree({ persons, parentLinks, unions: [] }, today))).toEqual([
      'ne-apres-deces-parent',
      'ne-apres-deces-parent',
      'parent-age',
      'parent-jeune',
    ])
  })

  it('repère un enfant né avant son parent, trop de parents et les boucles', () => {
    const persons = [person('a', 'M', '1900'), person('b', 'M', '1880'), person('c', 'F'), person('d', 'M')]
    const parentLinks = [link('a', 'b'), link('c', 'd'), link('d', 'c')]
    expect(kinds(checkTree({ persons, parentLinks, unions: [] }, today))).toEqual(['boucle', 'ne-avant-parent'])
    const many = [person('x', 'M'), person('p1', 'M'), person('p2', 'M'), person('p3', 'F')]
    expect(kinds(checkTree({ persons: many, parentLinks: [link('p1', 'x'), link('p2', 'x'), link('p3', 'x')], unions: [] }, today))).toEqual([
      'deux-peres',
      'trop-de-parents',
    ])
  })

  it('vérifie les dates d’union', () => {
    const persons = [person('a', 'M', '1900', '1940'), person('b', 'F', '1920')]
    const unions = [{ id: 'u', tree_id: 't', person1_id: 'a', person2_id: 'b', kind: 'mariage' as const, date: '1925', place: '', ended: false }]
    expect(kinds(checkTree({ persons, parentLinks: [], unions }, today))).toEqual(['union-jeune'])
    unions[0].date = '1950'
    expect(kinds(checkTree({ persons, parentLinks: [], unions }, today))).toEqual(['union-apres-deces'])
  })
})
