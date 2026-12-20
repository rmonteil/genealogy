import { describe, expect, it } from 'vitest'
import { buildIndex, lifeSpan, orderedParents, partners, yearOf } from './family'
import { CARD_H, computeLayout } from './layout'
import type { ParentLink, Person, Sex, Union } from './types'

const T = 't1'
function person(id: string, sex: Sex, birth = ''): Person {
  return {
    id, tree_id: T, first_names: id, last_name: 'Test', birth_name: '', sex,
    birth_date: birth, birth_place: '', death_date: '', death_place: '', is_deceased: false,
    occupation: '', notes: '', photo_document_id: null, wikipedia_url: '',
  }
}
const link = (parent_id: string, child_id: string): ParentLink => ({ tree_id: T, parent_id, child_id })
const union = (a: string, b: string): Union => ({
  id: `${a}-${b}`, tree_id: T, person1_id: a, person2_id: b, kind: 'mariage', date: '', place: '', ended: false,
})

// Famille : grand-père GP + grand-mère GM -> père P ; mère M ; P + M -> moi (ME), sœur S
// ME + conjoint C -> enfants K1 (1990), K2 (1985)
const persons = [
  person('GP', 'M'), person('GM', 'F'), person('P', 'M'), person('M', 'F'),
  person('ME', 'F', '1960'), person('S', 'F'), person('C', 'M'),
  person('K1', 'U', 'vers 1990'), person('K2', 'M', '12/03/1985'),
]
const parentLinks = [
  link('GP', 'P'), link('GM', 'P'), link('M', 'ME'), link('P', 'ME'), link('P', 'S'), link('M', 'S'),
  link('ME', 'K1'), link('C', 'K1'), link('ME', 'K2'),
]
const unions = [union('ME', 'C')]
const index = buildIndex({ persons, parentLinks, unions })

describe('family', () => {
  it('extrait les années', () => {
    expect(yearOf('vers 1850')).toBe(1850)
    expect(yearOf('12/03/1921')).toBe(1921)
    expect(yearOf('')).toBeNull()
  })
  it('ordonne père puis mère', () => {
    expect(orderedParents(index, 'ME')).toEqual(['P', 'M'])
  })
  it('trouve les conjoints et co-parents', () => {
    expect(partners(index, 'ME')).toEqual(['C'])
  })
  it('formate les dates de vie', () => {
    expect(lifeSpan(persons[4])).toBe('née en 1960')
  })
})

describe('computeLayout', () => {
  const layout = computeLayout(index, 'ME', { ancestors: 2, descendants: 1, placeholders: true })
  const nodeOf = (id: string) => layout.nodes.find((n) => n.personId === id)!

  it('place les ancêtres au-dessus et les enfants en dessous', () => {
    expect(nodeOf('P').y).toBeLessThan(nodeOf('ME').y)
    expect(nodeOf('GP').y).toBeLessThan(nodeOf('P').y)
    expect(nodeOf('K1').y).toBeGreaterThan(nodeOf('ME').y)
    expect(nodeOf('C').y).toBe(nodeOf('ME').y)
  })
  it('met le père à gauche de la mère', () => {
    expect(nodeOf('P').x).toBeLessThan(nodeOf('M').x)
  })
  it('trie les enfants par naissance', () => {
    expect(nodeOf('K2').x).toBeLessThan(nodeOf('K1').x)
  })
  it('propose d’ajouter les parents manquants de la mère', () => {
    const ph = layout.nodes.filter((n) => n.placeholder?.relativeId === 'M').map((n) => n.placeholder!.kind)
    expect(ph.sort()).toEqual(['father', 'mother'])
  })
  it('propose d’ajouter un enfant et un conjoint', () => {
    const kinds = layout.nodes.filter((n) => n.placeholder?.relativeId === 'ME').map((n) => n.placeholder!.kind)
    expect(kinds.sort()).toEqual(['child', 'partner'])
  })
  it('ne superpose aucune carte', () => {
    const rows = new Map<number, number[]>()
    for (const n of layout.nodes) rows.set(n.y, [...(rows.get(n.y) ?? []), n.x])
    for (const xs of rows.values()) {
      xs.sort((a, b) => a - b)
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(210)
    }
  })
  it('a des coordonnées positives', () => {
    for (const n of layout.nodes) {
      expect(n.x).toBeGreaterThan(0)
      expect(n.y).toBeGreaterThanOrEqual(0)
    }
    expect(layout.height).toBeGreaterThan(nodeOf('K1').y + CARD_H - 1)
  })
  it('sans cases d’ajout en lecture seule', () => {
    const ro = computeLayout(index, 'ME', { ancestors: 3, descendants: 2, placeholders: false })
    expect(ro.nodes.every((n) => n.personId)).toBe(true)
  })
  it('ne boucle pas sur une personne seule', () => {
    const solo = buildIndex({ persons: [person('X', 'U')], parentLinks: [], unions: [] })
    const l = computeLayout(solo, 'X', { ancestors: 3, descendants: 2, placeholders: true })
    expect(l.nodes.filter((n) => n.personId)).toHaveLength(1)
  })
})
