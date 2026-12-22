import type { FamilyIndex } from './family'
import { CARD_H, CARD_W, type TreeLayout } from './layout'
import { COLORS, drawItems, drawYears, escapeXml, fit, openSvg, PAPERS } from './printTree'

/**
 * Grand arbre imprimé sur plusieurs feuilles A4, à assembler à la main.
 *
 * Chaque feuille garde 10 mm de marge (aucune imprimante ne va jusqu'au bord) et répète les 10 derniers
 * millimètres de sa voisine. Pour assembler : on coupe la marge de gauche et celle du haut sur les
 * pointillés, puis on colle la feuille sur le bord de la précédente, jusqu'au trait.
 */

export const SHEET_MARGIN = 10
export const OVERLAP = 10
/** au-dessous, les noms sont difficiles à lire (largeur d'une carte imprimée, en mm) */
export const READABLE_CARD = 28
/** au-dessous, on ne propose même pas : rien ne se lit */
const MIN_CARD = 12
/** au-delà, agrandir n'apporte plus rien */
const MAX_CARD = 80
const MAX_SHEETS = 300
/** nombre de feuilles proposé d'emblée, au plus */
const DEFAULT_SHEETS = 40

export type Orientation = 'auto' | 'portrait' | 'landscape'

/** Une façon de découper l'arbre : tant de feuilles en largeur, tant en hauteur, et l'échelle qui les remplit. */
export interface MosaicSize {
  cols: number
  rows: number
  landscape: boolean
  /** millimètres par unité de mise en page */
  scale: number
  cardWidthMm: number
}

export interface MosaicSheet {
  /** numéro imprimé, à partir de 1 ; `null` : feuille vide, qu'on n'imprime pas */
  number: number | null
  row: number
  col: number
}

export interface Mosaic {
  size: MosaicSize
  /** dimensions de l'arbre assemblé, en mm */
  width: number
  height: number
  sheetWidth: number
  sheetHeight: number
  /** pas d'une feuille à la suivante, en mm */
  stepX: number
  stepY: number
  sheets: MosaicSheet[]
  /** feuilles à imprimer (sans le plan) */
  count: number
  /** l'arbre assemblé, d'un seul tenant */
  poster: string
  /** une feuille telle qu'elle sort de l'imprimante */
  sheet: (number: number) => string
  /** la feuille « Plan d'assemblage » ; `null` s'il n'y a qu'une feuille */
  plan: string | null
}

export interface MosaicText {
  title: string
  subtitle: string
  footer: string
}

const sheetSize = (landscape: boolean): [number, number] => (landscape ? [PAPERS.A4[1], PAPERS.A4[0]] : PAPERS.A4)
const inner = (landscape: boolean) => sheetSize(landscape).map((v) => v - 2 * SHEET_MARGIN) as [number, number]
/** longueur couverte par `n` feuilles qui se recouvrent */
const covered = (n: number, length: number) => n * length - (n - 1) * OVERLAP

const titleSize = (width: number) => Math.min(26, Math.max(7, width / 32))
const headerHeight = (width: number, text: MosaicText) => titleSize(width) * (text.subtitle ? 2 : 1.4) + 2
const FOOTER = 6

/** Les découpages utiles, de la plus petite à la plus grande taille : chacun remplit ses feuilles au mieux. */
export function mosaicSizes(layout: TreeLayout, text: MosaicText, orientation: Orientation): MosaicSize[] {
  const all: MosaicSize[] = []
  for (const landscape of [false, true]) {
    if (orientation !== 'auto' && (orientation === 'landscape') !== landscape) continue
    const [iw, ih] = inner(landscape)
    for (let cols = 1; cols <= MAX_SHEETS; cols++) {
      const w = covered(cols, iw)
      for (let rows = 1; cols * rows <= MAX_SHEETS; rows++) {
        const h = covered(rows, ih) - headerHeight(w, text) - FOOTER
        const scale = Math.min(w / layout.width, h / layout.height, MAX_CARD / CARD_W)
        all.push({ cols, rows, landscape, scale, cardWidthMm: scale * CARD_W })
      }
    }
  }
  // à nombre de feuilles égal, le plus grand arbre ; et chaque taille est nettement plus grande que la précédente
  all.sort((a, b) => a.cols * a.rows - b.cols * b.rows || b.scale - a.scale)
  const out: MosaicSize[] = []
  for (const s of all) {
    const last = out[out.length - 1]
    if (!last || s.scale > last.scale * 1.08) out.push(s)
  }
  const visible = out.filter((s) => s.cardWidthMm >= MIN_CARD)
  return visible.length ? visible : out.slice(-1)
}

