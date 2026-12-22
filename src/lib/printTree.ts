import { familyName, fullName, lifeSpan, type FamilyIndex } from './family'
import { CARD_H, CARD_W, type TreeLayout } from './layout'
import { fitText, SAFETY, wrap, type Measure } from './textFit'
import { datingText, ticks, tickStep, YEAR_H } from './timeLayout'

/**
 * Dessin de l'arbre à imprimer, en SVG autonome (converti en PDF vectoriel par l'application).
 * Les couleurs sont celles du thème clair (styles/m3.css) : une affiche s'imprime sur fond blanc.
 */

export type PaperSize = 'A4' | 'A3' | 'A2' | 'A1' | 'A0'

/** Dimensions en millimètres (portrait). */
export const PAPERS: Record<PaperSize, [number, number]> = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  A0: [841, 1189],
}

export const PT_PER_MM = 72 / 25.4
export const COLORS = {
  ink: '#191c20',
  inkVariant: '#43474e',
  primary: '#3e5f90',
  line: '#73777f',
  M: { fill: '#d5e3ff', text: '#244777' },
  F: { fill: '#f8d8fe', text: '#553e5d' },
  U: { fill: '#e1e2e9', text: '#43474e' },
}
export const FONT = "Roboto, 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, 'DejaVu Sans', 'Liberation Sans', sans-serif"

export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

