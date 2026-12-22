import { describe, expect, it } from 'vitest'
import { contents, effectiveLiving, fileSize } from './branch'

describe('envoyer une branche', () => {
  it('résume le contenu', () => {
    expect(contents({ persons: 230, documents: 39, bytes: 14_959_275 })).toBe('230 personnes, 39 photos ou documents (15 Mo)')
    expect(contents({ persons: 1, documents: 0, bytes: 0 })).toBe('1 personne')
  })
  it('écrit la taille', () => {
    expect(fileSize(300_400)).toBe('300 Ko')
    expect(fileSize(12)).toBe('1 Ko')
  })
  it('ne rend anonyme que dans le site', () => {
    expect(effectiveLiving('anonyme', 'zip')).toBe('nom')
    expect(effectiveLiving('anonyme', 'site')).toBe('anonyme')
    expect(effectiveLiving('tout', 'gedcom')).toBe('tout')
  })
})
