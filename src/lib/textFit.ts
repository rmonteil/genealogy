/**
 * Écrire un nom en entier dans un cadre de taille fixe (cartes de l'arbre, étiquettes des lignées) :
 * on choisit la plus grande taille de texte qui le fait tenir, au lieu de le couper par « … ».
 */

export type Measure = (text: string, size: number, bold: boolean) => number

let context: CanvasRenderingContext2D | null | undefined
let family = ''

/** Largeur réelle à l'écran ; hors navigateur (tests), une estimation. */
const measureOnScreen: Measure = (text, size, bold) => {
  if (context === undefined) {
    context = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
    if (context) family = getComputedStyle(document.body).fontFamily
  }
  if (!context) return text.length * size * 0.6
  context.font = `${bold ? 600 : 400} ${size}px ${family}`
  return context.measureText(text).width
}

/** Morceaux que le navigateur peut séparer d'un retour à la ligne : après un espace, un tiret ou une barre. */
const piecesOf = (text: string) => text.match(/[^\s\-/\\]*[-/\\]+|[^\s\-/\\]+|\s+/g) ?? []

/** Lignes occupées par un texte dans une largeur donnée, ou null si un mot est plus large que le cadre. */
export function wrap(text: string, width: number, size: number, bold: boolean, measure: Measure = measureOnScreen): string[] | null {
  const lines: string[] = []
  let line = ''
  for (const piece of piecesOf(text)) {
    if (!piece.trim()) {
      if (line) line += ' '
      continue
    }
    if (line && measure(line + piece, size, bold) <= width) {
      line += piece
      continue
    }
    if (measure(piece, size, bold) > width) return null
    if (line) lines.push(line.trimEnd())
    line = piece
  }
  if (line) lines.push(line.trimEnd())
  return lines
}

export interface Block {
  text: string
  bold?: boolean
  /** taille par rapport à celle du premier bloc (1 par défaut) */
  scale?: number
}

export interface Frame {
  width: number
  height: number
  /** tailles essayées, de la plus grande à la plus petite (px) */
  from: number
  to: number
  /** hauteur de ligne, en proportion de la taille */
  lineHeight: number
}

/** petite marge : le texte affiché n'est pas exactement aussi large que le texte mesuré */
export const SAFETY = 0.97

/** Plus grande taille à laquelle tous les blocs, l'un sous l'autre, tiennent en entier dans le cadre ; null si aucune. */
export function fitText(blocks: Block[], frame: Frame, measure: Measure = measureOnScreen): number | null {
  const width = frame.width * SAFETY
  for (let size = frame.from; size >= frame.to; size -= 1) {
    let height = 0
    for (const b of blocks) {
      if (!b.text) continue
      const s = size * (b.scale ?? 1)
      const lines = wrap(b.text, width, s, b.bold ?? false, measure)
      if (lines === null) {
        height = Infinity
        break
      }
      height += lines.length * s * frame.lineHeight
    }
    if (height <= frame.height) return size
  }
  return null
}
