import { describe, expect, it } from 'vitest'
import { buildIndex } from './family'
import { computeLayout } from './layout'
import { escapeXml, fit, nameLines, treeToSvg } from './printTree'
import type { Person } from './types'

const person = (id: string, first: string, sex: 'M' | 'F'): Person => ({
  id, tree_id: 't', first_names: first, last_name: 'Dupont & Fils', birth_name: '', sex, birth_date: '1900', birth_place: '',
  death_date: '', death_place: '', is_deceased: false, occupation: '', notes: '', photo_document_id: null, wikipedia_url: '',
})

describe('impression de l’arbre', () => {
  it('écrit les noms longs en entier', () => {
    const first = 'Marie Marguerite Antoinette Joséphine dite Louise'
    const lines = nameLines(first, 'DE LA ROCHE-MONTBRUN', 212, 80)
    expect(lines.filter((l) => !l.bold).map((l) => l.text).join(' ')).toBe(first)
    expect(lines.map((l) => l.text).join('')).not.toContain('…')
    expect(lines.reduce((h, l) => h + l.size * 1.25, 0)).toBeLessThanOrEqual(80)
    expect(nameLines('Jean', 'DUPONT', 212, 80).map((l) => l.size)).toEqual([20, 20])
  })

  it('échappe le texte et coupe les noms trop longs', () => {
    expect(escapeXml('<A & B>')).toBe('&lt;A &amp; B&gt;')
    expect(fit('Jean-Baptiste Marie Joseph', 100, 20)).toBe('Jean-Ba…')
    expect(fit('Jean', 100, 20)).toBe('Jean')
  })
  it('met la feuille à la bonne taille et dans le bon sens', () => {
    const persons = [person('a', 'Moi', 'M'), person('p', 'Père', 'M'), person('m', 'Mère', 'F')]
    const index = buildIndex({
      persons,
      parentLinks: [{ tree_id: 't', parent_id: 'p', child_id: 'a' }, { tree_id: 't', parent_id: 'm', child_id: 'a' }],
      unions: [],
    })
    const layout = computeLayout(index, 'a', { ancestors: 1, descendants: 0, placeholders: false })
    const page = treeToSvg(layout, index, { title: 'Famille <Dupont>', subtitle: '', paper: 'A4', footer: '' })
    expect(page.landscape).toBe(true)
    expect(page.svg).toContain('width="841.89" height="595.28"')
    expect(page.svg).toContain('Famille &lt;Dupont&gt;')
    expect(page.svg).toContain('DUPONT &amp; FILS')
    expect(page.cardWidthMm).toBeGreaterThan(28)
  })
})
