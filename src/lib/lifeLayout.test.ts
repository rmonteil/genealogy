import { describe, expect, it } from 'vitest'
import { birthYears } from './birthYears'
import { buildIndex } from './family'
import { CARD_H, CARD_W, heightOfNode, type TreeLayout } from './layout'
import { LIFE_YEAR_H, TAIL, computeLifeLayout } from './lifeLayout'
import { lifeEnd } from './lives'
import { person } from './test-helpers'
import type { ParentLink, Person, Union } from './types'

const NOW = 2026
const link = (parent_id: string, child_id: string): ParentLink => ({ tree_id: 't', parent_id, child_id })
const union = (a: string, b: string, date = ''): Union => ({
  id: `${a}-${b}`, tree_id: 't', person1_id: a, person2_id: b, kind: 'mariage', date, place: '', ended: false,
})
const all = { ancestors: Infinity, descendants: Infinity }
const layoutOf = (persons: Person[], parentLinks: ParentLink[], unions: Union[], focus: string, siblings = true) => {
  const index = buildIndex({ persons, parentLinks, unions })
  return computeLifeLayout(index, focus, { ...all, siblings }, birthYears(index), NOW)!
}
const at = (l: TreeLayout, id: string) => l.nodes.find((n) => n.personId === id)!

function expectNoOverlap(l: TreeLayout) {
  const hits: string[] = []
  l.nodes.forEach((a, i) => {
    for (const b of l.nodes.slice(i + 1)) {
      if (Math.abs(a.x - b.x) < CARD_W && a.y < b.y + heightOfNode(b) && b.y < a.y + heightOfNode(a)) hits.push(`${a.personId} / ${b.personId}`)
    }
  })
  expect(hits).toEqual([])
}

describe('lifeEnd', () => {
  const endOf = (p: Person, others: Person[] = [], links: ParentLink[] = [], unions: Union[] = []) => {
    const index = buildIndex({ persons: [p, ...others], parentLinks: links, unions })
    const years = birthYears(index)
    return lifeEnd(index, p.id, years.get(p.id)!, years, NOW)
  }
  it('prend la date de décès, exacte ou non', () => {
    expect(endOf(person('A', 'M', '1800', '3 mai 1870'))).toEqual({ year: 1870, kind: 'known' })
    expect(endOf(person('A', 'M', '1800', 'avant 1850'))).toEqual({ year: 1850, kind: 'approx' })
  })
  it('va jusqu’à aujourd’hui pour une personne vivante, pas pour quelqu’un né il y a plus de cent ans', () => {
    expect(endOf(person('A', 'M', '1950', '', { is_deceased: false }))).toEqual({ year: NOW, kind: 'alive' })
    expect(endOf(person('A', 'M', '1850', '', { is_deceased: false }))).toEqual({ year: 1850, kind: 'atLeast' })
  })
  it('décès inconnu : dernière année prouvée, sans rien inventer', () => {
    const kids = [person('K', 'M', '1840'), person('L', 'M', 'vers 1849')]
    const links = [link('A', 'K'), link('A', 'L')]
    expect(endOf(person('A', 'F', '1810'), kids, links)).toEqual({ year: 1840, kind: 'atLeast' })
    // le père a pu mourir avant la naissance
    expect(endOf(person('A', 'M', '1810'), kids, links)).toEqual({ year: 1839, kind: 'atLeast' })
    expect(endOf(person('A', 'M', '1810'), [person('B', 'F', '1812')], [], [union('A', 'B', '4 juin 1845')])).toEqual({ year: 1845, kind: 'atLeast' })
    expect(endOf(person('A', 'M', '1810'))).toEqual({ year: 1810, kind: 'atLeast' })
  })
})

