import { describe, expect, it } from 'vitest'
import { withReading } from './ReadingDialog'

describe('aide à la lecture', () => {
  it('ajoute la lecture sous la description existante, marquée à vérifier', () => {
    expect(withReading('', ' TRANSCRIPTION\nL’an 1852 ')).toBe('Lu par Claude, à vérifier :\nTRANSCRIPTION\nL’an 1852')
    expect(withReading('Acte trouvé aux AD du Lot.', 'X')).toBe('Acte trouvé aux AD du Lot.\n\nLu par Claude, à vérifier :\nX')
  })
  it('signale une lecture relue sur l’original', () => {
    expect(withReading('', 'X', true)).toBe('Lu par Claude, relu sur l’original :\nX')
  })
})
