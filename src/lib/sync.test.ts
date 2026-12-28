import { describe, expect, it } from 'vitest'
import { copiesOf, progressText } from './sync'

describe('progression du premier échange', () => {
  it('dit le pourcentage et la taille', () => {
    expect(progressText({ done: 130_400_000, total: 290_000_000 })).toBe('44 % (130 Mo sur 290 Mo)')
    expect(progressText({ done: 500, total: 1000 })).toBe('50 %')
    expect(progressText({ done: 0, total: 0 })).toBe('0 %')
  })
})

describe('copies du même arbre', () => {
  const tree = (id: string, name: string) => ({ id, name })
  it('trouve la sauvegarde importée, pas les autres arbres ni ceux déjà synchronisés', () => {
    const trees = [tree('a', 'Famille'), tree('b', 'Famille (2)'), tree('c', 'Autre famille'), tree('d', 'famille')]
    expect(copiesOf(tree('b', 'Famille (2)'), trees, ['b', 'd']).map((t) => t.id)).toEqual(['a'])
    expect(copiesOf(tree('a', 'Famille'), trees, ['a']).map((t) => t.id)).toEqual(['b', 'd'])
  })
})
