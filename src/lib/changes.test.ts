import { describe, expect, it } from 'vitest'
import { describeRows, formatWhen, type RowChange } from './changes'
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
