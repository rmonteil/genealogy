import { describe, expect, it } from 'vitest'
import { pageLabel, pagesOf } from './docPages'
import type { DocumentRow } from './types'

const doc = (id: string, title: string) => ({ id, title }) as DocumentRow

describe('pages d’un même acte', () => {
  const a2 = doc('a2', 'Mariage Exemple (page 2 sur 3)')
  const a1 = doc('a1', 'Mariage Exemple (page 1 sur 3)')
  const others = [doc('b1', 'Mariage Autre (page 1 sur 3)'), doc('c1', 'Mariage Exemple (page 1 sur 2)'), doc('d', 'Mariage Exemple')]
  it('range les pages et laisse les autres documents', () => {
    expect(pageLabel(a2)).toBe('Page 2 sur 3')
    expect(pagesOf(a2, [a2, ...others, a1]).map((d) => d.id)).toEqual(['a1', 'a2'])
  })
  it('ne propose rien pour un document seul ou des pages en double', () => {
    expect(pagesOf(others[2], [a1, a2, ...others])).toEqual([])
    expect(pagesOf(a1, [a1, ...others])).toEqual([])
    expect(pagesOf(a1, [a1, a2, doc('a1 bis', a1.title)])).toEqual([])
  })
})