describe('computeLifeLayout', () => {
  const persons = [
    person('moi', 'M', '1900', '1980'), person('pere', 'M', '1870', '1935'), person('mere', 'F', '1875', '1960'),
    person('gp', 'M', '1840', '1890'), person('gm', 'F', '1845', '1920'), person('gpm', 'M', '1838', '1910'), person('gmm', 'F', '1850', '1901'),
    person('soeur', 'F', '1896', '1899'), person('frere', 'M', '1908', '1990'), person('demi', 'M', '1895', '1950'),
    person('femme', 'F', '1898', '1930'), person('femme2', 'F', '1910', '2000'),
    person('a', 'M', '1922', '1922'), person('b', 'F', '1925', '2010'), person('c', 'M', '1940', '', { is_deceased: false }), person('gendre', 'M', '1919', '1999'),
    person('petit', 'F', '1950', '', { is_deceased: false }),
  ]
  const links = [
    ...['moi', 'soeur', 'frere'].flatMap((k) => [link('pere', k), link('mere', k)]), link('pere', 'demi'),
    link('gp', 'pere'), link('gm', 'pere'), link('gpm', 'mere'), link('gmm', 'mere'),
    ...['a', 'b'].flatMap((k) => [link('moi', k), link('femme', k)]), link('moi', 'c'), link('femme2', 'c'), link('b', 'petit'), link('gendre', 'petit'),
  ]
  const l = layoutOf(persons, links, [union('moi', 'femme'), union('moi', 'femme2'), union('b', 'gendre')], 'moi')

  it('place chacun de sa naissance à son décès, sur la même échelle', () => {
    expect(l.persons).toBe(persons.length)
    for (const p of persons) {
      const n = at(l, p.id)
      const [born, died] = [Number(p.birth_date), p.death_date ? Number(p.death_date) : NOW]
      expect(n.y, p.id).toBe(l.scale!.yOf(born))
      expect(n.y + n.life!.h, p.id).toBe(l.scale!.yOf(died))
      expect(heightOfNode(n), p.id).toBe(Math.max(CARD_H, (died - born) * LIFE_YEAR_H))
    }
    expectNoOverlap(l)
  })
  it('des contemporains ne sont jamais l’un au-dessus de l’autre', () => {
    for (const a of l.nodes) {
      for (const b of l.nodes) {
        if (a === b || a.y > b.y || a.y + a.life!.h <= b.y) continue
        expect(Math.abs(a.x - b.x), `${a.personId} / ${b.personId}`).toBeGreaterThanOrEqual(CARD_W)
      }
    }
  })
  it('garde lisible le nom d’un enfant mort jeune sans allonger sa vie', () => {
    expect(at(l, 'a').life!.h).toBe(0)
    expect(heightOfNode(at(l, 'a'))).toBe(CARD_H)
  })
  it('ajoute une partie estompée quand le décès est inconnu', () => {
    const d = layoutOf([person('E', 'M', '1850', '1900'), person('M', 'F', '1810')], [link('M', 'E')], [], 'E')
    expect(at(d, 'M').life).toEqual({ year: 1850, kind: 'atLeast', h: 40 * LIFE_YEAR_H })
    expect(heightOfNode(at(d, 'M'))).toBe(40 * LIFE_YEAR_H + TAIL)
  })
  it('chaque trait part de l’enfant et touche le parent de son vivant', () => {
    for (const { child_id, parent_id } of links) {
      const e = l.edges.find((x) => x.kind === 'parent' && x.persons.includes(child_id) && x.persons.includes(parent_id))
      if (!e) continue // le trait part de l'autre parent, relié par le trait d'union
      const c = at(l, child_id)
      expect(e.points[0]).toEqual([c.x, c.y])
      const [x, y] = e.dot!
      const touched = l.nodes.filter((n) => n.x + CARD_W / 2 === x && y >= n.y && y <= n.y + heightOfNode(n)).map((n) => n.personId!)
      expect(touched.some((id) => links.some((k) => k.parent_id === id && k.child_id === child_id)), `${parent_id} > ${child_id}`).toBe(true)
    }
  })
  it('repasse un trait par-dessus quelqu’un d’autre, jamais sur son nom ni sur l’autre parent', () => {
    const e = l.edges.find((x) => x.persons.includes('moi') && x.persons.includes('pere'))!
    expect(e.over!.length).toBeGreaterThan(0)
    for (const edge of l.edges) {
      for (const [from, to, y] of edge.over ?? []) {
        const n = l.nodes.find((x) => Math.abs(x.x - (from + to) / 2) < CARD_W / 2 && y > x.y && y < x.y + heightOfNode(x))!
        expect(edge.persons).not.toContain(n.personId)
        expect(y).toBeGreaterThan(n.y + CARD_H)
      }
    }
  })
  it('accepte des dates impossibles et n’a pas d’échelle sans date', () => {
    const d = layoutOf([person('E', 'M', '1900', '1890'), person('P', 'M', '1905', '1950'), person('M', 'F', '1800', '1850')], [link('P', 'E'), link('M', 'E')], [], 'E')
    expect(d.persons).toBe(3)
    expect(at(d, 'E').life!.h).toBe(0)
    expectNoOverlap(d)
    const index = buildIndex({ persons: [person('A', 'M')], parentLinks: [], unions: [] })
    expect(computeLifeLayout(index, 'A', all, birthYears(index))).toBeNull()
  })
})
