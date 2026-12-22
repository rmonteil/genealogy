import { fullName, lifeSpan, type FamilyIndex } from './family'
import { CARD_H, CARD_W, type TreeLayout } from './layout'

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

const PT_PER_MM = 72 / 25.4
const COLORS = {
  ink: '#191c20',
  inkVariant: '#43474e',
  primary: '#3e5f90',
  line: '#73777f',
  M: { fill: '#d5e3ff', text: '#244777' },
  F: { fill: '#f8d8fe', text: '#553e5d' },
  U: { fill: '#e1e2e9', text: '#43474e' },
}
const FONT = "Roboto, 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, 'DejaVu Sans', 'Liberation Sans', sans-serif"

export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

/** Coupe un texte trop long pour une largeur donnée (estimation : 0,56 em par caractère). */
export function fit(text: string, width: number, fontSize: number): string {
  const max = Math.floor(width / (fontSize * 0.56))
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`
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

  // Tout est dessiné en millimètres, puis la feuille est déclarée en points.
  const out: string[] = []
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${(W * PT_PER_MM).toFixed(2)}" height="${(H * PT_PER_MM).toFixed(2)}" viewBox="0 0 ${W} ${H}" font-family="${escapeXml(FONT)}">`,
  )
  out.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`)
  const titleSize = Math.min(12, W / 30)
  out.push(
    `<text x="${W / 2}" y="${margin + titleSize * 0.8}" font-size="${titleSize}" font-weight="500" text-anchor="middle" fill="${COLORS.ink}">${escapeXml(opts.title)}</text>`,
  )
  if (opts.subtitle) {
    out.push(
      `<text x="${W / 2}" y="${margin + titleSize * 0.8 + titleSize * 0.75}" font-size="${titleSize * 0.5}" text-anchor="middle" fill="${COLORS.inkVariant}">${escapeXml(opts.subtitle)}</text>`,
    )
  }
  out.push(`<g transform="translate(${offsetX} ${offsetY}) scale(${scale})">`)
  for (const e of layout.edges) {
    const pts = e.points.map(([x, y]) => `${x},${y}`).join(' ')
    out.push(
      `<polyline points="${pts}" fill="none" stroke="${e.second ? COLORS.primary : COLORS.line}" stroke-width="2" ${e.kind === 'union' ? 'stroke-dasharray="6 4"' : ''}/>`,
    )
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
    out.push(`<g>`)
    out.push(
      `<rect x="${x}" y="${y}" width="${CARD_W}" height="${CARD_H}" rx="14" fill="${c.fill}" stroke="${n.isFocus ? COLORS.primary : c.fill}" stroke-width="${n.isFocus ? 4 : 1}"/>`,
    )
    const first = p.first_names || (p.last_name ? '' : fullName(p))
    const lines: Array<[string, number, string, string]> = [] // texte, taille, graisse, couleur
    if (first) lines.push([fit(first, textW, 20), 20, '400', c.text])
    if (p.last_name) lines.push([fit(p.last_name.toUpperCase(), textW, 21), 21, '700', c.text])
    const span = lifeSpan(p)
    if (span) lines.push([fit(span, textW, 17), 17, '400', COLORS.inkVariant])
    if (p.birth_place) lines.push([fit(p.birth_place, textW, 15), 15, '400', COLORS.inkVariant])
    const total = lines.reduce((s, l) => s + l[1] * 1.25, 0)
    let ty = y + (CARD_H - total) / 2
    for (const [text, size, weight, color] of lines) {
      ty += size * 1.25
      out.push(
        `<text x="${n.x}" y="${ty - size * 0.3}" font-size="${size}" font-weight="${weight}" text-anchor="middle" fill="${color}">${escapeXml(text)}</text>`,
      )
    }
    out.push(`</g>`)
  }
  out.push(`</g>`)
  out.push(
    `<text x="${W - margin}" y="${H - margin + 2}" font-size="${Math.max(2.5, titleSize * 0.3)}" text-anchor="end" fill="${COLORS.inkVariant}">${escapeXml(opts.footer)}</text>`,
  )
  out.push(`</svg>`)
  return { svg: out.join('\n'), cardWidthMm: CARD_W * scale, landscape, widthMm: W, heightMm: H }
}