/** La première taille lisible, sans dépasser un nombre raisonnable de feuilles. Renvoie sa place dans la liste. */
export function defaultSize(sizes: MosaicSize[]): number {
  const readable = sizes.findIndex((s) => s.cardWidthMm >= READABLE_CARD)
  if (readable >= 0 && sizes[readable].cols * sizes[readable].rows <= DEFAULT_SHEETS) return readable
  const reasonable = sizes.filter((s) => s.cols * s.rows <= DEFAULT_SHEETS).length
  return Math.max(0, reasonable - 1)
}

type Rect = [number, number, number, number]
const touches = (a: Rect, b: Rect) => a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1]

const text = (x: number, y: number, size: number, content: string, extra = '') =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${COLORS.ink}" ${extra}>${escapeXml(content)}</text>`

/** Découpe l'arbre en feuilles. */
export function buildMosaic(layout: TreeLayout, index: FamilyIndex, size: MosaicSize, words: MosaicText): Mosaic {
  const { cols, rows, landscape, scale } = size
  const [sheetWidth, sheetHeight] = sheetSize(landscape)
  const [iw, ih] = inner(landscape)
  const [stepX, stepY] = [iw - OVERLAP, ih - OVERLAP]
  const [width, height] = [covered(cols, iw), covered(rows, ih)]
  const header = headerHeight(width, words)
  const x0 = (width - layout.width * scale) / 2
  const y0 = header + (height - header - FOOTER - layout.height * scale) / 2

  // tout le dessin, en millimètres sur l'arbre assemblé
  const ts = Math.min(titleSize(width), (width * 0.95) / Math.max(1, words.title.length * 0.56))
  const ss = Math.min(ts * 0.5, (width * 0.95) / Math.max(1, words.subtitle.length * 0.56))
  const centered = (content: string, y: number, s: number, extra: string) => {
    const half = (content.length * s * 0.6) / 2
    return { box: [width / 2 - half, y - s, half * 2, s * 1.3] as Rect, svg: text(width / 2, y, s, content, `text-anchor="middle" ${extra}`) }
  }
  const labels = [centered(words.title, ts, ts, 'font-weight="500"')]
  if (words.subtitle) labels.push(centered(words.subtitle, ts * 1.75, ss, ''))
  const footerText = {
    box: [width - words.footer.length * 1.8, height - 4, words.footer.length * 1.8, 4] as Rect,
    svg: text(width, height - 1, 3, words.footer, 'text-anchor="end"'),
  }
  const items = drawItems(layout, index).map((i) => ({
    svg: i.svg,
    // un trait n'a pas d'épaisseur dans la mise en page : on lui en donne une
    box: [x0 + i.box[0] * scale - 0.3, y0 + i.box[1] * scale - 0.3, i.box[2] * scale + 0.6, i.box[3] * scale + 0.6] as Rect,
  }))
  const years = drawYears(layout, scale, (y) => y0 + y * scale, width, Array.from({ length: cols }, (_, c) => (c ? c * stepX + OVERLAP : 0)))
  const segments: Rect[] = layout.edges.flatMap((e) =>
    e.points.slice(1).map(([bx, by], i): Rect => {
      const [ax, ay] = e.points[i]
      return [x0 + Math.min(ax, bx) * scale - 0.3, y0 + Math.min(ay, by) * scale - 0.3, Math.abs(bx - ax) * scale + 0.6, Math.abs(by - ay) * scale + 0.6]
    }),
  )
  const cards = layout.nodes.map((n): Rect => [x0 + (n.x - CARD_W / 2) * scale, y0 + n.y * scale, CARD_W * scale, CARD_H * scale])
  const titles = items.slice(0, layout.titles?.length ?? 0).map((i) => i.box)
  const solid = [...segments, ...cards, ...titles, ...labels.map((l) => l.box)]

  const content = (area: Rect | null) => {
    const seen = <T extends { box: Rect }>(list: T[]) => (area ? list.filter((i) => touches(i.box, area)) : list)
    return [
      years,
      ...seen([...labels, footerText]).map((l) => l.svg),
      `<g transform="translate(${x0} ${y0}) scale(${scale})">`,
      ...seen(items).map((i) => i.svg),
      '</g>',
    ].join('\n')
  }

  const areaOf = (row: number, col: number): Rect => [col * stepX, row * stepY, iw, ih]
  const sheets: MosaicSheet[] = []
  let count = 0
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const area = areaOf(row, col)
      const used = solid.some((b) => touches(b, area))
      sheets.push({ row, col, number: used ? ++count : null })
    }
  }
  const at = (row: number, col: number) => (row >= 0 && col >= 0 && row < rows && col < cols ? sheets[row * cols + col].number : null)

  const sheet = (number: number) => {
    const { row, col } = sheets.find((s) => s.number === number)!
    const area = areaOf(row, col)
    const M = SHEET_MARGIN
    const [right, bottom] = [M + iw, M + ih]
    const out = [
      openSvg(sheetWidth, sheetHeight),
      `<clipPath id="feuille"><rect x="${M}" y="${M}" width="${iw}" height="${ih}"/></clipPath>`,
      `<g clip-path="url(#feuille)"><g transform="translate(${M - area[0]} ${M - area[1]})">`,
      content(area),
      '</g></g>',
    ]
    const line = (x1: number, y1: number, x2: number, y2: number, cut: boolean) =>
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${cut ? COLORS.ink : COLORS.line}" stroke-width="${cut ? 0.3 : 0.15}" ${cut ? 'stroke-dasharray="3 2"' : ''}/>`
    const cross = (x: number, y: number) =>
      `<path d="M${x - 2},${y} h4 M${x},${y - 2} v4" stroke="${COLORS.line}" stroke-width="0.2" fill="none"/>`
    const [midX, midY] = [sheetWidth / 2, sheetHeight / 2]
    const [left, up, next, below] = [at(row, col - 1), at(row - 1, col), at(row, col + 1), at(row + 1, col)]
    const upright = (x: number, content: string) => text(x, midY, 3.2, content, `text-anchor="middle" transform="rotate(-90 ${x} ${midY})"`)
    if (left) {
      out.push(line(M, 0, M, sheetHeight, true), upright(M - 2, `Couper sur les pointillés, puis coller sur la feuille ${left}`))
      out.push(cross(M + OVERLAP / 2, M + 25), cross(M + OVERLAP / 2, bottom - 25))
    }
    if (up) {
      out.push(line(0, M, sheetWidth, M, true), text(midX, M - 2, 3.2, `Couper sur les pointillés, puis coller sur la feuille ${up}`, 'text-anchor="middle"'))
      out.push(cross(M + 25, M + OVERLAP / 2), cross(right - 25, M + OVERLAP / 2))
    }
    if (next) {
      out.push(line(right - OVERLAP, M, right - OVERLAP, bottom, false), upright(right + 4.5, `La feuille ${next} se colle ici, jusqu’au trait`))
      out.push(cross(right - OVERLAP / 2, M + 25), cross(right - OVERLAP / 2, bottom - 25))
    }
    if (below) {
      out.push(line(M, bottom - OVERLAP, right, bottom - OVERLAP, false))
      out.push(cross(M + 25, bottom - OVERLAP / 2), cross(right - 25, bottom - OVERLAP / 2))
    }
    if (count > 1) {
      out.push(text(M + 2, bottom + 4.2, 3.4, `Feuille ${number} sur ${count} (rangée ${row + 1}, colonne ${col + 1})`, 'font-weight="700"'))
      if (below) out.push(text(right - 2, bottom + 4.2, 3.2, `La feuille ${below} se colle ici, jusqu’au trait`, 'text-anchor="end"'))
    }
    out.push('</svg>')
    return out.join('\n')
  }

  const mosaic = { size, width, height, sheetWidth, sheetHeight, stepX, stepY, sheets, count, sheet }
  return {
    ...mosaic,
    poster: [openSvg(width, height), content(null), '</svg>'].join('\n'),
    plan: count > 1 ? drawPlan(mosaic, cards, words) : null,
  }
}

