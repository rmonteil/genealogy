import { describe, expect, it } from 'vitest'
import type { Op } from './changes'
import { blank, emptyDraft, filled, problem, startOps, type Entry } from './start'

const e = (first_names: string, extra: Partial<Entry> = {}): Entry => ({ ...blank(), first_names, last_name: 'Test', ...extra })
const only = <K extends Op['op']>(ops: Op[], op: K) => ops.filter((o): o is Extract<Op, { op: K }> => o.op === op)

function family() {
  const d = emptyDraft()
  Object.assign(d.people, { moi: e('Moi'), pere: e('Père'), mere: e('Mère'), pp: e('Grand-père', { alive: 'decede', death_date: '1990' }), conjoint: e('Conjoint') })
  d.children = [e('Enfant'), blank()]
  d.siblings = [e('Sœur', { sex: 'F' })]
  return d
}

describe('départ guidé', () => {
  it('relie tout le monde en un seul lot', () => {
    const ops = startOps(family())
    const people = only(ops, 'create_person')
    const name = new Map(people.map((o) => [o.person.id, o.person.first_names]))
    expect([...name.values()]).toEqual(['Moi', 'Père', 'Mère', 'Grand-père', 'Conjoint', 'Enfant', 'Sœur'])
    expect(only(ops, 'add_parent_link').map((o) => `${name.get(o.parent_id)} > ${name.get(o.child_id)}`)).toEqual([
      'Père > Moi', 'Mère > Moi', 'Grand-père > Père', 'Moi > Enfant', 'Conjoint > Enfant', 'Père > Sœur', 'Mère > Sœur',
    ])
    expect(only(ops, 'add_union').map((o) => `${name.get(o.person1_id)} + ${name.get(o.person2_id)}`)).toEqual(['Père + Mère', 'Moi + Conjoint'])
    expect(name.get(only(ops, 'set_root_person')[0].person_id!)).toBe('Moi')
    // chaque personne existe avant d'être reliée
    const seen = new Set<string>()
    for (const o of ops) {
      if (o.op === 'create_person') seen.add(o.person.id!)
      if (o.op === 'add_parent_link') expect(seen.has(o.parent_id) && seen.has(o.child_id)).toBe(true)
    }
  })

  it('n’invente ni décès ni second parent', () => {
    const d = family()
    d.people.pere = e('Père', { alive: 'vivant', death_date: '2001' })
    d.sharedChildren = false
    const people = only(startOps(d), 'create_person')
    expect(people.find((o) => o.person.first_names === 'Père')!.person).toMatchObject({ is_deceased: false, death_date: '' })
    expect(people.find((o) => o.person.first_names === 'Mère')!.person.is_deceased).toBe(false)
    expect(people.find((o) => o.person.first_names === 'Grand-père')!.person.is_deceased).toBe(true)
    expect(only(startOps(d), 'add_parent_link')).toHaveLength(6)
  })

  it('dit ce qui manque pour relier les personnes', () => {
    const d = emptyDraft()
    expect(problem(d, 'moi')).toContain('votre prénom')
    expect(problem(d, 'parents')).toBeNull()
    d.people.mm = e('Grand-mère')
    expect(problem(d, 'cote-mere')).toContain('votre mère')
    d.siblings = [e('Frère')]
    expect(problem(d, 'proches')).toContain('un de vos parents')
    d.siblings = [{ ...blank(), birth_date: '1950' }]
    expect(problem(d, 'proches')).toContain('Il manque un nom')
    expect(filled(d).map((x) => x.role)).toEqual(['La mère de votre mère'])
  })
})
