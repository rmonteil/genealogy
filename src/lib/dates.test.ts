import { describe, expect, it } from 'vitest'
import { ageBetween, formatDate, parseDate } from './dates'

describe('parseDate', () => {
  it('lit les formats courants', () => {
    expect(parseDate('12/03/1921')).toEqual({ year: 1921, month: 3, day: 12, approx: false })
    expect(parseDate('1921-03-12')).toEqual({ year: 1921, month: 3, day: 12, approx: false })
    expect(parseDate('1er mars 1921')).toEqual({ year: 1921, month: 3, day: 1, approx: false })
    expect(parseDate('3 Août 1902')).toEqual({ year: 1902, month: 8, day: 3, approx: false })
    expect(parseDate('déc. 1850')).toEqual({ year: 1850, month: 12, day: null, approx: false })
    expect(parseDate('1888')).toEqual({ year: 1888, month: null, day: null, approx: false })
  })
  it('repère les dates approximatives', () => {
    expect(parseDate('vers 1850')).toMatchObject({ year: 1850, approx: true })
    expect(parseDate('avant le 3 mars 1850')).toMatchObject({ year: 1850, month: 3, day: 3, approx: true })
  })
  it('repère les périodes, et les garde telles quelles', () => {
    for (const s of ['de 1904 à 1910', '1904-1910', 'depuis 1904', 'jusqu’en 1904']) {
      expect(parseDate(s)).toMatchObject({ year: 1904, approx: true })
      expect(formatDate(s)).toBe(s)
    }
  })
  it('reste vide sans année', () => {
    expect(parseDate('')).toEqual({ year: null, month: null, day: null, approx: false })
    expect(parseDate('inconnue').year).toBeNull()
  })
})

describe('formatDate et ageBetween', () => {
  it('formate comme on le dit', () => {
    expect(formatDate('01/03/1921')).toBe('1er mars 1921')
    expect(formatDate('vers 1850')).toBe('vers 1850')
  })
  it('calcule un âge au jour près', () => {
    expect(ageBetween(parseDate('12/03/1921'), parseDate('11/03/1981'))).toBe(59)
    expect(ageBetween(parseDate('12/03/1921'), parseDate('12/03/1981'))).toBe(60)
    expect(ageBetween(parseDate('1921'), parseDate('1981'))).toBe(60)
  })
})
