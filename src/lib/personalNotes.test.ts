import { describe, expect, it } from 'vitest'
import { describeRows, groupLines, type RowChange } from './changes'

const sources = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('notes personnelles', () => {
  it('ne sont lues que par la fiche', () => {
    // un rapport, une impression ou un texte pour l'IA qui les lirait les ferait sortir de l'application
    const readers = Object.keys(sources).filter((f) => !f.includes('.test.') && /loadPersonalNote|'personal_note'/.test(sources[f]))
    expect(readers.map((f) => f.split('/').pop()).sort()).toEqual(['api.ts', 'personalNotes.tsx'])
  })

  it('ont une phrase claire dans l’aperçu et l’historique', () => {
    const row = (before: string | null, after: string | null): RowChange => {
      const v = (text: string | null) => (text === null ? null : { tree_id: 't', person_id: 'p', text })
      return { tbl: 'personal_notes', op: before === null ? 'insert' : after === null ? 'delete' : 'update', key: { person_id: 'p' }, before: v(before), after: v(after) }
    }
    const [add] = describeRows([row(null, 'À revoir')])
    expect(add).toMatchObject({ kind: 'add', title: 'Notes personnelles sur une personne', fields: [{ label: 'Texte', before: '', after: 'À revoir' }] })
    const [gone] = describeRows([row('À revoir', null)])
    expect(gone).toMatchObject({ kind: 'remove', title: 'Notes personnelles effacées : une personne' })
    expect(groupLines([add, add])[0].title).toBe('2 notes personnelles')
  })
})
