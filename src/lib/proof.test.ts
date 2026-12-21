import { describe, expect, it } from 'vitest'
import { bestLevel, citationLevel, personProof } from './proof'
import { person } from './test-helpers'
import type { Citation, Union } from './types'

const cite = (extra: Partial<Citation>): Citation => ({
  id: Math.random().toString(36),
  tree_id: 't',
  source_id: 's',
  person_id: 'a',
  document_id: null,
  event: 'naissance',
  page: '',
  quality: 'original',
  extract: '',
  created_at: '',
  ai_reading: '',
  ...extra,
})

describe('niveau de preuve', () => {
  it('une lecture par l’IA ne vaut l’acte qu’une fois relue', () => {
    expect(citationLevel(cite({ quality: 'original', ai_reading: 'a-verifier' }))).toBe('a-verifier')
    expect(citationLevel(cite({ quality: 'original', ai_reading: 'verifiee' }))).toBe('acte')
    expect(citationLevel(cite({ quality: 'copie' }))).toBe('releve')
    expect(citationLevel(cite({ quality: 'indirect' }))).toBe('a-verifier')
    expect(citationLevel(cite({ quality: 'supposition' }))).toBe('a-verifier')
  })

  it('garde la meilleure source', () => {
    expect(bestLevel([])).toBe('sans-source')
    expect(bestLevel([cite({ quality: 'indirect' }), cite({ quality: 'copie' })])).toBe('releve')
  })

  it('liste les faits connus de la fiche', () => {
    const p = person('a', 'M', '12 avril 1910', '3 mars 1980')
    const unions: Union[] = [{ id: 'u', tree_id: 't', person1_id: 'a', person2_id: 'b', kind: 'mariage', date: '1935', place: '', ended: false }]
    const res = personProof(p, [cite({ event: 'bapteme', quality: 'original' }), cite({ event: 'deces', quality: 'copie' }), cite({ person_id: 'b', event: 'mariage' })], unions)
    expect(res).toEqual([
      { fact: 'naissance', level: 'acte' },
      { fact: 'mariage', level: 'sans-source' },
      { fact: 'deces', level: 'releve' },
    ])
    // sans date ni lieu ni source, le fait n'est pas affiché
    expect(personProof(person('c', 'F'), [], [])).toEqual([])
  })
})
