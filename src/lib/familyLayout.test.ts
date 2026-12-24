import { describe, expect, it } from 'vitest'
import { buildIndex, unclesAndCousins } from './family'
import { computeCousins, computeFamily, computeWhole } from './familyLayout'
import { CARD_H, CARD_W, H_GAP, type TreeLayout } from './layout'
import { person } from './test-helpers'
import type { Sex, Union } from './types'

/** « Père+Mère>A,B » : un couple (ou un parent seul) et ses enfants. */
function family(sexes: Record<string, Sex>, couples: string[]) {
  const parentLinks: Array<{ tree_id: string; parent_id: string; child_id: string }> = []
  const unions: Union[] = []
  for (const c of couples) {
    const [parents, kids] = c.split('>')
    const [a, b] = parents.split('+')
    if (b) unions.push({ id: c, tree_id: 't', person1_id: a, person2_id: b, kind: 'mariage', date: '', place: '', ended: false })
    for (const k of kids?.split(',') ?? []) for (const p of parents.split('+')) parentLinks.push({ tree_id: 't', parent_id: p, child_id: k })
  }
  return buildIndex({ persons: Object.entries(sexes).map(([id, s]) => person(id, s)), parentLinks, unions })
}

const ALL = { ancestors: Infinity, descendants: Infinity, collaterals: true, partners: true }
const full = (l: TreeLayout) => l.nodes.filter((n) => !n.repeat).map((n) => n.personId!).sort()
const at = (l: TreeLayout, id: string) => l.nodes.find((n) => n.personId === id && !n.repeat)!

function expectClean(l: TreeLayout) {
  const rows = new Map<number, number[]>()
  for (const n of l.nodes) rows.set(n.y, [...(rows.get(n.y) ?? []), n.x])
  for (const xs of rows.values()) {
    xs.sort((a, b) => a - b)
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(CARD_W + H_GAP - 0.01)
  }
  for (const e of l.edges) {
    const flat = e.points.slice(1).map(([x, y], i) => [y, e.points[i][1], Math.min(x, e.points[i][0]), Math.max(x, e.points[i][0])])
    for (const [y, y0, a, b] of flat) {
      if (y !== y0) continue
      // aucun trait horizontal ne passe derrière la carte de quelqu'un d'autre
      expect(l.nodes.filter((n) => y > n.y && y < n.y + CARD_H && n.x > a && n.x < b)).toEqual([])
    }
  }
  // deux traits de couples différents ne se confondent jamais
  const flat = l.edges
    .filter((e) => e.kind === 'parent')
    .flatMap((e) => e.points.slice(1).map(([x, y], i) => ({ from: e.persons[0], y, y0: e.points[i][1], a: Math.min(x, e.points[i][0]), b: Math.max(x, e.points[i][0]) })))
    .filter((s) => s.y === s.y0 && s.b > s.a)
  for (const p of flat) for (const q of flat) if (p.from !== q.from && p.y === q.y) expect(p.b < q.a || q.b < p.a).toBe(true)
}

const SEXES: Record<string, Sex> = {
  moi: 'M', soeur: 'F', pere: 'M', mere: 'F', oncle: 'M', tante: 'F', cousin: 'M', cousine: 'F',
  gp: 'M', gm: 'F', gp2: 'M', gm2: 'F', demi: 'F', autre: 'F', conjoint: 'F', enfant: 'M', beauPere: 'M', beauFrere: 'M', seul: 'U',
}
const COUPLES = [
  'gp+gm>pere,oncle', 'gp2+gm2>mere,tante', 'pere+mere>moi,soeur', 'pere+autre>demi', 'oncle>cousin,cousine',
  'moi+conjoint>enfant', 'beauPere>conjoint,beauFrere',
]

/** Environ 1 100 personnes : neuf complètes, puis une lignée sur deux s'arrête à chaque fois. */
function tallTree(): [Record<string, Sex>, string[]] {
  const sexes: Record<string, Sex> = { p1: 'F' }
  const couples: string[] = []
  let level = [1]
  for (let up = 1; up < 20; up++) {
    level = level.flatMap((n) => {
      if (up > 8 && ((n * 7) % 11) % 2 < 1) return []
      sexes[`p${2 * n}`] = 'M'
      sexes[`p${2 * n + 1}`] = 'F'
      couples.push(`p${2 * n}+p${2 * n + 1}>p${n}`)
      return [2 * n, 2 * n + 1]
    })
  }
  // et une seule lignée de pères bien plus ancienne
  let top = couples[couples.length - 1].split('+')[0]
  for (let i = 1; i <= 8; i++) {
    sexes[`aieul${i}`] = 'M'
    couples.push(`aieul${i}>${top}`)
    top = `aieul${i}`
  }
  return [sexes, couples]
}

