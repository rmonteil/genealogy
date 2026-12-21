import { describe, expect, it } from 'vitest'
import { birthYears } from './birthYears'
import { buildIndex } from './family'
import { CARD_H, CARD_W, type TreeLayout } from './layout'
import { person } from './test-helpers'
import { YEAR_H, computeTimeLayout, tickStep, ticks } from './timeLayout'
import type { ParentLink, Person, Union } from './types'

const link = (parent_id: string, child_id: string): ParentLink => ({ tree_id: 't', parent_id, child_id })
const union = (a: string, b: string, date = ''): Union => ({
  id: `${a}-${b}`, tree_id: 't', person1_id: a, person2_id: b, kind: 'mariage', date, place: '', ended: false,
})
const all = { ancestors: Infinity, descendants: Infinity }
const layoutOf = (persons: Person[], parentLinks: ParentLink[], unions: Union[], focus: string) => {
  const index = buildIndex({ persons, parentLinks, unions })
  return computeTimeLayout(index, focus, all, birthYears(index))!
}
const at = (l: TreeLayout, id: string) => l.nodes.find((n) => n.personId === id)!

function expectNoOverlap(l: TreeLayout) {
  const hits: string[] = []
  l.nodes.forEach((a, i) => {
    for (const b of l.nodes.slice(i + 1)) {
      if (Math.abs(a.x - b.x) < CARD_W && Math.abs(a.y - b.y) < CARD_H) hits.push(`${a.personId} / ${b.personId}`)
    }
  })
  expect(hits).toEqual([])
}

describe('birthYears', () => {
  const years = (persons: Person[], links: ParentLink[] = [], unions: Union[] = []) =>
    birthYears(buildIndex({ persons, parentLinks: links, unions }))

  it('distingue date connue, approximative et estimée', () => {
    const y = years([person('A', 'M', '3 mars 1850'), person('B', 'F', 'vers 1852'), person('C', 'M')], [link('A', 'C'), link('B', 'C')])
    expect(y.get('A')).toEqual({ year: 1850, kind: 'known' })
    expect(y.get('B')).toEqual({ year: 1852, kind: 'approx' })
    expect(y.get('C')).toEqual({ year: 1879, kind: 'estimated' })
  })
  it('prend le milieu d’un intervalle', () => {
    expect(years([person('A', 'M', 'entre 1700 et 1710')]).get('A')).toEqual({ year: 1705, kind: 'approx' })
  })
  it('remonte de proche en proche et n’estime rien après le décès', () => {
    const y = years([person('A', 'M', '1900'), person('B', 'M'), person('C', 'M', '', '1810')], [link('B', 'A'), link('C', 'B')])
    expect(y.get('B')!.year).toBe(1872)
    expect(y.get('C')!.year).toBeLessThanOrEqual(1810)
  })
  it('laisse leur place aux dates écrites à plusieurs générations de là', () => {
    // deux générations sans date entre 1800 et 1850 : l'aïeul daté ne doit pas être décalé
    const ps = [person('A', 'M', '1800'), person('B', 'M'), person('C', 'M'), person('D', 'M', '1850')]
    const l = layoutOf(ps, [link('A', 'B'), link('B', 'C'), link('C', 'D')], [], 'D')
    expect(at(l, 'A').dating).toBeUndefined()
    expectNoOverlap(l)
  })
  it('se rabat sur les décès, et ne dit rien sans aucune date', () => {
    expect(years([person('A', 'M', '', '1800')]).get('A')).toEqual({ year: 1740, kind: 'estimated' })
    expect(years([person('A', 'M')]).size).toBe(0)
  })
})

