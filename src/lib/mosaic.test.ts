import { describe, expect, it } from 'vitest'
import { buildIndex } from './family'
import { buildMosaic, defaultSize, length, mosaicSizes, OVERLAP, SHEET_MARGIN } from './mosaic'
import { printLayouts } from './printScope'
import { person } from './test-helpers'

/** Un arbre d'ascendance complet : 1, 2, 4, 8… personnes. */
function pedigree(generations: number) {
  const persons = []
  const parentLinks = []
  for (let n = 1; n < 2 ** generations; n++) {
    persons.push(person(`p${n}`, n % 2 ? 'F' : 'M', String(2000 - 30 * Math.floor(Math.log2(n)))))
    if (n > 1) parentLinks.push({ tree_id: 't', parent_id: `p${n}`, child_id: `p${n >> 1}` })
  }
  return buildIndex({ persons, parentLinks, unions: [] })
}
const words = { title: 'Famille <Test>', subtitle: 'Ascendance de p1', footer: 'Imprimé le 1er janvier 2030' }
const index = pedigree(6)
const choice = { scope: 'ancetres', ancestors: Infinity, descendants: 0, arrangement: 'generations' } as const
const layout = printLayouts(index, 'p1', choice).plain

describe('arbre sur plusieurs feuilles A4', () => {
  it('propose des tailles de plus en plus grandes, avec de plus en plus de feuilles', () => {
    const sizes = mosaicSizes(layout, words, 'auto')
    expect(sizes.length).toBeGreaterThan(3)
    for (let i = 1; i < sizes.length; i++) {
      expect(sizes[i].cardWidthMm).toBeGreaterThan(sizes[i - 1].cardWidthMm)
      expect(sizes[i].cols * sizes[i].rows).toBeGreaterThan(sizes[i - 1].cols * sizes[i - 1].rows)
    }
    expect(sizes[defaultSize(sizes)].cardWidthMm).toBeGreaterThanOrEqual(28)
    expect(mosaicSizes(layout, words, 'portrait').every((s) => !s.landscape)).toBe(true)
  })

  it('découpe sans rien perdre : chaque carte est entière sur l’arbre assemblé', () => {
    const sizes = mosaicSizes(layout, words, 'auto')
    const m = buildMosaic(layout, index, sizes[defaultSize(sizes)], words)
    expect(m.count).toBeGreaterThan(1)
    expect(m.width).toBeCloseTo(m.size.cols * m.stepX + OVERLAP)
    expect(m.sheetWidth - 2 * SHEET_MARGIN - m.stepX).toBe(OVERLAP)
    const all = Array.from({ length: m.count }, (_, i) => m.sheet(i + 1)).join('')
    for (const id of index.byId.keys()) expect(all).toContain(`>${id}</text>`)
    expect(m.sheets.filter((s) => s.number !== null).map((s) => s.number)).toEqual(Array.from({ length: m.count }, (_, i) => i + 1))
    expect(m.poster).toContain('Famille &lt;Test&gt;')
  })

  it('écrit où coller chaque feuille, et seulement entre feuilles imprimées', () => {
    const sizes = mosaicSizes(layout, words, 'portrait')
    const m = buildMosaic(layout, index, sizes.find((s) => s.cols > 1 && s.rows > 1)!, words)
    const first = m.sheet(1)
    expect(first).toContain(`Feuille 1 sur ${m.count}`)
    expect(first).not.toContain('Couper sur les pointillés')
    const second = m.sheets.find((s) => s.number === 2)!
    if (second.row === 0) expect(m.sheet(2)).toContain('puis coller sur la feuille 1<')
    expect(m.plan).toContain('Plan d’assemblage')
  })

  it('un petit arbre tient sur une feuille, sans repères ni plan', () => {
    const small = printLayouts(index, 'p1', { ...choice, ancestors: 1 }).plain
    const sizes = mosaicSizes(small, words, 'auto')
    const m = buildMosaic(small, index, sizes[0], words)
    expect([m.count, m.plan]).toEqual([1, null])
    expect(m.sheet(1)).not.toContain('Feuille 1 sur')
  })

  it('n’imprime pas les feuilles vides', () => {
    const m = buildMosaic(layout, index, { cols: 4, rows: 6, landscape: false, scale: 0.05, cardWidthMm: 10 }, words)
    expect(m.count).toBeLessThan(24)
    expect(m.sheets).toHaveLength(24)
  })

  it('range aussi par dates, avec les années', () => {
    const dated = printLayouts(index, 'p1', { ...choice, arrangement: 'dates' }).plain
    expect(dated.scale).toBeDefined()
    const sizes = mosaicSizes(dated, words, 'auto')
    expect(buildMosaic(dated, index, sizes[0], words).poster).toContain('>1900</text>')
    // avec les cousins, l'arbre reste par générations
    expect(printLayouts(index, 'p1', { ...choice, scope: 'famille', arrangement: 'dates' }).plain.scale).toBeUndefined()
  })

  it('dit les dimensions simplement', () => {
    expect([length(752), length(1840)]).toEqual(['75 cm', '1,8 m'])
  })
})