describe('branche entière à imprimer', () => {
  const index = family(SEXES, COUPLES)

  it('ne dessine que les ancêtres quand on le demande', () => {
    const l = computeFamily(index, 'moi', { ancestors: Infinity, descendants: 0, collaterals: false, partners: false }).plain
    expect(full(l)).toEqual(['gm', 'gm2', 'gp', 'gp2', 'mere', 'moi', 'pere'])
    expect(l.generations).toBe(3)
    expect(at(l, 'pere').x).toBeLessThan(at(l, 'mere').x)
    expect(at(l, 'moi').x).toBeCloseTo((at(l, 'pere').x + at(l, 'mere').x) / 2)
    expectClean(l)
  })

  it('ajoute oncles, cousins, demi-sœur et conjoints, sans carte ni trait superposé', () => {
    const l = computeFamily(index, 'moi', ALL).plain
    const outside = ['beauPere', 'beauFrere', 'seul']
    expect(full(l)).toEqual(Object.keys(SEXES).filter((id) => !outside.includes(id)).sort())
    expect(at(l, 'oncle').y).toBe(at(l, 'pere').y)
    expect(at(l, 'cousin').y).toBe(at(l, 'moi').y)
    expect(l.nodes.filter((n) => n.isFocus)).toHaveLength(1)
    expectClean(l)
    // chaque enfant est relié à ses parents, et à eux seuls
    const linked = l.edges.filter((e) => e.kind === 'parent').map((e) => e.persons.join('>'))
    for (const child of ['pere', 'oncle', 'mere', 'tante', 'moi', 'soeur', 'demi', 'cousin', 'enfant']) {
      const parents = linked.filter((x) => x.endsWith(`>${child}`)).map((x) => x.split('>')[0])
      expect(parents, child).toHaveLength(1)
      expect(index.parentsOf.get(child)).toContain(parents[0])
    }
    for (const e of l.edges.filter((e) => e.kind === 'union')) {
      expect(COUPLES.some((c) => c.split('>')[0].split('+').sort().join() === [...e.persons].sort().join())).toBe(true)
    }
  })

  it('relie par en dessous un couple séparé par des cousins', () => {
    // la cousine du père est placée entre lui et la mère
    const index = family(
      { moi: 'M', pere: 'M', mere: 'F', gp: 'M', gm: 'F', gm2: 'F', tante: 'F', c1: 'F', c2: 'F', c3: 'F', agm: 'F', gt: 'F' },
      ['pere+mere>moi', 'gp+gm>pere', 'agm>gm,gt', 'gt>c1,c2,c3', 'gm2>mere,tante'],
    )
    const l = computeFamily(index, 'moi', ALL).plain
    expect(at(l, 'c1').x).toBeGreaterThan(at(l, 'pere').x)
    expect(at(l, 'c1').x).toBeLessThan(at(l, 'mere').x)
    expect(l.edges.some((e) => e.kind === 'union' && e.persons.includes('mere'))).toBe(false)
    expectClean(l)
  })

  it('dessine tout le monde, une seule fois, avec des cartes de rappel', () => {
    const l = computeFamily(index, 'moi', 'tout').plain
    expect(full(l)).toEqual(Object.keys(SEXES).sort())
    expect(l.persons).toBe(Object.keys(SEXES).length)
    // la famille de la conjointe se raccroche à elle
    expect(l.nodes.filter((n) => n.repeat).map((n) => n.personId)).toEqual(['conjoint'])
    expectClean(l)
  })

  it('garde les liens visibles quand des cousins se marient', () => {
    const cousins = family(
      { gp: 'M', gm: 'F', a: 'M', b: 'F', a1: 'M', b1: 'F', x: 'M' },
      ['gp+gm>a,b', 'a>a1', 'b>b1', 'a1+b1>x'],
    )
    const l = computeFamily(cousins, 'x', ALL).plain
    expect(full(l)).toEqual(['a', 'a1', 'b', 'b1', 'gm', 'gp', 'x'])
    expect(l.nodes.filter((n) => n.repeat).map((n) => n.personId).sort()).toEqual(expect.arrayContaining(['gm', 'gp']))
    expectClean(l)
    // vu depuis l'aïeul : le couple de cousins n'a ses enfants dessinés qu'une fois
    const down = computeFamily(cousins, 'gp', ALL).plain
    expect(full(down)).toEqual(['a', 'a1', 'b', 'b1', 'gm', 'gp', 'x'])
    expectClean(down)
  })

  it('coupe un grand arbre en groupes qui se renvoient l’un à l’autre', () => {
    const [sexes, couples] = tallTree()
    const big = family(sexes, couples)
    const { plain, grouped } = computeFamily(big, 'p1', { ancestors: Infinity, descendants: 0, collaterals: false, partners: false })
    expect(plain.titles).toBeUndefined()
    expect(grouped!.width * grouped!.height).toBeLessThan(plain.width * plain.height)
    expect(full(grouped!)).toEqual(Object.keys(sexes).sort())
    expectClean(grouped!)
    const groups = grouped!.titles!.length
    expect(groups).toBeGreaterThan(1)
    // chaque groupe sauf le premier est annoncé une fois, et sa carte de tête dit d'où il vient
    expect(grouped!.nodes.flatMap((n) => n.next ?? []).sort((a, b) => a - b)).toEqual(Array.from({ length: groups - 1 }, (_, i) => i + 2))
    expect(grouped!.nodes.filter((n) => n.repeat).every((n) => n.from! >= 1 && n.from! <= groups)).toBe(true)
    expect(grouped!.nodes.find((n) => n.isFocus)!.personId).toBe('p1')
    expect(computeFamily(big, 'p1', { ancestors: 2, descendants: 0, collaterals: false, partners: false }).grouped).toBeUndefined()
  })

  it('respecte la limite de générations, même coupé en groupes', () => {
    const l = computeFamily(family(...tallTree()), 'p1', { ancestors: 15, descendants: 0, collaterals: false, partners: false })
    expect(full(l.grouped!)).toEqual(full(l.plain))
    expect(l.plain.generations).toBe(16)
    expect(full(l.plain)).not.toContain('aieul8')
  })
})

