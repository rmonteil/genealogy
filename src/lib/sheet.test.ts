import { describe, expect, it } from 'vitest'
import { sheetRoom, withSheet } from './sheet'

describe('place de la fiche à côté du dessin', () => {
  it('garde son propre écran sur téléphone et dans la petite fenêtre', () => {
    expect(sheetRoom(360, 740, 18)).toBe('none')
    expect(sheetRoom(800, 600, 18)).toBe('none')
    // téléphone couché
    expect(sheetRoom(915, 412, 18)).toBe('none')
  })

  it('remplace le panneau de gauche sur un portable, même en taille « Maximum »', () => {
    expect(sheetRoom(1280, 800, 16)).toBe('beside')
    expect(sheetRoom(1280, 800, 28)).toBe('beside')
    expect(sheetRoom(1024, 768, 28)).toBe('none')
  })

  it('laisse le panneau de gauche sur un grand écran', () => {
    expect(sheetRoom(1920, 1080, 18)).toBe('all')
    expect(sheetRoom(1920, 1080, 28)).toBe('beside')
  })
})

describe('adresse avec une fiche ouverte', () => {
  it('garde les autres réglages de l’écran', () => {
    expect(withSheet('?p=a&vue=complet', 'b')).toBe('?p=a&vue=complet&fiche=b')
    expect(withSheet('?p=a&fiche=b', 'c')).toBe('?p=a&fiche=c')
    expect(withSheet('?p=a&fiche=b', null)).toBe('?p=a')
    expect(withSheet('?fiche=b', null)).toBe('')
  })
})
