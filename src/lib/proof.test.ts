import { describe, expect, it } from 'vitest'
import { bestLevel, citationLevel, isProbable, personProof, probableIds } from './proof'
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

describe('personnes probables', () => {
  it('suit le statut écrit dans les notes', () => {
    expect(isProbable({ notes: 'Statut : probable (non vérifié sur l’acte original).' }, [])).toBe(true)
    expect(isProbable({ notes: 'Statut : PROUVÉ comme père de Christophe' }, [cite({ quality: 'indirect' })])).toBe(false)
    expect(isProbable({ notes: 'Né à Cardaillac.\nStatut : probable' }, [cite({ quality: 'original' })])).toBe(true)
  })

  it('sinon, d’après les sources citées', () => {
    expect(isProbable({ notes: '' }, [])).toBe(false)
    expect(isProbable({ notes: '' }, [cite({ quality: 'indirect' }), cite({ quality: 'supposition' })])).toBe(true)
    expect(isProbable({ notes: '' }, [cite({ quality: 'indirect' }), cite({ quality: 'copie' })])).toBe(false)
    expect(isProbable({ notes: 'Statut : informations données par Robin.' }, [])).toBe(false)
  })

  it('liste les probables de l’arbre', () => {
    const ids = probableIds(
      [person('a', 'M'), person('b', 'F'), person('c', 'F', '', '', { notes: 'Statut : probable' })],
      [cite({ person_id: 'a', quality: 'indirect' }), cite({ person_id: 'b', quality: 'original' })],
    )
    expect([...ids].sort()).toEqual(['a', 'c'])
  })
})
