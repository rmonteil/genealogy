/**
 * Arbre « selon les dates » : la hauteur d'une carte est l'année de naissance (le haut de la carte tombe
 * sur l'année), au lieu d'une rangée par génération. Les plus anciens sont donc toujours les plus hauts.
 */
import type { BirthYear } from './birthYears'
import type { FamilyIndex } from './family'
import type { Person } from './types'
import {
  CARD_H, CARD_W, H_GAP, MARGIN, V_GAP, buildLineage, generationsOf, heightOfNode, linkDrawnTwice, linkLeads, normalize, siblingEdge, siblingParents,
  type ANode, type DNode, type Dating, type LayoutEdge, type LayoutNode, type LayoutOptions, type TreeLayout,
} from './layout'

/** hauteur d'une année, à l'échelle 1 (davantage si les cartes sont plus hautes) : un parent né 16 ans avant son enfant tient juste au-dessus de lui */
export const YEAR_H = 10
/** place minimale pour le trait entre une carte et celle de son enfant */
const LINE_ROOM = 20
/** hauteur du coude d'un trait au-dessus de l'enfant */
const ELBOW = 38
/** décalage toléré (années) avant de signaler des dates incompatibles : date sûre, date « vers » */
const TOLERANCE = { known: 3, approx: 5 }
/** vide gardé sous une carte avant une carte d'une autre branche */
const PAD = 24

/** Place occupée par une branche : bords gauche et droit par tranche de hauteur. */
export class Contour {
  static readonly BAND = 20
  readonly bands = new Map<number, [number, number]>()

  add(left: number, right: number, top: number, bottom: number) {
    for (let b = Math.floor(top / Contour.BAND); b * Contour.BAND < bottom; b++) this.band(b, left, right)
  }
  private band(b: number, left: number, right: number) {
    const e = this.bands.get(b)
    if (!e) this.bands.set(b, [left, right])
    else {
      e[0] = Math.min(e[0], left)
      e[1] = Math.max(e[1], right)
    }
  }
  merge(o: Contour, dx: number) {
    for (const [b, [l, r]] of o.bands) this.band(b, l + dx, r + dx)
  }
  shift(dx: number) {
    for (const e of this.bands.values()) {
      e[0] += dx
      e[1] += dx
    }
  }
  /** de combien pousser `o` vers la droite pour qu'il ne touche pas cette branche (-Infinity : jamais à la même hauteur) */
  clear(o: Contour) {
    let at = -Infinity
    for (const [b, [l]] of o.bands) {
      const mine = this.bands.get(b)
      if (mine) at = Math.max(at, mine[1] - l + H_GAP)
    }
    return at
  }
  /** bords gauche et droit entre deux hauteurs */
  extent(top: number, bottom: number): [number, number] {
    const out: [number, number] = [Infinity, -Infinity]
    for (let b = Math.floor(top / Contour.BAND); b * Contour.BAND < bottom; b++) {
      const e = this.bands.get(b)
      if (!e) continue
      out[0] = Math.min(out[0], e[0])
      out[1] = Math.max(out[1], e[1])
    }
    return out
  }
}

const HALF = CARD_W / 2

