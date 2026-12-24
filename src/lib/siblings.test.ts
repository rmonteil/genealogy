/** Frères et sœurs de la personne centrale, dans l'arbre. Famille inventée. */
import { describe, expect, it } from 'vitest'
import { birthYears } from './birthYears'
import { buildIndex, isHalfSibling, siblingGroups, type FamilyIndex } from './family'
import { computeCousins } from './familyLayout'
import { CARD_H, CARD_W, computeLayout, heightOfNode, type TreeLayout } from './layout'
import { person } from './test-helpers'
import { computeTimeLayout } from './timeLayout'
import type { ParentLink, Union } from './types'

const link = (parent_id: string, child_id: string): ParentLink => ({ tree_id: 't', parent_id, child_id })
const union = (a: string, b: string): Union => ({
  id: `${a}-${b}`, tree_id: 't', person1_id: a, person2_id: b, kind: 'mariage', date: '', place: '', ended: false,
})
const both = (id: string) => [link('pere', id), link('mere', id)]

/** Le père a eu un premier mariage, la mère un second ; `moi` est marié et a trois enfants. */
const index = buildIndex({
  persons: [
    person('moi', 'M', '1950'), person('pere', 'M', '1910'), person('mere', 'F', '1925'), person('gp', 'M', '1880'), person('gm', 'F', '1885'),
    person('gpm', 'M', '1898'), person('gmm', 'F', '1900'),
    person('aine', 'F', '1946'), person('second', 'M', '1948'), person('cadette', 'F', '1953'), person('sansdate', 'U'),
    person('ofFather', 'M', '1933'), person('veuve', 'F', '1912'), person('ofMother', 'F', '1962'), person('second_mari', 'M', '1920'),
    person('seul', 'M', '1944'), person('femme', 'F', '1942'),
    person('k1', 'M', '1970'), person('k2', 'F', '1972'), person('k3', 'F', '1975'), person('neveu', 'M', '1975'),
  ],
  parentLinks: [
    ...both('moi'), ...both('aine'), ...both('second'), ...both('cadette'), ...both('sansdate'),
    link('gp', 'pere'), link('gm', 'pere'), link('gpm', 'mere'), link('gmm', 'mere'),
    link('pere', 'ofFather'), link('veuve', 'ofFather'), link('mere', 'ofMother'), link('second_mari', 'ofMother'), link('pere', 'seul'),
    ...['k1', 'k2', 'k3'].flatMap((k) => [link('moi', k), link('femme', k)]), link('aine', 'neveu'),
  ],
  unions: [union('moi', 'femme')],
})
const brothers = ['aine', 'second', 'cadette', 'sansdate', 'ofFather', 'ofMother', 'seul']
const all = { ancestors: Infinity, descendants: Infinity }
const at = (l: TreeLayout, id: string) => l.nodes.find((n) => n.personId === id)!

function check(l: TreeLayout, ix: FamilyIndex) {
  l.nodes.forEach((a, i) => {
    for (const b of l.nodes.slice(i + 1)) {
      const over = Math.abs(a.x - b.x) < CARD_W && a.y < b.y + heightOfNode(b) && b.y < a.y + heightOfNode(a)
      expect(over, `${a.key} / ${b.key}`).toBe(false)
    }
  })
  // chacun est relié à tous ses parents dessinés, d'un trait qui touche les deux cartes
  for (const n of l.nodes.filter((x) => x.key.startsWith('f'))) {
    for (const p of ix.parentsOf.get(n.personId!)!.filter((id) => at(l, id))) {
      const e = l.edges.find((x) => x.persons.includes(n.personId!) && x.persons.includes(p))!
      expect(e.points[0]).toEqual([n.x, n.y])
      expect(e.points[3][1]).toBe(at(l, p).y + heightOfNode(at(l, p)))
      expect(Math.abs(e.points[3][0] - at(l, p).x)).toBeLessThan(CARD_W / 2)
      // et ne traverse aucune carte
      for (const c of l.nodes.filter((x) => x.personId)) {
        for (let i = 1; i < 4; i++) {
          const [[x1, y1], [x2, y2]] = [e.points[i - 1], e.points[i]]
          const hit =
            Math.max(x1, x2) > c.x - CARD_W / 2 && Math.min(x1, x2) < c.x + CARD_W / 2 &&
            Math.max(y1, y2) > c.y && Math.min(y1, y2) < c.y + heightOfNode(c)
          expect(hit, `${n.personId} > ${p} sur ${c.personId}`).toBe(false)
        }
      }
    }
  }
}

