/**
 * Aucun lien de parenté ne doit manquer à l'écran quand on arrive à une personne par deux chemins.
 * Même famille inventée que src-tauri/src/links_tests.rs : Aldric a Mahaut avec Oda et Thibaud avec
 * Berthe ; le fils de Mahaut épouse la fille de Thibaud, sa cousine germaine.
 */
import { describe, expect, it } from 'vitest'
import { birthYears } from './birthYears'
import { computeChart, computeFan } from './chartLayout'
import { findDuplicates } from './duplicates'
import { buildIndex, orderedParents, siblings, type FamilyIndex } from './family'
import { computeLifeLayout } from './lifeLayout'
import { computeLayout, type TreeLayout } from './layout'
import { sosaNumbers } from './sosa'
import { person } from './test-helpers'
import { computeTimeLayout } from './timeLayout'
import type { ParentLink, Union } from './types'

const link = (parent_id: string, child_id: string): ParentLink => ({ tree_id: 't', parent_id, child_id })
const union = (a: string, b: string): Union => ({
  id: `${a}-${b}`, tree_id: 't', person1_id: a, person2_id: b, kind: 'mariage', date: '', place: '', ended: false,
})
const data = {
  persons: [
    person('aldric', 'M', '1518'), person('oda', 'F', '1515'), person('berthe', 'F', 'vers 1521'),
    person('mahaut', 'F', 'vers 1540'), person('thibaud', 'M', 'vers 1540'), person('garin1', 'M'), person('alix', 'F', 'vers 1544'),
    person('garin2', 'M'), person('isaure', 'F', 'vers 1569'), person('garin3', 'M'),
  ],
  parentLinks: [
    link('aldric', 'mahaut'), link('oda', 'mahaut'), link('aldric', 'thibaud'), link('berthe', 'thibaud'),
    link('garin1', 'garin2'), link('mahaut', 'garin2'), link('thibaud', 'isaure'), link('alix', 'isaure'),
    link('garin2', 'garin3'), link('isaure', 'garin3'),
  ],
  unions: [union('aldric', 'oda'), union('aldric', 'berthe'), union('garin2', 'isaure')],
}
const index = buildIndex(data)
const all = { ancestors: Infinity, descendants: Infinity }

/** Liens entre deux personnes dessinées qui n'ont aucun trait (directement, ou par le couple des parents). */
function missing(l: TreeLayout, ix: FamilyIndex): string[] {
  const shown = new Set(l.nodes.flatMap((n) => (n.personId ? [n.personId] : [])))
  const joined = (kind: string, a: string, b: string) => l.edges.some((e) => e.kind === kind && e.persons.includes(a) && e.persons.includes(b))
  const out: string[] = []
  for (const child of shown) {
    const parents = (ix.parentsOf.get(child) ?? []).filter((p) => shown.has(p))
    for (const p of parents) {
      const byCouple = parents.some((o) => o !== p && joined('parent', o, child) && joined('union', o, p))
      if (!joined('parent', p, child) && !byCouple) out.push(`${p} > ${child}`)
    }
  }
  return out
}

describe('liens d’un ancêtre présent par deux chemins', () => {
  it('arbre par générations : un trait pour chaque lien, vu de chaque personne', () => {
    for (const p of data.persons) {
      expect(missing(computeLayout(index, p.id, { ...all, placeholders: false }), index), p.id).toEqual([])
    }
  })
  it('arbre par dates : pareil', () => {
    for (const p of data.persons) {
      expect(missing(computeTimeLayout(index, p.id, all, birthYears(index))!, index), p.id).toEqual([])
    }
  })
  it('arbre par vies : pareil', () => {
    for (const p of data.persons) {
      expect(missing(computeLifeLayout(index, p.id, { ...all, siblings: true }, birthYears(index))!, index), p.id).toEqual([])
    }
  })
  it('le second lien est signalé, et il n’y en a pas dans une famille sans cousins mariés', () => {
    const l = computeLayout(index, 'garin3', { ...all, placeholders: false })
    expect(l.persons).toBe(10)
    expect(l.edges.filter((e) => e.second).map((e) => e.persons)).toEqual([['thibaud', 'aldric']])
    const plain = computeLayout(index, 'isaure', { ...all, placeholders: true })
    expect(plain.edges.filter((e) => e.second)).toEqual([])
  })
  it('les traits touchent les deux cartes', () => {
    const l = computeLayout(index, 'garin3', { ...all, placeholders: false })
    const e = l.edges.find((x) => x.second)!
    const at = (id: string) => l.nodes.find((n) => n.personId === id)!
    expect(e.points[0][1]).toBe(at('thibaud').y)
    expect(e.points[3][1]).toBeGreaterThan(at('aldric').y)
    expect(e.box.every((v) => Number.isFinite(v) && v >= 0)).toBe(true)
  })
  it('des générations décalées (oncle et nièce) gardent aussi leur trait', () => {
    // Paul épouse Rose, fille de sa sœur Lise : Jean est père de Paul et grand-père de Rose
    const ix = buildIndex({
      persons: ['Jean', 'Paul', 'Lise', 'Rose', 'Enfant'].map((n) => person(n, n === 'Lise' || n === 'Rose' ? 'F' : 'M')),
      parentLinks: [link('Jean', 'Paul'), link('Jean', 'Lise'), link('Lise', 'Rose'), link('Paul', 'Enfant'), link('Rose', 'Enfant')],
      unions: [union('Paul', 'Rose')],
    })
    for (const id of ['Jean', 'Paul', 'Lise', 'Rose', 'Enfant']) {
      expect(missing(computeLayout(ix, id, { ...all, placeholders: true }), ix), id).toEqual([])
    }
  })
  it('sablier, éventail et numéros Sosa montrent l’ancêtre à ses deux places', () => {
    expect(computeChart(index, 'garin3', { ancestors: 5, descendants: 5 }).boxes.filter((b) => b.personId === 'aldric')).toHaveLength(2)
    expect(computeFan(index, 'garin3', 4).filter((s) => s.personId === 'aldric')).toHaveLength(2)
    expect(sosaNumbers(index, 'garin3').get('aldric')).toEqual([10, 12])
  })
  it('les demi-frères et sœurs gardent chacun leur mère', () => {
    expect(siblings(index, 'thibaud')).toEqual(['mahaut'])
    expect(orderedParents(index, 'thibaud')).toEqual(['aldric', 'berthe'])
    expect(orderedParents(index, 'mahaut')).toEqual(['aldric', 'oda'])
    expect(findDuplicates(data).some((d) => d.key.includes('mahaut') && d.key.includes('thibaud'))).toBe(false)
  })
})