/** `null` quand personne n'est datable autour de `focusId` : il n'y a pas d'échelle à montrer. */
export function computeTimeLayout(
  index: FamilyIndex,
  focusId: string,
  opts: Omit<LayoutOptions, 'placeholders'>,
  years: Map<string, BirthYear>,
): TreeLayout | null {
  const origin = years.get(focusId)?.year
  if (origin === undefined) return null
  const { aRoot, dRoot, siblings, hidden, foldedUp, foldedDown, drawnLeads } = buildLineage(index, focusId, { ...opts, placeholders: false })

  const heightOf = (n: ANode | DNode) => opts.heightOf?.(n) ?? CARD_H
  const beside = [...siblings.left, ...siblings.right]
  // cartes plus hautes (lieux, métiers) : les années s'écartent d'autant, sinon un jeune parent serait décalé à tort
  const tallestA = (n: ANode): number => n.parents.reduce((h, p) => Math.max(h, tallestA(p)), heightOf(n))
  const tallestD = (n: DNode): number => Math.max(heightOf(n), ...n.partners.map(heightOf), ...n.children.map(tallestD))
  const yearH = (YEAR_H * (Math.max(tallestA(aRoot), tallestD(dRoot), ...beside.map(heightOf)) + LINE_ROOM)) / (CARD_H + LINE_ROOM)

  // hauteurs, à partir de l'année de naissance de la personne centrale (0)
  /** naissance d'une personne, ou d'une piste (toujours donnée quand la personne centrale est datée) */
  const birthOf = (n: ANode | DNode): BirthYear => (n.lead ? n.lead.birth ?? { year: origin, kind: 'estimated' } : years.get(n.personId!)!)
  const wanted = (n: ANode | DNode) => (birthOf(n).year - origin) * yearH
  const top = new Map<ANode | DNode, number>()
  const placeA = (n: ANode, y: number) => {
    top.set(n, y)
    for (const p of n.parents) placeA(p, Math.min(wanted(p), y - heightOf(p) - LINE_ROOM))
  }
  placeA(aRoot, 0)
  const isParent = (parent: DNode, child: DNode) => (index.parentsOf.get(child.personId ?? '') ?? []).includes(parent.personId ?? '')
  const placeD = (n: DNode, y: number) => {
    top.set(n, y)
    for (const p of n.partners) top.set(p, wanted(p))
    for (const c of n.children) {
      const other = n.partners.find((p) => isParent(p, c))
      const above = Math.max(y + heightOf(n), other ? top.get(other)! + heightOf(other) : -Infinity)
      placeD(c, Math.max(wanted(c), above + LINE_ROOM))
    }
  }
  placeD(dRoot, 0)
  const lowestOf = (parents: ANode[]) => Math.max(...parents.map((p) => top.get(p)! + heightOf(p)))
  for (const s of beside) top.set(s, Math.max(wanted(s), lowestOf(siblingParents(index, aRoot, s)) + LINE_ROOM))
  /** hauteur du trait au-dessus de plusieurs enfants, sous leurs parents */
  const lineOver = (kids: Array<ANode | DNode>, parents: ANode[]) => {
    const low = lowestOf(parents)
    // le trait des cadets passe au-dessus d'un conjoint plus âgé, sauf s'il a presque l'âge des parents
    const mates = siblings.right.length ? dRoot.partners.filter((p) => top.get(p)! >= low + LINE_ROOM) : []
    const first = Math.min(...[...kids, ...mates].map((k) => top.get(k)!))
    return first - Math.min(ELBOW, (first - low) / 2)
  }
  const own = beside.filter((s) => !s.only)
  const bus = own.length ? lineOver([aRoot, ...own], aRoot.parents) : undefined
  // un demi-frère a son propre trait, au-dessus de tous ceux qu'il longe, jamais confondu avec le trait commun
  const laneOf = (s: DNode) => {
    if (!s.only) return bus!
    const row = (s.only === 'father' ? siblings.left : siblings.right).filter((o) => !o.only || o.only === s.only)
    const y = lineOver([aRoot, ...row], siblingParents(index, aRoot, s))
    const common = bus ?? elbowA(aRoot)
    return aRoot.parents.length > 1 && Math.abs(y - common) < 8 ? common - 8 : y
  }

  const nodes: LayoutNode[] = []
  const edges: LayoutEdge[] = []
  const dating = (n: ANode | DNode, y: number): Dating | undefined => {
    const { year, kind } = birthOf(n)
    if (kind === 'estimated') return { kind, year: Math.round(origin + y / yearH) }
    if (Math.abs(wanted(n) - y) > TOLERANCE[kind] * yearH) return { kind: 'shifted', year }
    return kind === 'approx' ? { kind, year } : undefined
  }
  const edge = (key: string, kind: LayoutEdge['kind'], ends: Array<ANode | DNode>, points: LayoutEdge['points']) =>
    edges.push({
      key, kind, points,
      persons: ends.flatMap((n) => n.personId ?? []),
      lead: ends.find((n) => n.lead)?.lead!.id,
      box: [0, 0, 0, 0],
    })

  // ---------- Ancêtres : de haut en bas, chaque branche au plus près de sa voisine ----------
  /** place des parents par rapport à leur enfant */
  const offset = new Map<ANode | DNode, number>()
  const elbowA = (n: ANode) => {
    if (n === aRoot && bus !== undefined) return bus
    const y = top.get(n)!
    const lowest = Math.max(...n.parents.map((p) => top.get(p)! + heightOf(p)))
    return y - Math.min(ELBOW, (y - lowest) / 2)
  }
  const spreadA = (n: ANode, bottom: number): Contour => {
    const y = top.get(n)!
    const own = new Contour()
    // la colonne reste libre jusqu'au trait qui rejoint l'enfant
    own.add(-HALF, HALF, foldedUp(n) ? y - V_GAP - CARD_H : y, Math.max(y + heightOf(n) + PAD, bottom))
    if (!n.parents.length) return own
    const elbow = elbowA(n)
    const all = new Contour()
    const pos: number[] = []
    for (const p of n.parents) {
      const c = spreadA(p, elbow)
      // jamais l'un au-dessus de l'autre : le père reste à gauche de la mère
      const at = pos.length ? Math.max(pos[pos.length - 1] + CARD_W + H_GAP, all.clear(c)) : 0
      pos.push(at)
      all.merge(c, at)
    }
    const mid = (pos[0] + pos[pos.length - 1]) / 2
    n.parents.forEach((p, i) => offset.set(p, pos[i] - mid))
    all.shift(-mid)
    all.merge(own, 0)
    return all
  }
  const above = spreadA(aRoot, 0)

  const walkA = (n: ANode, x: number) => {
    const y = top.get(n)!
    if (n.gen > 0) {
      nodes.push({
        key: n.key, x, y, h: heightOf(n), generation: -n.gen, personId: n.personId, lead: n.lead?.id, leadFlipped: n.lead?.flipped,
        moreUp: n.folded && n.personId ? hidden(n.personId, index.parentsOf) : undefined,
        dating: dating(n, y),
      })
    }
    for (const p of n.parents) {
      const px = x + offset.get(p)!
      const elbow = elbowA(n)
      edge(`e${p.key}`, 'parent', [n, p], [[x, y], [x, elbow], [px, elbow], [px, top.get(p)! + heightOf(p)]])
      walkA(p, px)
    }
  }
  walkA(aRoot, 0)

  // ---------- Descendants ----------
  /** les enfants partent du trait d'union avec leur autre parent : un coude par couple */
  const elbowD = (n: DNode, other: DNode | undefined) => {
    const kids = n.children.filter((c) => n.partners.find((p) => isParent(p, c)) === other)
    const first = Math.min(...kids.map((c) => top.get(c)!))
    const lowest = Math.max(top.get(n)! + heightOf(n), other ? top.get(other)! + heightOf(other) : -Infinity)
    return first - Math.min(ELBOW, (first - lowest) / 2)
  }
  const otherParent = (n: DNode, c: DNode) => n.partners.find((p) => isParent(p, c))

  const spreadD = (n: DNode, columnTop: number, obstacles?: Contour): Contour => {
    const y = top.get(n)!
    const all = new Contour()
    const pos: number[] = []
    for (const c of n.children) {
      const sub = spreadD(c, elbowD(n, otherParent(n, c)))
      const at = pos.length ? Math.max(pos[pos.length - 1] + H_GAP, all.clear(sub)) : 0
      pos.push(at)
      all.merge(sub, at)
    }
    // la personne et ses conjoints au-dessus du milieu des enfants, si rien n'y est déjà (gendre plus âgé…)
    let x = pos.length ? (pos[0] + pos[pos.length - 1]) / 2 - (n.partners.length * (CARD_W + H_GAP)) / 2 : 0
    const bottom = y + heightOf(n) + PAD
    const [l, r] = all.extent(y, bottom)
    if (l - H_GAP < x + HALF && r + H_GAP > x - HALF) x = l - H_GAP - HALF
    n.children.forEach((c, i) => offset.set(c, pos[i] - x))
    all.shift(-x)
    if (obstacles) all.merge(obstacles, 0)
    all.add(-HALF, HALF, Math.min(y, columnTop), foldedDown(n) ? y + heightOf(n) + V_GAP + CARD_H : bottom)
    let last = 0
    for (const p of n.partners) {
      const py = top.get(p)!
      last = Math.max(last + CARD_W + H_GAP, all.extent(py, py + heightOf(p) + PAD)[1] + H_GAP + HALF)
      offset.set(p, last)
      all.add(last - HALF, last + HALF, py, py + heightOf(p) + PAD)
      // le trait d'union passe entre les deux cartes
      const join = last - HALF - H_GAP / 2
      all.add(join, join, Math.min(y, py) + CARD_H / 2, Math.max(y, py) + CARD_H / 2)
    }
    return all
  }
  const around = spreadD(dRoot, 0, above)

  const walkD = (n: DNode, x: number) => {
    const y = top.get(n)!
    nodes.push({
      key: n.key, x, y, h: heightOf(n), generation: n.gen, personId: n.personId, lead: n.lead?.id, leadFlipped: n.lead?.flipped, isFocus: n === dRoot,
      moreDown: n.folded && n.personId ? hidden(n.personId, index.childrenOf) : undefined,
      dating: dating(n, y),
    })
    /** milieu de l'espace à gauche d'un conjoint : le trait d'union et celui des enfants y passent */
    const joinOf = (p: DNode) => x + offset.get(p)! - HALF - H_GAP / 2
    for (const p of n.partners) {
      const px = x + offset.get(p)!
      const py = top.get(p)!
      nodes.push({ key: p.key, x: px, y: py, h: heightOf(p), generation: n.gen, personId: p.personId, lead: p.lead?.id, leadFlipped: p.lead?.flipped, dating: dating(p, py) })
      const join = joinOf(p)
      edge(`u${p.key}`, 'union', [n, p], [
        [x + HALF, y + CARD_H / 2], [join, y + CARD_H / 2], [join, py + CARD_H / 2], [px - HALF, py + CARD_H / 2],
      ])
    }
    for (const c of n.children) {
      const other = otherParent(n, c)
      const from: [number, number] = other ? [joinOf(other), Math.max(y, top.get(other)!) + CARD_H / 2] : [x, y + heightOf(n)]
      const elbow = elbowD(n, other)
      const cx = x + offset.get(c)!
      edge(`e${c.key}`, 'parent', [n, c], [from, [from[0], elbow], [cx, elbow], [cx, top.get(c)!]])
      walkD(c, cx)
    }
  }
  walkD(dRoot, 0)

  // ---------- Frères et sœurs : de part et d'autre, là où rien n'est dessiné entre leur carte et leur trait ----------
  for (const [side, row] of [[-1, siblings.left], [1, siblings.right]] as const) {
    let last = 0
    for (const s of row) {
      const y = top.get(s)!
      const lane = laneOf(s)
      const [l, r] = around.extent(lane, y + heightOf(s) + PAD)
      last = side < 0 ? Math.min(last - CARD_W - H_GAP, l - H_GAP - HALF) : Math.max(last + CARD_W + H_GAP, r + H_GAP + HALF)
      s.x = last
      nodes.push({ key: s.key, x: last, y, h: heightOf(s), generation: 0, personId: s.personId, dating: dating(s, y) })
      for (const p of siblingParents(index, aRoot, s)) {
        edges.push(siblingEdge(s, { ...p, x: offset.get(p)! }, y, lane, top.get(p)! + heightOf(p)))
      }
    }
  }
  linkDrawnTwice(index, nodes, edges)
  linkLeads(drawnLeads, nodes, edges)

  // ---------- Assemblage ----------
  let first = Infinity
  let last = -Infinity
  for (const n of nodes) {
    first = Math.min(first, n.moreUp ? n.y - V_GAP - CARD_H : n.y)
    last = Math.max(last, n.y + heightOfNode(n) + (n.moreDown ? V_GAP + CARD_H : 0))
  }
  const { width } = normalize(nodes, edges, first)
  const focus = nodes.find((n) => n.isFocus)!
  const zero = focus.y
  return {
    nodes,
    edges,
    width,
    height: last - first + MARGIN * 2,
    focusX: focus.x,
    focusY: focus.y,
    persons: nodes.filter((n) => n.personId).length,
    generations: generationsOf(nodes),
    scale: { yOf: (year) => zero + (year - origin) * yearH, yearAt: (y) => origin + (y - zero) / yearH },
  }
}

/** Ce qu'on écrit sur une carte dont la place n'est pas une date sûre. */
export function datingText({ kind, year }: Dating, person: Person): string {
  if (kind === 'approx') return `vers ${year}`
  if (kind === 'shifted') return 'Dates à vérifier'
  // personne peut-être vivante : on n'écrit pas d'âge deviné
  if (!person.is_deceased && year > new Date().getFullYear() - 100) return 'Sans date'
  return `${year} ?`
}

/** Écart entre deux repères de l'axe : assez de place pour lire les années, quel que soit le zoom. */
export function tickStep(pxPerYear: number, minPx = 56): number {
  return [10, 20, 50, 100, 200].find((s) => s * pxPerYear >= minPx) ?? 500
}

/** Années à écrire sur l'axe, du haut au bas du dessin, sans dépasser l'année en cours. */
export function ticks(from: number, to: number, step: number, now = new Date().getFullYear()): number[] {
  const out: number[] = []
  for (let y = Math.ceil(from / step) * step; y <= Math.min(to, now); y += step) out.push(y)
  return out
}
