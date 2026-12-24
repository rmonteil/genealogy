import { describe, expect, it } from 'vitest'
import { fitText, wrap } from './textFit'

/** chaque lettre fait la moitié de la taille du texte */
const measure = (t: string, size: number) => t.length * size * 0.5
const frame = { width: 100, height: 60, from: 20, to: 8, lineHeight: 1 }

describe('texte jamais coupé', () => {
  it('revient à la ligne aux espaces, tirets et barres', () => {
    expect(wrap('Jean Baptiste Louis', 100, 20, false, measure)).toEqual(['Jean', 'Baptiste', 'Louis'])
    expect(wrap('GRAND-PIERRE', 100, 20, false, measure)).toEqual(['GRAND-', 'PIERRE'])
    expect(wrap('DUPONT\\DUPOND', 100, 20, false, measure)).toEqual(['DUPONT\\', 'DUPOND'])
    expect(wrap('CHAMPIGNOLLES', 100, 20, false, measure)).toBeNull()
  })
  it('garde toutes les lettres', () => {
    for (const name of ['Jean (le fils)', 'D’ARC-EN-CIEL', '- Marie', 'A//B']) {
      expect(wrap(name, 60, 10, false, measure)!.join('').replace(/\s/g, '')).toBe(name.replace(/\s/g, ''))
    }
  })
  it('prend la plus grande taille qui tient', () => {
    expect(fitText([{ text: 'Jean' }, { text: 'PETIT', bold: true }], frame, measure)).toBe(20)
    expect(fitText([{ text: 'CHAMPIGNOLLES' }], frame, measure)).toBe(14)
    expect(fitText([{ text: 'un nom vraiment beaucoup trop long '.repeat(9) }], frame, measure)).toBeNull()
  })
})

it('ne coupe pas à une espace insécable, comme le navigateur', () => {
  const measure = (t: string) => t.length
  expect(wrap('abc\u00a0; def', 5, 1, false, measure)).toEqual(['abc\u00a0;', 'def'])
  expect(wrap('abcd ef\u00a0;', 7, 1, false, measure)).toEqual(['abcd', 'ef\u00a0;'])
})
