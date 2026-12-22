import { describe, expect, it } from 'vitest'
import { branchMembers, restrictTree, type BranchScope } from './branch'
import { buildIndex } from './family'
import { person } from './test-helpers'
import type { TreeData } from './types'

// même famille inventée que les tests de src-tauri/src/branch.rs : les deux calculs doivent donner la même chose
const links: Array<[string, string]> = [
  ['Pietro', 'Enzo'], ['Pietro', 'Clara'], ['Enzo', 'Mère'], ['Odette', 'Mère'], ['Mère', 'Enfant'], ['Père', 'Enfant'],
  ['Aïeul', 'Père'], ['Clara', 'Cousin'],
]
const data = {
  tree: { id: 't', name: 'Famille', root_person_id: null, created_at: '' },
  persons: ['Pietro', 'Enzo', 'Clara', 'Luigi', 'Cousin', 'Odette', 'Mère', 'Père', 'Aïeul', 'Enfant'].map((n) => person(n, 'U')),
  parentLinks: links.map(([parent_id, child_id]) => ({ tree_id: 't', parent_id, child_id })),
  unions: [{ id: 'u', tree_id: 't', person1_id: 'Clara', person2_id: 'Luigi', kind: 'mariage', date: '1948', place: '', ended: false }],
  documents: [{ id: 'd1' }, { id: 'd2' }],
  documentPersons: [
    { document_id: 'd1', person_id: 'Clara' },
    { document_id: 'd2', person_id: 'Aïeul' },
  ],
} as unknown as TreeData

const names = (id: string, scope: BranchScope) => [...branchMembers(buildIndex(data), id, scope)].sort()

describe('branche d’une personne', () => {
  it('ancêtres, descendants, toute la branche', () => {
    expect(names('Mère', 'ancetres')).toEqual(['Enzo', 'Mère', 'Odette', 'Pietro'])
    expect(names('Enzo', 'descendants')).toEqual(['Enfant', 'Enzo', 'Mère', 'Odette', 'Père'])
    expect(names('Enzo', 'famille')).toEqual(['Clara', 'Cousin', 'Enfant', 'Enzo', 'Luigi', 'Mère', 'Odette', 'Pietro', 'Père'].sort())
  })
  it('ne garde que ce qui concerne la branche', () => {
    const d = restrictTree(data, branchMembers(buildIndex(data), 'Enzo', 'famille'))
    expect([d.persons.length, d.unions.length, d.documents.map((x) => x.id)]).toEqual([9, 1, ['d1']])
    expect(d.parentLinks.some((l) => l.parent_id === 'Aïeul')).toBe(false)
  })
})