describe('arbre complet et cousins, à l’écran', () => {
  const index = family(SEXES, COUPLES)
  const view = { width: 1000, height: 600 }

  it('dessine tout le monde une fois, en familles reliées par des renvois', () => {
    const [sexes, couples] = tallTree()
    const l = computeWhole(family(sexes, couples), 'p1', view)
    expect(full(l)).toEqual(Object.keys(sexes).sort())
    expectClean(l)
    // plus proche de la forme de l'écran que d'un ruban
    expect(l.width / l.height).toBeLessThan(5)
    const groups = l.titles!.length
    expect(l.nodes.flatMap((n) => n.next ?? []).sort((a, b) => a - b)).toEqual(Array.from({ length: groups - 1 }, (_, i) => i + 2))
  })

  it('garde un petit arbre d’un seul tenant autant que possible', () => {
    // à part : la famille de la conjointe, et la personne sans aucun lien
    const l = computeWhole(index, 'moi', view)
    expect(l.titles!.map((t) => t.personId)).toEqual(['moi', 'conjoint', 'seul'])
    // et la carte de la conjointe y mène, même si son frère est dessiné avant elle
    expect(l.nodes.find((n) => n.next)).toMatchObject({ personId: 'conjoint', next: 2 })
  })

  it('laisse la place des cartes plus hautes', () => {
    const tall = (id: string) => (id === 'oncle' ? CARD_H + 90 : CARD_H)
    const l = computeCousins(index, 'moi', tall)
    expect(at(l, 'oncle').h).toBe(CARD_H + 90)
    expect(at(l, 'cousin').y).toBeGreaterThan(at(l, 'oncle').y + CARD_H + 90)
    const line = l.edges.find((e) => e.persons.join('>') === 'oncle>cousin')!
    expect(line.points[0][1]).toBe(at(l, 'oncle').y + CARD_H + 90)
  })

  it('ne montre que les oncles, tantes et cousins, avec les parents et grands-parents qui les relient', () => {
    const big = family(
      { ...SEXES, tanteAlliee: 'F', epouseCousin: 'F', petitCousin: 'M', epouseGp: 'F', epouseGp2: 'F', demiOncle: 'M', aieul: 'M', grandOncle: 'M' },
      ['oncle+tanteAlliee>cousin,cousine', ...COUPLES.filter((c) => !c.startsWith('oncle')), 'cousin+epouseCousin>petitCousin', 'gp+epouseGp', 'gp2+epouseGp2>demiOncle', 'aieul>gp,grandOncle'],
    )
    const l = computeCousins(big, 'moi')
    expect(full(l)).toEqual(['cousin', 'cousine', 'demiOncle', 'epouseGp2', 'gm', 'gm2', 'gp', 'gp2', 'mere', 'moi', 'oncle', 'pere', 'tante', 'tanteAlliee'])
    expectClean(l)
    const near = unclesAndCousins(big, 'moi')
    expect(near.uncles.sort()).toEqual(['demiOncle', 'oncle', 'tante', 'tanteAlliee'])
    expect(near.cousins.sort()).toEqual(['cousin', 'cousine'])
    expect(unclesAndCousins(big, 'aieul').uncles).toEqual([])
  })
})