/** Coupe un texte trop long pour une largeur donnée (estimation : 0,56 em par caractère). */
export function fit(text: string, width: number, fontSize: number): string {
  const max = Math.floor(width / (fontSize * 0.56))
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`
}

/**
 * Largeur d'un texte sur le papier, estimée large : le PDF utilise la police de l'ordinateur qui le crée,
 * qui n'est pas forcément celle de l'écran.
 */
const onPaper: Measure = (text, size, bold) =>
  [...text].reduce((w, ch) => w + (/\s/.test(ch) ? 0.36 : /\p{Lu}/u.test(ch) ? 0.74 : 0.6), 0) * size * (bold ? 1.08 : 1)

/** Le nom entier, sur plusieurs lignes ou un peu plus petit s'il est long, dans une hauteur donnée. */
export function nameLines(first: string, last: string, width: number, height: number): Array<{ text: string; size: number; bold: boolean }> {
  const blocks = [{ text: first }, { text: last, bold: true }].filter((b) => b.text)
  const size = fitText(blocks, { width, height, from: 20, to: 8, lineHeight: 1.25 }, onPaper) ?? 8
  return blocks.flatMap((b) =>
    (wrap(b.text, width * SAFETY, size, b.bold ?? false, onPaper) ?? [fit(b.text, width, size)]).map((text) => ({ text, size, bold: b.bold ?? false })),
  )
}

/** Titre d'un groupe : raccourci puis plus petit avant d'être coupé. */
function groupTitle(group: number, name: string, width: number): { text: string; size: number } {
  const full = `Groupe ${group} : famille de ${name}`
  if (onPaper(full, 30, true) <= width) return { text: full, size: 30 }
  const short = `Groupe ${group} : ${name}`
  for (let size = 30; size >= 14; size -= 1) if (onPaper(short, size, true) <= width) return { text: short, size }
  return { text: fit(short, width, 14), size: 14 }
}

export interface PrintOptions {
  title: string
  subtitle: string
  paper: PaperSize
  /** pied de page (date d'impression…) */
  footer: string
}

export interface PrintPage {
  svg: string
  /** largeur d'une carte une fois imprimée, en millimètres (pour prévenir si c'est trop petit) */
  cardWidthMm: number
  landscape: boolean
  widthMm: number
  heightMm: number
}

/** Un morceau du dessin et la place qu'il occupe [x, y, largeur, hauteur], en unités de mise en page. */
export interface DrawnItem {
  box: [number, number, number, number]
  svg: string
}

/** Tous les traits puis toutes les cartes, prêts à être posés sur une ou plusieurs feuilles. */
export function drawItems(layout: TreeLayout, index: FamilyIndex): DrawnItem[] {
  const out: DrawnItem[] = []
  for (const t of layout.titles ?? []) {
    const title = groupTitle(t.group, fullName(index.byId.get(t.personId)), Math.max(t.width, CARD_W))
    out.push({
      box: [t.x, t.y - 30, t.width, 38],
      svg: `<text x="${t.x}" y="${t.y}" font-size="${title.size}" font-weight="700" fill="${COLORS.primary}">${escapeXml(title.text)}</text>`,
    })
  }
  for (const e of layout.edges) {
    const pts = e.points.map(([x, y]) => `${x},${y}`).join(' ')
    out.push({
      box: e.box,
      svg: `<polyline points="${pts}" fill="none" stroke="${e.second ? COLORS.primary : COLORS.line}" stroke-width="2" ${e.kind === 'union' ? 'stroke-dasharray="6 4"' : ''}/>`,
    })
  }
  for (const n of layout.nodes) {
    if (!n.personId) continue
    const p = index.byId.get(n.personId)
    if (!p) continue
    const c = COLORS[p.sex] ?? COLORS.U
    const x = n.x - CARD_W / 2
    const y = n.y
    const pad = 14
    const textW = CARD_W - 2 * pad
    const svg: string[] = ['<g>']
    svg.push(
      n.repeat
        ? `<rect x="${x + 1}" y="${y + 1}" width="${CARD_W - 2}" height="${CARD_H - 2}" rx="14" fill="#ffffff" stroke="${c.text}" stroke-width="2" stroke-dasharray="8 6"/>`
        : `<rect x="${x}" y="${y}" width="${CARD_W}" height="${CARD_H}" rx="14" fill="${c.fill}" stroke="${n.isFocus ? COLORS.primary : c.fill}" stroke-width="${n.isFocus ? 4 : 1}"/>`,
    )
    const first = p.first_names || (familyName(p) ? '' : fullName(p))
    const lines: Array<[string, number, string, string]> = [] // texte, taille, graisse, couleur
    const span = lifeSpan(p)
    if (span) lines.push([fit(span, textW, 17), 17, '400', COLORS.inkVariant])
    if (n.repeat) lines.push([n.from ? `voir groupe ${n.from}` : REPEAT_TEXT, 16, '700', COLORS.primary])
    else if (n.next) lines.push([`suite : groupe ${n.next}`, 16, '700', COLORS.primary])
    else if (p.birth_place) lines.push([fit(p.birth_place, textW, 15), 15, '400', COLORS.inkVariant])
    if (n.dating) {
      const when = datingText(n.dating, p)
      lines.push([/\d/.test(when) ? `Naissance : ${when}` : when, 15, '400', COLORS.inkVariant])
    }
    // le nom prend la place que laissent les autres lignes
    const room = CARD_H - 12 - lines.reduce((s, l) => s + l[1] * 1.25, 0)
    const names = nameLines(first, familyName(p).toUpperCase(), textW, room)
    lines.unshift(...names.map((l): [string, number, string, string] => [l.text, l.size, l.bold ? '700' : '400', c.text]))
    const total = lines.reduce((s, l) => s + l[1] * 1.25, 0)
    let ty = y + (CARD_H - total) / 2
    for (const [text, size, weight, color] of lines) {
      ty += size * 1.25
      svg.push(
        `<text x="${n.x}" y="${ty - size * 0.3}" font-size="${size}" font-weight="${weight}" text-anchor="middle" fill="${color}">${escapeXml(text)}</text>`,
      )
    }
    svg.push('</g>')
    out.push({ box: [x, y, CARD_W, CARD_H], svg: svg.join('') })
  }
  return out
}

/** écrit sur une carte de rappel (la personne est dessinée en entier à une autre place) */
export const REPEAT_TEXT = 'déjà sur l’arbre'

/**
 * Arbre selon les dates : une ligne par repère, et l'année écrite au début de chaque feuille.
 * En millimètres : `at` place une hauteur du dessin, `columns` donne le bord gauche des feuilles.
 */
export function drawYears(layout: TreeLayout, scale: number, at: (y: number) => number, width: number, columns: number[]): string {
  if (!layout.scale) return ''
  const { yOf, yearAt } = layout.scale
  const out: string[] = []
  for (const year of ticks(yearAt(0), yearAt(layout.height), tickStep(YEAR_H * scale, 12))) {
    const y = at(yOf(year))
    out.push(`<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="#c4c6d0" stroke-width="0.25"/>`)
    for (const x of columns) out.push(`<text x="${x + 1.5}" y="${y - 0.8}" font-size="3.5" fill="${COLORS.inkVariant}">${year}</text>`)
  }
  return out.join('\n')
}

/** Début d'un SVG à la taille d'une feuille, dessiné en millimètres et déclaré en points. */
export function openSvg(w: number, h: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${(w * PT_PER_MM).toFixed(2)}" height="${(h * PT_PER_MM).toFixed(2)}" viewBox="0 0 ${w} ${h}" font-family="${escapeXml(FONT)}">\n<rect width="${w}" height="${h}" fill="#ffffff"/>`
}