describe('computeTimeLayout', () => {
  // la branche du père a plus de générations, celle de la mère remonte plus loin dans le temps
  const persons = [
    person('MOI', 'M', '1950'), person('P', 'M', '1930'), person('M', 'F', '1910'),
    person('PP', 'M', '1910'), person('PPP', 'M', '1890'), person('MP', 'M', '1860'),
  ]
  const links = [link('P', 'MOI'), link('M', 'MOI'), link('PP', 'P'), link('PPP', 'PP'), link('MP', 'M')]
  const l = layoutOf(persons, links, [], 'MOI')

  it('met le plus ancien le plus haut, même s’il est à moins de générations', () => {
    expect([...l.nodes].sort((a, b) => a.y - b.y)[0].personId).toBe('MP')
    expect(at(l, 'M').y).toBe(at(l, 'PP').y)
  })
  it('garde la même échelle partout', () => {
    expect(at(l, 'MOI').y - at(l, 'MP').y).toBe(90 * YEAR_H)
    for (const [id, y] of [['MOI', 1950], ['MP', 1860]] as const) {
      expect(l.scale!.yOf(y)).toBe(at(l, id).y)
      expect(l.scale!.yearAt(at(l, id).y)).toBe(y)
    }
    expectNoOverlap(l)
  })
  it('sépare les cartes quand conjoints et enfants ont des âges très différents', () => {
    const ps = [
      person('A', 'M', '1800'), person('F1', 'F', '1802'), person('F2', 'F', '1828'),
      person('E1', 'M', '1822'), person('E2', 'F', '1826'), person('E3', 'M', '1850'),
      person('G', 'M', '1801'), person('PA', 'M', '1770'), person('MA', 'F', '1779'), person('X', 'M', '1845'), person('Y', 'F', '1849'),
    ]
    const ls = [
      link('PA', 'A'), link('MA', 'A'), link('A', 'E1'), link('F1', 'E1'), link('A', 'E2'), link('F1', 'E2'),
      link('A', 'E3'), link('F2', 'E3'), link('E2', 'X'), link('G', 'X'), link('E2', 'Y'), link('G', 'Y'),
    ]
    const d = layoutOf(ps, ls, [union('A', 'F1'), union('A', 'F2'), union('E2', 'G')], 'A')
    expect(d.persons).toBe(ps.length)
    expectNoOverlap(d)
    expect(d.nodes.every((n) => !n.dating)).toBe(true)
  })
  it('signale les places estimées et les dates impossibles', () => {
    const d = layoutOf([person('E', 'M', '1900'), person('P', 'M', '1899'), person('M', 'F')], [link('P', 'E'), link('M', 'E')], [], 'E')
    expect(at(d, 'P').dating).toEqual({ kind: 'shifted', year: 1899 })
    expect(at(d, 'M').dating?.kind).toBe('estimated')
    expectNoOverlap(d)
  })
  it('ne chevauche rien et reste rapide sur un grand arbre', () => {
    let seed = 7
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const ps: Person[] = []
    const ls: ParentLink[] = []
    const us: Union[] = []
    const up = (id: string, year: number, g: number) => {
      ps.push(person(id, id.endsWith('p') ? 'M' : 'F', rnd() < 0.15 && g ? '' : String(year)))
      if (g === 10) return
      for (const s of ['p', 'm']) {
        if (g > 1 && rnd() < 0.25) continue
        up(id + s, year - 18 - Math.floor(rnd() * 28), g + 1)
        ls.push(link(id + s, id))
      }
    }
    up('r', 1980, 0)
    const down = (id: string, year: number, g: number) => {
      if (g === 4) return
      for (let u = 0; u < (rnd() < 0.3 ? 2 : 1); u++) {
        const c = `${id}c${u}`
        const mate = year - 15 + Math.floor(rnd() * 30)
        ps.push(person(c, 'F', String(mate)))
        us.push(union(id, c))
        for (let k = 0; k < 3; k++) {
          const kid = `${c}k${k}`
          const born = Math.max(year, mate) + 17 + Math.floor(rnd() * 25)
          ps.push(person(kid, 'M', rnd() < 0.15 ? '' : String(born)))
          ls.push(link(id, kid), link(c, kid))
          down(kid, born, g + 1)
        }
      }
    }
    down('r', 1980, 0)
    const t = performance.now()
    const d = layoutOf(ps, ls, us, 'r')
    expect(performance.now() - t).toBeLessThan(1500)
    expect(d.persons).toBe(ps.length)
    expect(ps.length).toBeGreaterThan(500)
    expectNoOverlap(d)
  })
  it('n’a pas d’échelle quand personne n’est daté', () => {
    const index = buildIndex({ persons: [person('A', 'M')], parentLinks: [], unions: [] })
    expect(computeTimeLayout(index, 'A', all, birthYears(index))).toBeNull()
  })
})

describe('axe', () => {
  it('espace les années selon le zoom et s’arrête à aujourd’hui', () => {
    expect(tickStep(10)).toBe(10)
    expect(tickStep(1)).toBe(100)
    expect(ticks(1786, 1835, 10)).toEqual([1790, 1800, 1810, 1820, 1830])
    expect(ticks(1995, 2050, 10, 2026)).toEqual([1995 + 5, 2010, 2020])
  })
})
