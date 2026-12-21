import { describe, expect, it } from 'vitest'
import { buildIndex } from './family'
import { bloodLabel, kinship, withArticle } from './kinship'
import type { ParentLink, Person, Sex, Union } from './types'

const T = 't'
const person = (id: string, sex: Sex): Person => ({
  id, tree_id: T, first_names: id, last_name: 'X', birth_name: '', sex, birth_date: '', birth_place: '',
  death_date: '', death_place: '', is_deceased: false, occupation: '', notes: '', photo_document_id: null, wikipedia_url: '',
})
const link = (parent_id: string, child_id: string): ParentLink => ({ tree_id: T, parent_id, child_id })
const union = (a: string, b: string): Union => ({ id: a + b, tree_id: T, person1_id: a, person2_id: b, kind: 'mariage', date: '', place: '', ended: false })

// AA+AB -> F1, F2 ; F1+M1 -> C1 ; F2 -> C2 ; C1 -> D1 ; C2 -> D2 ; D1 -> E1
// F1 + autre femme Z -> H (demi-frère de C1)
const persons = ['AA:M', 'AB:F', 'F1:M', 'F2:F', 'M1:F', 'C1:M', 'C2:F', 'D1:M', 'D2:F', 'E1:M', 'Z:F', 'H:M', 'S:F'].map((s) => {
  const [id, sex] = s.split(':')
  return person(id, sex as Sex)
})
const parentLinks = [
  link('AA', 'F1'), link('AB', 'F1'), link('AA', 'F2'), link('AB', 'F2'),
  link('F1', 'C1'), link('M1', 'C1'), link('F2', 'C2'), link('C1', 'D1'), link('C2', 'D2'), link('D1', 'E1'),
  link('F1', 'H'), link('Z', 'H'),
]
const unions = [union('AA', 'AB'), union('F1', 'M1'), union('C1', 'S')]
const index = buildIndex({ persons, parentLinks, unions })
const label = (a: string, b: string) => kinship(index, a, b).label

describe('kinship', () => {
  it('ligne directe', () => {
    expect(label('AA', 'C1')).toBe('grand-père')
    expect(label('AB', 'E1')).toBe('arrière-arrière-grand-mère')
    expect(label('E1', 'AA')).toBe('arrière-arrière-petit-fils')
    expect(label('F1', 'C1')).toBe('père')
  })
  it('collatéraux', () => {
    expect(label('F1', 'F2')).toBe('frère')
    expect(label('F2', 'C1')).toBe('tante')
    expect(label('C1', 'C2')).toBe('cousin germain')
    expect(label('D2', 'D1')).toBe('cousine issue de germain')
    expect(label('C2', 'D1')).toBe('tante à la mode de Bretagne')
    expect(label('D1', 'C2')).toBe('neveu à la mode de Bretagne')
    expect(label('F2', 'D1')).toBe('grand-tante')
  })
  it('demi-frère', () => {
    expect(label('H', 'C1')).toBe('demi-frère')
  })
  it('alliance', () => {
    expect(label('S', 'C1')).toBe('conjointe')
    expect(label('F1', 'S')).toBe('beau-père')
    expect(label('S', 'F1')).toBe('belle-fille')
    expect(label('M1', 'H')).toBe('belle-mère')
    const viaMate = kinship(index, 'C2', 'S')
    expect(viaMate.via).toMatchObject({ personId: 'C1', side: 'B', label: 'cousine germaine' })
  })
  it('aucun lien', () => {
    expect(label('Z', 'C2')).toBe('')
  })
  it('libellés et articles', () => {
    expect(bloodLabel(4, 4, 'M')).toBe('cousin issu d’issu de germain')
    expect(withArticle('oncle', 'M')).toBe('l’oncle')
    expect(withArticle('tante', 'F')).toBe('la tante')
  })
})