/** Met en page l'arbre sur une feuille : orientation choisie pour que l'arbre soit le plus grand possible. */
export function treeToSvg(layout: TreeLayout, index: FamilyIndex, opts: PrintOptions): PrintPage {
  const [pw, ph] = PAPERS[opts.paper]
  const margin = 12 // mm
  const header = opts.subtitle ? 26 : 18 // mm
  const footer = 8 // mm
  const scaleFor = (w: number, h: number) =>
    Math.min((w - 2 * margin) / layout.width, (h - 2 * margin - header - footer) / layout.height)
  const portrait = scaleFor(pw, ph)
  const landscapeScale = scaleFor(ph, pw)
  const landscape = landscapeScale > portrait
  const [W, H] = landscape ? [ph, pw] : [pw, ph]
  const scale = Math.max(landscape ? landscapeScale : portrait, 0.0001) // mm par unité de mise en page
  const drawnW = layout.width * scale
  const drawnH = layout.height * scale
  const offsetX = (W - drawnW) / 2
  const offsetY = margin + header + (H - 2 * margin - header - footer - drawnH) / 2

  const out: string[] = [openSvg(W, H)]
  const titleSize = Math.min(12, W / 30)
  out.push(
    `<text x="${W / 2}" y="${margin + titleSize * 0.8}" font-size="${titleSize}" font-weight="500" text-anchor="middle" fill="${COLORS.ink}">${escapeXml(opts.title)}</text>`,
  )
  if (opts.subtitle) {
    out.push(
      `<text x="${W / 2}" y="${margin + titleSize * 0.8 + titleSize * 0.75}" font-size="${titleSize * 0.5}" text-anchor="middle" fill="${COLORS.inkVariant}">${escapeXml(opts.subtitle)}</text>`,
    )
  }
  if (layout.scale) out.push(drawYears(layout, scale, (y) => offsetY + y * scale, W, [margin - 4]))
  out.push(`<g transform="translate(${offsetX} ${offsetY}) scale(${scale})">`)
  for (const item of drawItems(layout, index)) out.push(item.svg)
  out.push(`</g>`)
  out.push(
    `<text x="${W - margin}" y="${H - margin + 2}" font-size="${Math.max(2.5, titleSize * 0.3)}" text-anchor="end" fill="${COLORS.inkVariant}">${escapeXml(opts.footer)}</text>`,
  )
  out.push(`</svg>`)
  return { svg: out.join('\n'), cardWidthMm: CARD_W * scale, landscape, widthMm: W, heightMm: H }
}
