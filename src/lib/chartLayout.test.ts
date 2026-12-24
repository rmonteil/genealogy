import { describe, expect, it } from 'vitest'
import { computeChart, computeFan, computeFullFan, fanBounds, FAN_SPAN, sectorPath } from './chartLayout'
import { buildIndex } from './family'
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
const persons = [person('ME', 'M'), person('P', 'M'), person('M', 'F'), person('GP', 'M'), person('K', 'F', '2019'), person('GK', 'M')]
const parentLinks = [link('P', 'ME'), link('M', 'ME'), link('GP', 'P'), link('ME', 'K'), link('K', 'GK')]
const index = buildIndex({ persons, parentLinks, unions: [] })

describe('éventail', () => {
  it('a une case par ancêtre possible, vide si inconnu', () => {
    const slots = computeFan(index, 'ME', 3)
    expect(slots.map((s) => [s.sosa, s.personId])).toEqual([
      [1, 'ME'], [2, 'P'], [3, 'M'], [4, 'GP'], [5, null], [6, null], [7, null],
    ])
    const gen3 = slots.filter((s) => s.generation === 3)
    expect(gen3[0].start).toBe(-FAN_SPAN / 2)
    expect(gen3[3].end).toBe(FAN_SPAN / 2)
    expect(gen3[1].inner).toBe(slots[1].outer)
  })
  it('dessine des secteurs fermés', () => {
    expect(sectorPath({ start: -60, end: 0, inner: 80, outer: 160 })).toMatch(/^M.* A160,160 0 0 1 .* L.* A80,80 0 0 0 .* Z$/)
  })
})

describe('éventail de toutes les générations', () => {
  // une lignée paternelle de 40 générations, et 6 générations complètes du côté de la mère
  const people = [person('1', 'M')]
  const links: ParentLink[] = []
  const add = (sosa: number, child: number) => {
    people.push(person(String(sosa), sosa % 2 ? 'F' : 'M'))
    links.push(link(String(sosa), String(child)))
  }
  for (let g = 1; g < 40; g++) add(2 ** g, 2 ** (g - 1))
  const mothers = (sosa: number, g: number) => {
    add(sosa, Math.floor(sosa / 2))
    if (g < 7) [sosa * 2, sosa * 2 + 1].forEach((s) => mothers(s, g + 1))
  }
  mothers(3, 2)
  const big = buildIndex({ persons: people, parentLinks: links, unions: [] })
  const { slots, scale } = computeFullFan(big, '1')
  const bySosa = new Map(slots.map((s) => [s.sosa, s]))

  it('montre chaque ancêtre connu une fois, sans case vide', () => {
    expect(slots.map((s) => s.personId).sort()).toEqual(people.map((p) => p.id).sort())
    expect(slots.every((s) => s.personId === String(s.sosa))).toBe(true)
    expect(Math.max(...slots.map((s) => s.generation))).toBe(40)
  })
  it('range chaque ancêtre au-dessus de son enfant, père avant mère', () => {
    for (const s of slots.filter((s) => s.generation > 2)) {
      const child = bySosa.get(Math.floor(s.sosa / 2))!
      expect(s.start).toBeGreaterThanOrEqual(child.start - 1e-6)
      expect(s.end).toBeLessThanOrEqual(child.end + 1e-6)
      expect(s.inner).toBe(child.outer)
      const mother = s.sosa % 2 === 0 && bySosa.get(s.sosa + 1)
      if (mother) expect(s.end).toBeCloseTo(mother.start)
    }
    expect(bySosa.get(2)!.start).toBeCloseTo(-FAN_SPAN / 2)
    expect(bySosa.get(3)!.end).toBeCloseTo(FAN_SPAN / 2)
  })
  it('laisse à chaque case la place d’écrire un nom', () => {
    expect(scale).toBeGreaterThanOrEqual(1)
    for (const s of slots.slice(1)) {
      expect((((s.inner + s.outer) / 2) * (s.end - s.start) * Math.PI) / 180).toBeGreaterThan(37.9)
    }
  })
  it('donne des cases égales quand tout est connu', () => {
    const full = computeFullFan(buildIndex({ persons, parentLinks: parentLinks.slice(0, 3), unions: [] }), 'ME')
    expect(full.slots.map((s) => s.sosa)).toEqual([1, 2, 3, 4])
    expect(full.slots[1].end).toBeCloseTo(0)
  })
  it('ne tourne pas en rond si une personne est son propre ancêtre', () => {
    const loop = buildIndex({ persons, parentLinks: [link('P', 'ME'), link('ME', 'P')], unions: [] })
    expect(computeFullFan(loop, 'ME').slots).toHaveLength(2)
  })
  it('mesure le dessin', () => {
    const b = fanBounds(computeFan(index, 'ME', 3))
    expect(b.left).toBeCloseTo(-b.right)
    expect(b.top).toBeCloseTo(-270)
    expect(b.bottom).toBeCloseTo(135)
  })
})

describe('sablier', () => {
  it('place les ancêtres à gauche et les descendants à droite', () => {
    const chart = computeChart(index, 'ME', { ancestors: 2, descendants: 2 })
    const box = (id: string) => chart.boxes.find((b) => b.personId === id)!
    expect(box('P').x).toBeLessThan(box('ME').x)
    expect(box('GP').x).toBeLessThan(box('P').x)
    expect(box('K').x).toBeGreaterThan(box('ME').x)
    expect(box('P').y).toBeLessThan(box('M').y)
    expect(box('GP').sosa).toBe(4)
    expect(box('GK').aboville).toBe('1.1.1')
    expect(chart.boxes.filter((b) => b.generation === 0)).toHaveLength(1)
  })
  it('signale les générations masquées', () => {
    const chart = computeChart(index, 'ME', { ancestors: 1, descendants: 1 })
    expect(chart.boxes.find((b) => b.personId === 'P')!.moreAncestors).toBe(true)
    expect(chart.boxes.find((b) => b.personId === 'K')!.moreDescendants).toBe(true)
    expect(chart.boxes.some((b) => b.personId === 'GK')).toBe(false)
  })
})
