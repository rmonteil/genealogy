import { describe, expect, it } from 'vitest'
import { birthYears } from './birthYears'
import { factsOf } from './cardFacts'
import { buildIndex } from './family'
import { CARD_H, CARD_W, computeLayout, heightOfNode, type TreeLayout } from './layout'
import { person } from './test-helpers'
import { computeTimeLayout } from './timeLayout'
import type { Union } from './types'

const link = (parent_id: string, child_id: string) => ({ tree_id: 't', parent_id, child_id })
const union = (a: string, b: string, place: string, kind: Union['kind'] = 'mariage'): Union => ({
  id: `${a}-${b}-${place}`, tree_id: 't', person1_id: a, person2_id: b, kind, date: '', place, ended: false,
})
const both = { places: true, trades: true }
const written = (facts: ReturnType<typeof factsOf>) => facts.map((f) => `${f.label} : ${f.text.replaceAll('\u00a0', ' ')}`)

describe('factsOf', () => {
  const persons = [
    person('A', 'M', '1800', '1870', { birth_place: 'Figeac (Lot)', death_place: 'Figeac  (lot)', occupation: ' Cultivateur ' }),
    person('B', 'F', '1802'),
    person('C', 'M', '1825', '', { birth_place: 'Cardaillac (Lot)' }),
    person('D', 'M', '1827', '', { birth_place: 'Figeac (Lot)' }),
    person('E', 'M', '1829', '', { birth_place: 'Cardaillac (Lot)' }),
  ]
  const index = buildIndex({ persons, parentLinks: ['C', 'D', 'E'].map((c) => link('A', c)), unions: [union('A', 'B', 'Camburat (Lot)')] })

  it('réunit les événements d’un même lieu, et n’écrit que les autres lieux des enfants', () => {
    expect(written(factsOf(index, persons[0], both))).toEqual([
      'Naissance et décès : Figeac (Lot)', 'Mariage : Camburat (Lot)', 'Enfants : Cardaillac (Lot)', 'Métier : Cultivateur',
    ])
  })
  it('garde les deux interrupteurs indépendants, et rien quand rien n’est connu', () => {
    expect(written(factsOf(index, persons[0], { places: false, trades: true }))).toEqual(['Métier : Cultivateur'])
    expect(factsOf(index, persons[0], { places: true, trades: false }).some((f) => f.label === 'Métier')).toBe(false)
    expect(factsOf(buildIndex({ persons, parentLinks: [], unions: [] }), persons[1], both)).toEqual([])
  })
  it('compte les lieux d’enfants en trop au lieu de les écrire', () => {
    const kids = ['K1', 'K2', 'K3', 'K4', 'K5'].map((k, i) => person(k, 'F', String(1800 + i), '', { birth_place: `Lieu ${i}` }))
    const i = buildIndex({ persons: [persons[1], ...kids], parentLinks: kids.map((k) => link('B', k.id)), unions: [] })
    expect(written(factsOf(i, persons[1], both))).toEqual(['Enfants : Lieu 0 ; Lieu 1 ; Lieu 2 ; et 2 autres lieux'])
  })
})

describe('cartes de hauteurs différentes', () => {
  const ps = [
    person('MOI', 'M', '1900'), person('F', 'F', '1902'), person('K', 'M', '1925'), person('P', 'M', '1879'), person('M', 'F', '1880'),
    person('PP', 'M', '1858'), person('PM', 'F', '1859'), person('KK', 'M', '1946'),
  ]
  const index = buildIndex({
    persons: ps,
    parentLinks: [link('P', 'MOI'), link('M', 'MOI'), link('PP', 'P'), link('PM', 'P'), link('MOI', 'K'), link('F', 'K'), link('K', 'KK')],
    unions: [union('MOI', 'F', '')],
  })
  const tall: Record<string, number> = { P: 260, F: 230, PM: 200, K: 250 }
  const opts = { ancestors: 9, descendants: 9, placeholders: false, heightOf: (n: { personId?: string }) => tall[n.personId!] ?? CARD_H }
  const check = (l: TreeLayout) => {
    const at = (id: string) => l.nodes.find((n) => n.personId === id)!
    const box = (n: TreeLayout['nodes'][number]) => [n.x, n.y, n.y + heightOfNode(n)]
    l.nodes.forEach((a, i) => {
      for (const b of l.nodes.slice(i + 1)) {
        const [ax, at0, ab] = box(a)
        const [bx, bt, bb] = box(b)
        expect(Math.abs(ax - bx) < CARD_W && at0 < bb && bt < ab, `${a.personId}/${b.personId}`).toBe(false)
      }
    })
    // le trait touche bien le bas du parent et le haut de l'enfant
    const e = l.edges.find((x) => x.kind === 'parent' && x.persons.includes('MOI') && x.persons.includes('P'))!
    const ys = e.points.map((p) => p[1])
    expect(Math.min(...ys)).toBe(at('P').y + 260)
    expect(Math.max(...ys)).toBe(at('MOI').y)
    expect(l.height).toBeGreaterThan(Math.max(...l.nodes.map((n) => box(n)[2])))
  }
  it('ne se chevauchent pas par générations', () => check(computeLayout(index, 'MOI', opts)))
  it('ne se chevauchent pas par dates, sans signaler à tort un jeune parent', () => {
    const l = computeTimeLayout(index, 'MOI', opts, birthYears(index))!
    check(l)
    expect(l.nodes.filter((n) => n.dating)).toEqual([])
    expect(l.scale!.yOf(1879)).toBeCloseTo(l.nodes.find((n) => n.personId === 'P')!.y)
  })
})
