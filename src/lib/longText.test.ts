import { describe, expect, it } from 'vitest'
import { blockText, formatText, leadBlocks, siteName, type Block, type LongText } from './longText'

// personnes et lieux inventés
const CHECK = 'Lu par Claude, à vérifier (lecture faite par une IA, pas encore relue par une personne).'
const QUOTE = `« L'an mil huit cent douze, le trois mai, sont comparus Paul Exemple, laboureur, fils de feu Jean, et Anne Modèle, sa future épouse. ${'Lesquels ont requis la célébration du mariage. '.repeat(3)}»`
const ACT = `Mariage de Paul Exemple et Anne Modèle, Villeneuve, 1812 (Archives du Val, 3 E 1, vue 12, https://archives.example.org/vue/12). Transcription (extraits) : ${QUOTE} ; signé Lenoir maire. ${CHECK}`
const FILL = 'Le registre a été lu page à page sans rien trouver de plus sur cette famille. '
const LONG = [
  "Statut : prouvé (vu sur l'acte).",
  'Fils de Jean. Il vivait au moulin.',
  ACT,
  `CE QUI A ÉTÉ CHERCHÉ. ${FILL.repeat(8)}`,
  `Histoire du nom (3/5/2026) : ${FILL.repeat(4)}`,
  '- Avant 1790, « Exemple ».',
  '- Après, « Exemples ».',
  'Autres orthographes : Exemples',
].join('\n')

const all = (t: LongText) => [...t.intro, ...t.facts, ...t.sections.flatMap((s) => [{ type: 'heading', text: s.title } as Block, ...s.blocks])]
const words = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).sort()

describe('formatText', () => {
  it('garde chaque mot', () => {
    for (const text of [LONG, ACT, FILL.repeat(20), 'Un vers\nUn autre\n\nFin', 'a « b', '(1) un (2) deux', '', '- ', '») x (', `(${FILL.repeat(9)}`])
      expect(words(all(formatText(text)).map(blockText).join(' '))).toEqual(words(text))
  })

  it('laisse un texte court tel quel, retours à la ligne compris', () => {
    expect(formatText('Il aimait la pêche.\nEt le jardin.').intro).toEqual([{ type: 'p', parts: [{ kind: 'text', text: 'Il aimait la pêche.\nEt le jardin.' }] }])
  })

  it('range un long texte en parties', () => {
    const t = formatText(LONG)
    expect(t.sections.map((s) => s.title)).toEqual([
      'Mariage de Paul Exemple et Anne Modèle, Villeneuve, 1812',
      'CE QUI A ÉTÉ CHERCHÉ',
      'Histoire du nom (3/5/2026)',
    ])
    expect(t.intro[0]).toMatchObject({ meta: true })
    expect(blockText(t.facts[0])).toBe('Autres orthographes : Exemples')
    expect(t.sections[2].blocks.filter((b) => b.type === 'item')).toHaveLength(2)
  })

  it('met la transcription à part, avec son étiquette', () => {
    const blocks = formatText(ACT).intro
    expect(blocks.find((b) => b.type === 'quote')).toEqual({ type: 'quote', label: 'Transcription (extraits)', text: QUOTE })
    expect(blockText(blocks[blocks.length - 1])).toMatch(/^Signé Lenoir maire/)
  })

  it('reconnaît les adresses, sans la ponctuation qui suit, et la mention « à vérifier »', () => {
    const parts = formatText(ACT).intro.flatMap((b) => (b.type === 'p' ? b.parts : []))
    expect(parts.find((p) => p.kind === 'url')?.text).toBe('https://archives.example.org/vue/12')
    expect(parts.filter((p) => p.kind === 'check')).toHaveLength(1)
    expect(siteName('https://www.example.org/a?b')).toBe('example.org')
  })

  it('coupe un gros paragraphe entre deux phrases, pas après une initiale', () => {
    const blocks = formatText(`${FILL.repeat(3)}D'après M. Durand et B. et P. Lenoir, il partit. ${FILL.repeat(5)}`).intro
    expect(blocks.length).toBeGreaterThan(1)
    for (const b of blocks) {
      expect(blockText(b).length).toBeLessThan(450)
      expect(blockText(b)).toMatch(/\.$/)
      expect(blockText(b)).not.toMatch(/(M|B|P)\.$/)
    }
  })

  it('recolle les lignes coupées à largeur fixe', () => {
    const t = formatText("La comparaison a été refaite en y ajoutant les enfants, les conjoints et aussi les témoins de tous\nces ancêtres.")
    expect(t.intro).toHaveLength(1)
    expect(blockText(t.intro[0])).toContain('de tous ces ancêtres.')
  })

  it('fait une liste de (1) … (2) …', () => {
    expect(formatText('Deux idées : (1) il est parti ; (2) il est resté.').intro.map((b) => b.type)).toEqual(['p', 'item', 'item'])
  })
})

describe('leadBlocks', () => {
  it('ne cache pas un reste trop court', () => {
    const p = (n: number): Block => ({ type: 'p', parts: [{ kind: 'text', text: 'x'.repeat(n) }] })
    expect(leadBlocks([p(500), p(200), p(100)], 600)).toBe(3)
    expect(leadBlocks([p(500), p(200), p(900)], 600)).toBe(2)
  })
})
