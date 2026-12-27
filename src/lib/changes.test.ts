import { describe, expect, it } from 'vitest'
import { describeRows, formatWhen, groupLines, type RowChange } from './changes'
import type { TreeData } from './types'

const person = (id: string, first: string, extra: Record<string, unknown> = {}) => ({
  id,
  tree_id: 't',
  first_names: first,
  last_name: 'Monteil',
  birth_name: '',
  sex: 'M',
  birth_date: '',
  birth_place: '',
  death_date: '',
  death_place: '',
  is_deceased: 0,
  occupation: '',
  notes: '',
  photo_document_id: null,
  wikipedia_url: '',
  created_at: 'x',
  updated_at: 'x',
  ...extra,
})

const data = {
  tree: { id: 't', name: 'Test', root_person_id: null, created_at: '' },
  persons: [person('a', 'Jean')],
  parentLinks: [],
  unions: [],
  documents: [],
  documentPersons: [],
} as unknown as TreeData

describe('describeRows', () => {
  it('raconte un lieu de vie ajouté, corrigé ou retiré', () => {
    const home = { id: 'r', tree_id: 't', person_id: 'a', place: 'Paris', address: '5 rue Blanche', date: '1911', citation_id: null }
    const row = (op: RowChange['op'], before: object | null, after: object | null) => describeRows([{ tbl: 'residences', op, key: { id: 'r' }, before, after } as RowChange], data)[0]
    expect(row('insert', null, home).title).toBe('Lieu de vie de Jean Monteil : 5 rue Blanche, Paris (1911)')
    expect(row('delete', home, null).title).toBe('Lieu de vie retiré : Jean Monteil, 5 rue Blanche, Paris')
    expect(row('update', home, { ...home, address: '7 rue Blanche' }).fields).toEqual([{ label: 'Adresse', before: '5 rue Blanche', after: '7 rue Blanche' }])
  })
  it('ne détaille pas les identifiants techniques, mais dit quand il n’y a qu’eux', () => {
    const uid = (op: 'insert' | 'delete'): RowChange => {
      const row = { tree_id: 't', uid: 'x', person_id: 'a' }
      return { tbl: 'person_uids', op, key: { uid: 'x' }, before: op === 'delete' ? row : null, after: op === 'insert' ? row : null }
    }
    const add: RowChange = { tbl: 'persons', op: 'insert', key: { id: 'b' }, before: null, after: person('b', 'Paul') }
    expect(describeRows([add, uid('insert')], data).map((l) => l.title)).toEqual(['Nouvelle personne : Paul Monteil'])
    expect(describeRows([uid('insert'), uid('insert')], data)).toHaveLength(1)
    expect(describeRows([uid('insert')], data)[0].title).toContain('mieux reconnues')
    expect(describeRows([uid('delete')], data)[0].title).toContain('moins bien reconnues')
    expect(describeRows([], data)).toEqual([])
  })
  it('décrit une modification champ par champ', () => {
    const rows: RowChange[] = [
      { tbl: 'persons', op: 'update', key: { id: 'a' }, before: person('a', 'Jean'), after: person('a', 'Jean', { birth_date: '1888', is_deceased: 1, updated_at: 'y' }) },
    ]
    const [line] = describeRows(rows, data)
    expect(line.title).toBe('Fiche de Jean Monteil')
    expect(line.kind).toBe('edit')
    expect(line.fields).toEqual([
      { label: 'Naissance', before: '', after: '1888' },
      { label: 'Décédé(e)', before: 'Non', after: 'Oui' },
    ])
  })

  it('nomme les personnes créées dans le même lot', () => {
    const rows: RowChange[] = [
      { tbl: 'persons', op: 'insert', key: { id: 'b' }, before: null, after: person('b', 'Pierre') },
      { tbl: 'parent_links', op: 'insert', key: { parent_id: 'b', child_id: 'a' }, before: null, after: { tree_id: 't', parent_id: 'b', child_id: 'a' } },
    ]
    const lines = describeRows(rows, data)
    expect(lines[0].title).toBe('Nouvelle personne : Pierre Monteil')
    expect(lines[0].fields.find((f) => f.label === 'Sexe')?.after).toBe('Homme')
    expect(lines[1].title).toBe('Pierre Monteil devient parent de Jean Monteil')
  })
})

describe('formatWhen', () => {
  it('dit « aujourd’hui » et « hier »', () => {
    const now = new Date(2026, 11, 21, 15, 0)
    expect(formatWhen(new Date(2026, 11, 21, 9, 5).toISOString(), now)).toBe('aujourd’hui à 9 h 05')
    expect(formatWhen(new Date(2026, 11, 20, 18, 30).toISOString(), now)).toBe('hier à 18 h 30')
  })
})

describe('groupLines', () => {
  it('regroupe un long aperçu : suppressions, modifications, puis ajouts', () => {
    const rows: RowChange[] = [
      { tbl: 'parent_links', op: 'insert', key: {}, before: null, after: { parent_id: 'b', child_id: 'a' } },
      { tbl: 'persons', op: 'insert', key: {}, before: null, after: person('b', 'Paul') },
      { tbl: 'persons', op: 'insert', key: {}, before: null, after: person('c', 'Marie') },
      { tbl: 'persons', op: 'update', key: {}, before: person('a', 'Jean'), after: person('a', 'Jean', { birth_date: '1888' }) },
      { tbl: 'finds', op: 'delete', key: {}, before: { title: 'Note' }, after: null },
    ]
    const groups = groupLines(describeRows(rows, data))
    expect(groups.map((g) => g.title)).toEqual(['1 autre suppression', '1 fiche modifiée', '2 nouvelles personnes', '1 nouveau lien de parenté'])
    expect(groups.flatMap((g) => g.lines)).toHaveLength(rows.length)
  })
})
