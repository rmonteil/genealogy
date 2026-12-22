import { expect, it } from 'vitest'
import { joinTexts } from './joinTexts'

it('réunit deux textes sans répéter les lignes communes', () => {
  expect(joinTexts('Un\nDeux', 'un\n\nTrois')).toBe('Un\nDeux\n\nTrois')
  expect(joinTexts('Un\nDeux', 'Deux')).toBe('Un\nDeux')
  expect(joinTexts('', ' Un ')).toBe('Un')
  expect(joinTexts('Un', '')).toBe('Un')
})
