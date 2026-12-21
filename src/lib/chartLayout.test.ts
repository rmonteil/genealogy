import { describe, expect, it } from 'vitest'
import { computeChart, computeFan, FAN_SPAN, sectorPath } from './chartLayout'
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
