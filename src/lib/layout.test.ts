import { describe, expect, it } from 'vitest'
import { buildIndex, lifeSpan, orderedParents, partners, yearOf } from './family'
import { CARD_H, computeLayout, openingAncestors } from './layout'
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

/** Arbre synthétique : `gens` générations d'ancêtres, dont une partie manque (branches courtes). */
function syntheticAncestors(gens: number, keep = (sosa: number) => sosa < 4 || Math.imul(sosa, 2654435761) >>> 0 >= 0x40000000) {
  const ps: Person[] = []
  const ls: ParentLink[] = []
  const add = (sosa: number, g: number) => {
    ps.push(person(`s${sosa}`, sosa % 2 === 0 ? 'M' : 'F'))
    if (g + 1 >= gens) return
    for (const parent of [2 * sosa, 2 * sosa + 1]) {
      if (!keep(parent)) continue
      add(parent, g + 1)
      ls.push(link(`s${parent}`, `s${sosa}`))
    }
  }
  add(1, 0)
  return buildIndex({ persons: ps, parentLinks: ls, unions: [] })
}

function expectNoOverlap(l: ReturnType<typeof computeLayout>) {
  const rows = new Map<number, number[]>()
  for (const n of l.nodes) rows.set(n.y, [...(rows.get(n.y) ?? []), n.x])
  for (const xs of rows.values()) {
    xs.sort((a, b) => a - b)
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(210)
  }
}

describe('computeLayout sur toutes les générations', () => {
  it('affiche tous les ancêtres sans limite et sans chevauchement', () => {
    const big = syntheticAncestors(12)
    const l = computeLayout(big, 's1', { ancestors: Infinity, descendants: Infinity, placeholders: false })
    expect(l.persons).toBe(big.byId.size)
    expect(l.generations).toBe(12)
    expectNoOverlap(l)
  })
  it('glisse une branche longue sous une branche courte', () => {
    // le père n'a pas de parents connus, la mère a 4 grands-parents connus : la ligne des
    // arrière-grands-parents peut passer au-dessus du père, l'arbre tient sur 4 colonnes au lieu de 5
    const ids = ['A', 'F', 'M', 'MF', 'MM', 'MFF', 'MFM', 'MMF', 'MMM']
    const ps = ids.map((id) => person(id, id === 'M' || (id.length > 1 && id.endsWith('M')) ? 'F' : 'M'))
    const ls = [link('F', 'A'), link('M', 'A'), link('MF', 'M'), link('MM', 'M')]
    for (const id of ['MF', 'MM']) ls.push(link(`${id}F`, id), link(`${id}M`, id))
    const l = computeLayout(buildIndex({ persons: ps, parentLinks: ls, unions: [] }), 'A', {
      ancestors: Infinity,
      descendants: 0,
      placeholders: false,
    })
    expect(l.width).toBeLessThan(5 * 238)
    expectNoOverlap(l)
  })
  it('reste rapide sur un très grand arbre (plus de 15 000 personnes)', () => {
    const huge = syntheticAncestors(14, () => true)
    expect(huge.byId.size).toBeGreaterThan(15000)
    const t = performance.now()
    const l = computeLayout(huge, 's1', { ancestors: Infinity, descendants: Infinity, placeholders: true })
    expect(performance.now() - t).toBeLessThan(1500)
    expect(l.persons).toBe(huge.byId.size)
  })
  it('place les descendants sur toutes les générations sans chevauchement', () => {
    // 4 générations de descendants, 3 enfants chacun, avec conjoints
    const ps: Person[] = [person('R', 'M')]
    const ls: ParentLink[] = []
    const us: Union[] = []
    const grow = (id: string, g: number) => {
      if (g === 5) return
      ps.push(person(`${id}c`, 'F'))
      us.push(union(id, `${id}c`))
      for (let k = 0; k < 3; k++) {
        const kid = `${id}${k}`
        ps.push(person(kid, k % 2 ? 'F' : 'M'))
        ls.push(link(id, kid), link(`${id}c`, kid))
        grow(kid, g + 1)
      }
    }
    grow('R', 0)
    const idx = buildIndex({ persons: ps, parentLinks: ls, unions: us })
    const l = computeLayout(idx, 'R', { ancestors: Infinity, descendants: Infinity, placeholders: false })
    expect(l.persons).toBe(ps.length)
    expectNoOverlap(l)
    // chaque enfant est sous la rangée de ses parents
    const y = (id: string) => l.nodes.find((n) => n.personId === id)!.y
    expect(y('R0')).toBeGreaterThan(y('R'))
  })
})

describe('branches repliées', () => {
  const big = syntheticAncestors(8, () => true)
  const opts = { ancestors: 3, descendants: 0, placeholders: false }
  it('signale combien d’ancêtres sont cachés au bord de l’arbre', () => {
    const l = computeLayout(big, 's1', opts)
    const edge = l.nodes.filter((n) => n.moreUp)
    expect(edge).toHaveLength(8) // les 8 arrière-grands-parents, dernière génération affichée
    const total = edge.reduce((s, n) => s + n.moreUp!, 0)
    expect(total + l.persons).toBe(big.byId.size)
  })
  it('déplie une branche de UNFOLD_STEP générations sans toucher aux autres', () => {
    const l = computeLayout(big, 's1', opts)
    const first = l.nodes.find((n) => n.moreUp)!
    const l2 = computeLayout(big, 's1', { ...opts, expanded: new Set([first.personId!]) })
    expect(l2.persons).toBe(l.persons + 2 + 4 + 8)
    expect(l2.nodes.find((n) => n.personId === first.personId)!.moreUp).toBeUndefined()
    expectNoOverlap(l2)
  })
  it('garde la place du bouton « déplier » au-dessus d’une branche repliée', () => {
    const l = computeLayout(big, 's1', opts)
    for (const n of l.nodes.filter((m) => m.moreUp)) expect(n.y).toBeGreaterThanOrEqual(208)
  })
})

describe('générations montrées à l’ouverture', () => {
  it('toujours assez peu pour voir les deux parents en entier', () => {
    expect(openingAncestors(340)).toBe(1)
    expect(openingAncestors(940)).toBe(2)
    expect(openingAncestors(1480)).toBe(3)
    expect(openingAncestors(2400)).toBe(4)
  })
})
