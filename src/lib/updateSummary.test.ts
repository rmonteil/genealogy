import { describe, expect, it } from 'vitest'
import type { UpdateSummary } from './api'
import { joinFr, updateIntro, updateParts } from './updateSummary'

const base: UpdateSummary = {
  persons: 10, matched: 8, completed: 0, added: 2, links: 1, unions: 0, documents: 0, sources: 0, citations: 3, readings: 0, highlights: 0, residences: 0, personal_notes: 0, leads: 0, corrected_texts: 0,
  differences: [], replaced: false, uncertain: [], duplicate_documents: 0, skipped_links: [],
}

describe('bilan de mise à jour', () => {
  it('liste ce qui arrive', () => {
    expect(updateParts(base)).toEqual(['2 nouvelles personnes', 'un lien de parenté', '3 sources citées sur les fiches'])
    expect(joinFr(['a', 'b', 'c'])).toBe('a, b et c')
  })
  it('annonce les personnes à comparer', () => {
    const u = { id: 'a', name: 'Elio Rossi', other_id: 'b', other_name: 'Aldo Rossi' }
    expect(updateIntro({ ...base, uncertain: [u] })).toContain('Une personne ajoutée ressemble à une fiche déjà là')
    expect(updateIntro({ ...base, uncertain: [u, u] })).toContain('2 personnes ajoutées ressemblent')
    expect(updateIntro(base)).not.toContain('ressembl')
  })
  it('explique les différences gardées', () => {
    const t = updateIntro({ ...base, differences: [{ person: 'Jean', field: 'Profession', here: 'a', backup: 'b' }] })
    expect(t).toContain('Sur 10 personnes')
    expect(t).toContain('Une information diffère')
    expect(t).toContain('les vôtres sont gardées')
  })
})