describe('frères et sœurs', () => {
  it('distingue les demi-frères, sans l’affirmer quand un parent manque', () => {
    expect(isHalfSibling(index, 'moi', 'aine')).toBe(false)
    expect(isHalfSibling(index, 'moi', 'ofFather')).toBe(true)
    expect(isHalfSibling(index, 'moi', 'seul')).toBe(false)
    expect(isHalfSibling(index, 'moi', 'femme')).toBe(false)
    expect(siblingGroups(index, 'moi')).toEqual({ older: ['aine', 'second'], younger: ['cadette', 'sansdate'], ofFather: ['ofFather', 'seul'], ofMother: ['ofMother'] })
  })

  it('aînés à gauche, cadets à droite du conjoint, demi-frères aux deux bouts', () => {
    const l = computeLayout(index, 'moi', { ...all, placeholders: true, siblings: true })
    const row = l.nodes.filter((n) => n.generation === 0 && n.personId).sort((a, b) => a.x - b.x).map((n) => n.personId)
    expect(row).toEqual(['ofFather', 'seul', 'aine', 'second', 'moi', 'femme', 'cadette', 'sansdate', 'ofMother'])
    expect(new Set(brothers.map((b) => at(l, b).y))).toEqual(new Set([l.focusY]))
    check(l, index)
  })

  it('un demi-frère n’est pas relié au trait commun', () => {
    const l = computeLayout(index, 'moi', { ...all, placeholders: false, siblings: true })
    const bend = (id: string) => new Set(l.edges.filter((e) => e.persons.includes(id) && e.persons.some((p) => p === 'pere' || p === 'mere')).map((e) => e.points[1][1]))
    expect(bend('aine')).toEqual(bend('cadette'))
    expect(bend('ofFather')).not.toEqual(bend('aine'))
    expect(l.edges.filter((e) => e.persons.includes('ofFather'))).toHaveLength(1)
    // même juste au-dessous de son père, son trait ne se confond pas avec celui du père vers les autres
    const near = buildIndex({
      persons: ['p', 'm', 'autre', 'moi', 'demi'].map((id) => person(id, id === 'm' || id === 'autre' ? 'F' : 'M')).concat(['a', 'b', 'c', 'd'].map((id) => person(id, 'U'))),
      parentLinks: [link('p', 'moi'), link('m', 'moi'), link('p', 'demi'), link('autre', 'demi'), link('a', 'p'), link('b', 'p'), link('c', 'm'), link('d', 'm')],
      unions: [],
    })
    const n = computeLayout(near, 'moi', { ...all, placeholders: false, siblings: true })
    expect(at(n, 'demi').x).toBe(at(n, 'p').x)
    const edge = (id: string) => n.edges.find((e) => e.persons.includes(id) && e.persons.includes('p'))!
    expect(edge('demi').points[1][1]).toBeGreaterThan(edge('moi').points[1][1])
  })

  it('selon les dates : chacun à son année, sans toucher personne', () => {
    const l = computeTimeLayout(index, 'moi', { ...all, siblings: true }, birthYears(index))!
    check(l, index)
    expect(at(l, 'aine').y).toBeCloseTo(l.scale!.yOf(1946))
    expect(at(l, 'ofFather').y).toBeCloseTo(l.scale!.yOf(1933))
    expect(l.nodes.filter((n) => n.dating?.kind === 'shifted')).toEqual([])
  })

  it('vus de chaque personne, dans les deux classements', () => {
    const years = birthYears(index)
    for (const id of index.byId.keys()) {
      check(computeLayout(index, id, { ...all, placeholders: true, siblings: true, heightOf: (n) => (n.personId === 'aine' ? 220 : CARD_H) }), index)
      check(computeTimeLayout(index, id, { ...all, siblings: true }, years)!, index)
    }
  })

  it('une fratrie de quinze tient sur une rangée', () => {
    const kids = Array.from({ length: 15 }, (_, i) => person(`e${i}`, i % 2 ? 'F' : 'M', String(1850 + i)))
    const ix = buildIndex({ persons: [person('p', 'M', '1820'), ...kids], parentLinks: kids.map((k) => link('p', k.id)), unions: [] })
    const l = computeLayout(ix, 'e7', { ...all, placeholders: false, siblings: true })
    expect(l.nodes.filter((n) => n.generation === 0).sort((a, b) => a.x - b.x).map((n) => n.personId)).toEqual(kids.map((k) => k.id))
    check(l, ix)
    check(computeTimeLayout(ix, 'e7', { ...all, siblings: true }, birthYears(ix))!, ix)
  })

  it('rien ne change tant qu’on ne les demande pas', () => {
    const l = computeLayout(index, 'moi', { ...all, placeholders: true })
    expect(brothers.some((b) => at(l, b))).toBe(false)
  })

  it('avec les oncles et cousins, seulement si on les demande', () => {
    expect(at(computeCousins(index, 'moi'), 'aine')).toBeUndefined()
    const l = computeCousins(index, 'moi', undefined, true)
    expect(brothers.every((b) => at(l, b))).toBe(true)
    expect(at(l, 'neveu')).toBeUndefined()
  })
})
