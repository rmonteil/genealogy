import { describe, expect, it } from 'vitest'
import { percentOf } from './updates'

describe('percentOf', () => {
  it('calcule le pourcentage téléchargé', () => {
    expect(percentOf(0, 200)).toBe(0)
    expect(percentOf(50, 200)).toBe(25)
    expect(percentOf(200, 200)).toBe(100)
  })
  it('ne dépasse jamais 100 %', () => {
    expect(percentOf(300, 200)).toBe(100)
  })
  it('renvoie null si la taille totale est inconnue', () => {
    expect(percentOf(50, undefined)).toBeNull()
    expect(percentOf(50, 0)).toBeNull()
  })
})
