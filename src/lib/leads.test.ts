import { describe, expect, it } from 'vitest'
import { birthYears } from './birthYears'
import { buildIndex } from './family'
import { computeLayout, type LayoutOptions } from './layout'
import { leadPhrase, leadsAbout, leadSlots, openLeads } from './leads'
import { person } from './test-helpers'
import { computeTimeLayout } from './timeLayout'
import type { Candidate, Hypothesis, Person, Workspace } from './types'

const at = (id: string, sex: Person['sex'], birth: string): Person => ({ ...person(id, sex), birth_date: birth })
// Rossi : pere × mere → moi → fils ; tante est seule dans l'arbre
const index = buildIndex({
  persons: [at('pere', 'M', '1900'), at('mere', 'F', '1902'), at('moi', 'M', '1930'), at('fils', 'M', '1960'), at('tante', 'F', '1905')],
  parentLinks: [
    { tree_id: 't', parent_id: 'pere', child_id: 'moi' },
    { tree_id: 't', parent_id: 'mere', child_id: 'moi' },
    { tree_id: 't', parent_id: 'moi', child_id: 'fils' },
  ],
  unions: [],
})

const question = (id: string, o: Partial<Hypothesis>): Hypothesis => ({
  id, tree_id: 't', title: id, notes: '', person_id: 'moi', relation: 'enfant', status: 'ouverte', chosen_candidate_id: null, created_at: '', updated_at: '', ...o,
})
const piste = (id: string, hypothesis_id: string, o: Partial<Candidate> = {}): Candidate => ({
  id, tree_id: 't', hypothesis_id, person_id: null, first_names: id, last_name: 'Rossi', sex: 'U', birth_date: '', birth_place: '', death_date: '', death_place: '', arguments: '', created_at: '', ...o,
})
const ws = (hypotheses: Hypothesis[], candidates: Candidate[], dismissed: string[] = []): Workspace => ({
  finds: [], hypotheses, candidates, dismissals: dismissed.map((candidate_id) => ({ candidate_id, tree_id: 't', reason: 'non', created_at: '' })),
})
const all: LayoutOptions = { ancestors: Infinity, descendants: Infinity, placeholders: true }

describe('pistes ouvertes', () => {
  it('garde seulement celles qui désignent quelqu’un, à une place précise', () => {
    const w = ws(
      [question('a', {}), question('b', { status: 'validee' }), question('c', { relation: 'autre' }), question('d', { person_id: null }), question('e', { relation: 'mere' })],
      [piste('Luc', 'a'), piste('Marc', 'a'), piste('x', 'b'), piste('y', 'c'), piste('z', 'd'), piste('vide', 'a', { first_names: '', last_name: ' ' }), piste('déjà', 'e', { person_id: 'mere' })],
      ['Marc'],
    )
    expect(openLeads(w, index).map((l) => l.id)).toEqual(['Luc'])
  })

  it('retrouve celles d’une personne, des deux côtés du lien', () => {
    const leads = openLeads(ws([question('a', {}), question('b', { person_id: 'pere', relation: 'conjoint' })], [piste('Luc', 'a'), piste('t', 'b', { person_id: 'tante' })]), index)
    expect(leadsAbout(leads, 'moi').map((l) => l.id)).toEqual(['Luc'])
    expect(leadsAbout(leads, 'tante').map((l) => l.id)).toEqual(['t'])
    expect(leadsAbout(leads, 'fils')).toEqual([])
  })

  it('dit le lien proposé, accordé', () => {
    const p = (sex: Person['sex']) => person('x', sex)
    expect(leadPhrase({ relation: 'enfant', person: p('F') }, 'Anne Rossi')).toBe('peut-être une fille d’Anne Rossi')
    expect(leadPhrase({ relation: 'conjoint', person: p('M') }, 'Marie Rossi')).toBe('peut-être l’époux de Marie Rossi')
    expect(leadPhrase({ relation: 'enfant', person: p('U') }, 'Jean Rossi')).toBe('peut-être un enfant de Jean Rossi')
  })
})

describe('pistes dans l’arbre', () => {
  const leads = openLeads(
    ws(
      [question('a', {}), question('b', { person_id: 'pere', relation: 'pere' }), question('c', { relation: 'conjoint' }), question('d', { person_id: 'tante', relation: 'enfant' })],
      [piste('Luc', 'a'), piste('Paul', 'b', { birth_date: '1870' }), piste('Lea', 'c'), piste('soeur', 'd', { person_id: 'mere' })],
    ),
    index,
  )

  it('se place à part, sans déplacer les personnes ni être comptée', () => {
    const before = computeLayout(index, 'moi', { ...all, placeholders: false })
    const after = computeLayout(index, 'moi', { ...all, placeholders: false, leads: leadSlots(leads) })
    expect(after.persons).toBe(before.persons)
    expect(after.generations).toBe(before.generations)
    const byLead = new Map(after.nodes.filter((n) => n.lead).map((n) => [n.lead, n]))
    expect([...byLead.keys()].sort()).toEqual(['Lea', 'Luc', 'Paul', 'soeur'])
    expect(byLead.get('Paul')!.generation).toBe(-2)
    expect(byLead.get('Luc')!.generation).toBe(1)
    expect(byLead.get('Lea')!.y).toBe(after.focusY)
    expect(after.nodes.filter((n) => n.lead).every((n) => !n.personId)).toBe(true)
    // aucune carte sur une autre
    for (const a of after.nodes) for (const b of after.nodes) if (a !== b && a.y === b.y) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(240)
  })

  it('montre l’autre personne quand seule la personne proposée est dessinée', () => {
    const { nodes } = computeLayout(index, 'moi', { ...all, leads: leadSlots(leads) })
    const n = nodes.find((x) => x.lead === 'soeur')!
    expect(n.leadFlipped).toBe(true)
    expect(n.generation).toBe(-2)
  })

  it('relie d’un trait deux personnes déjà dessinées', () => {
    const [l] = openLeads(ws([question('a', { person_id: 'fils', relation: 'conjoint' })], [piste('k', 'a', { person_id: 'mere' })]), index)
    const { nodes, edges } = computeLayout(index, 'moi', { ...all, leads: leadSlots([l]) })
    expect(nodes.some((n) => n.lead)).toBe(false)
    expect(edges.filter((e) => e.lead).map((e) => Boolean(e.chip))).toEqual([true])
  })

  it('se place aussi selon les dates', () => {
    const years = birthYears(index)
    const { nodes, scale } = computeTimeLayout(index, 'moi', { ...all, leads: leadSlots(leads, years) }, years)!
    const y = (id: string) => nodes.find((n) => n.lead === id || n.personId === id)!.y
    expect(y('Paul')).toBeLessThan(y('pere'))
    expect(y('Paul')).toBeCloseTo(scale!.yOf(1870))
    expect(nodes.find((n) => n.lead === 'Luc')!.dating?.kind).toBe('estimated')
    expect(nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true)
  })

  it('rien ne change tant qu’on ne les demande pas', () => {
    expect(computeLayout(index, 'moi', { ...all, leads: [] })).toEqual(computeLayout(index, 'moi', all))
  })
})
