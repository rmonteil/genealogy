import { expect, it, vi } from 'vitest'
import { perTree } from './perTree'

it('ne calcule qu’une fois par version de l’arbre', () => {
  const compute = vi.fn((t: { n: number }) => t.n * 2)
  const f = perTree(compute)
  const a = { n: 1 }
  expect([f(a), f(a)]).toEqual([2, 2])
  expect(compute).toHaveBeenCalledTimes(1)
  // l'arbre a été modifié : nouvel objet, nouveau calcul
  expect(f({ n: 3 })).toBe(6)
  expect(compute).toHaveBeenCalledTimes(2)
})
