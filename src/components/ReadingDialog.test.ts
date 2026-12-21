import { describe, expect, it } from 'vitest'
import { withReading } from './ReadingDialog'

describe('aide à la lecture', () => {
  it('ajoute la lecture sous la description existante', () => {
    expect(withReading('', ' TRANSCRIPTION\nL’an 1852 ')).toBe('Lecture proposée par Claude :\nTRANSCRIPTION\nL’an 1852')
    expect(withReading('Acte trouvé aux AD du Lot.', 'X')).toBe('Acte trouvé aux AD du Lot.\n\nLecture proposée par Claude :\nX')
  })
})
