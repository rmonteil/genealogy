import { describe, expect, it } from 'vitest'
import { contents, fileSize, hidesNames, livingMode, mentionReason, REMOVE_ALL, removedText } from './branch'

describe('envoyer une branche', () => {
  it('résume le contenu', () => {
    expect(contents({ persons: 230, documents: 39, bytes: 14_959_275 })).toBe('230 personnes, 39 photos ou documents (15 Mo)')
    expect(contents({ persons: 1, documents: 0, bytes: 0 })).toBe('1 personne')
  })
  it('écrit la taille', () => {
    expect(fileSize(300_400)).toBe('300 Ko')
    expect(fileSize(12)).toBe('1 Ko')
  })
  it('retire tout par défaut, le nom des vivants selon le format', () => {
    expect(livingMode(REMOVE_ALL, 'gedcom')).toBe('anonyme')
    expect(livingMode(REMOVE_ALL, 'site')).toBe('nom')
    expect(livingMode(REMOVE_ALL, 'zip')).toBe('nom')
    expect(livingMode({ ...REMOVE_ALL, names: true }, 'zip')).toBe('nom')
    expect(livingMode({ ...REMOVE_ALL, names: false }, 'gedcom')).toBe('nom')
    expect(livingMode({ ...REMOVE_ALL, details: false, names: true }, 'gedcom')).toBe('tout')
    expect(hidesNames({ ...REMOVE_ALL, names: true }, 'site')).toBe(true)
  })
  it('dit ce qui est retiré', () => {
    const s = { hidden: 12, notes: 80, testimony: 1, mentions: [] }
    expect(removedText(s, REMOVE_ALL, 'gedcom')).toBe('le nom et les détails de 12 personnes vivantes, les notes de 80 fiches et un témoignage')
    expect(removedText(s, { ...REMOVE_ALL, notes: false, testimony: false }, 'zip')).toBe('les détails de 12 personnes vivantes')
    expect(removedText({ hidden: 0, notes: 0, testimony: 0, mentions: [] }, REMOVE_ALL, 'site')).toBe('')
  })
  it('compte ce qui est à vérifier, sauf ce qu’on laisse partir', () => {
    const m = (id: string, kind: 'document' | 'source') => ({ id, kind, title: id, names: ['Anne ROUX'], born: null, excerpt: '' })
    const s = { hidden: 0, notes: 0, testimony: 0, mentions: [m('a', 'document'), m('b', 'document'), m('c', 'source')] }
    expect(removedText(s, REMOVE_ALL, 'zip')).toBe('2 documents et 1 source à vérifier')
    expect(removedText(s, REMOVE_ALL, 'zip', ['a', 'c'])).toBe('1 document à vérifier')
    expect(removedText(s, REMOVE_ALL, 'zip', ['a', 'b', 'c'])).toBe('')
  })
  it('dit pourquoi un document est à vérifier', () => {
    expect(mentionReason({ names: ['Anne ROUX', 'Paul ROUX'], born: null })).toBe('Semble nommer Anne ROUX et Paul ROUX.')
    expect(mentionReason({ names: ['A', 'B', 'C', 'D', 'E'], born: null })).toBe('Semble nommer A, B, C et 2 autres.')
    expect(mentionReason({ names: [], born: 1950 })).toContain('née en 1950')
  })
})