/** « 1,8 m », « 75 cm » */
export function length(mm: number): string {
  return mm >= 1000 ? `${(mm / 1000).toFixed(1).replace('.', ',')} m` : `${Math.round(mm / 10)} cm`
}

/** Feuille à garder à côté de soi : où va chaque feuille, et comment les coller. */
function drawPlan(m: Omit<Mosaic, 'poster' | 'plan'>, cards: Rect[], words: MosaicText): string {
  const [W, H] = [m.sheetWidth, m.sheetHeight]
  const left = 15
  const width = W - 2 * left
  const blanks = m.sheets.length - m.count
  const steps = [
    'Imprimez à la « taille réelle » (ou 100 %), sur une seule face.',
    'Posez les feuilles sur une grande table, comme sur le dessin ci-dessous.',
    'Sur chaque feuille, coupez la marge de gauche et celle du haut là où il y a des pointillés.',
    'Collez rangée par rangée, de gauche à droite : chaque feuille se pose sur le bord de la précédente, jusqu’au trait.',
    'Collez ensuite les rangées l’une sous l’autre. Les petites croix doivent se superposer.',
    ...(blanks ? [`Les cases grises sont vides : ${blanks > 1 ? `ces ${blanks} feuilles ne sont pas imprimées` : 'cette feuille n’est pas imprimée'}.`] : []),
  ]
  const out = [openSvg(W, H)]
  let y = 22
  out.push(text(left, y, 8, 'Plan d’assemblage', 'font-weight="500"'))
  y += 8
  out.push(text(left, y, 4.5, fit(words.title, width, 4.5)))
  y += 6.5
  out.push(text(left, y, 4.2, `${m.count} feuilles A4. Une fois assemblé : ${length(m.width)} de large, ${length(m.height)} de haut.`))
  y += 3
  steps.forEach((s, i) => {
    const lines = wrap(s, Math.floor((width - 8) / (4.2 * 0.5)))
    y += 7
    out.push(text(left, y, 4.2, `${i + 1}.`, 'font-weight="700"'))
    lines.forEach((l, k) => {
      if (k) y += 5.4
      out.push(text(left + 8, y, 4.2, l))
    })
  })
  y += 8
  // chaque feuille est dessinée sans son recouvrement : les cases se touchent
  const gw = m.size.cols * m.stepX + OVERLAP
  const gh = m.size.rows * m.stepY + OVERLAP
  const k = Math.min(width / gw, (H - y - 15) / gh)
  const gx = left + (width - gw * k) / 2
  out.push(`<g transform="translate(${gx} ${y}) scale(${k})">`)
  const cell = (s: MosaicSheet): Rect => [
    s.col * m.stepX, s.row * m.stepY,
    m.stepX + (s.col === m.size.cols - 1 ? OVERLAP : 0), m.stepY + (s.row === m.size.rows - 1 ? OVERLAP : 0),
  ]
  for (const s of m.sheets) if (!s.number) out.push(rect(cell(s), '#dcdde4'))
  for (const b of cards) out.push(rect(b, '#b9cdec'))
  for (const s of m.sheets) {
    const [x, cy, w, h] = cell(s)
    out.push(`<rect x="${x}" y="${cy}" width="${w}" height="${h}" fill="none" stroke="${COLORS.ink}" stroke-width="${0.3 / k}"/>`)
    if (!s.number) continue
    const size = Math.min(12 / k, w * 0.5, h * 0.5)
    // halo blanc : le numéro reste lisible par-dessus les cartes
    const place = `x="${x + w / 2}" y="${cy + h / 2 + size * 0.36}" font-size="${size}" font-weight="700" text-anchor="middle"`
    out.push(`<text ${place} fill="#ffffff" stroke="#ffffff" stroke-width="${size * 0.18}" stroke-linejoin="round">${s.number}</text>`)
    out.push(`<text ${place} fill="${COLORS.ink}">${s.number}</text>`)
  }
  out.push('</g></svg>')
  return out.join('\n')
}

const rect = ([x, y, w, h]: Rect, fill: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`

/** Coupe un texte en lignes d'au plus `max` caractères. */
function wrap(s: string, max: number): string[] {
  const out: string[] = []
  for (const word of s.split(' ')) {
    const last = out[out.length - 1]
    if (last !== undefined && last.length + 1 + word.length <= max) out[out.length - 1] = `${last} ${word}`
    else out.push(word)
  }
  return out
}
