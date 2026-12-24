import { expect, it } from 'vitest'
import { explain, fold, GLOSSARY } from './glossary'

it('reconnaît les mots tels qu’ils sont écrits', () => {
  expect(fold('d’Aoust,')).toBe('aoust')
  expect(explain('Xbre')?.meaning).toMatch(/Décembre/)
  expect(explain('9bre.')?.meaning).toMatch(/Novembre/)
  expect(explain('q[uon]dam')?.lang).toBe('latin')
  expect(explain('Jo[ann]is')?.meaning).toMatch(/Jean/)
  expect(explain('aud[it]')).not.toBeNull()
  expect(explain('ortæ')).not.toBeNull()
  expect(explain('feu')?.meaning).toMatch(/mort/)
})

it('n’explique pas un mot ordinaire', () => {
  for (const w of ['Jean', 'maison', 'de', 'sept', 'me', '[...]', '1744']) expect(explain(w)).toBeNull()
})

it('une forme n’a qu’un sens', () => {
  const forms = GLOSSARY.flatMap((e) => e.forms.split(' '))
  expect(forms.filter((f, i) => forms.indexOf(f) !== i)).toEqual([])
})
