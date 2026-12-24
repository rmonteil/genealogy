import { childrenSorted, orderedParents, type FamilyIndex } from './family'
import { SOSA_MAX_GENERATIONS } from './sosa'

/**
 * Disposition compacte, de gauche à droite, pour les vues « sablier » et « descendance » :
 * une colonne par génération, de petites étiquettes plutôt que de grandes cartes,
 * pour voir beaucoup de générations d'un coup.
 * Les ancêtres partent vers la gauche (père au-dessus, mère en dessous), les descendants vers la droite.
 */

export const BOX_W = 280
export const BOX_H = 96
const COL = BOX_W + 56
const ROW = BOX_H + 14
const MARGIN = 32

export interface ChartBox {
  key: string
  personId: string
  /** coin haut gauche */
  x: number
  y: number
  /** génération relative : négative = ancêtres, 0 = personne centrale, positive = descendants */
  generation: number
  /** numéro Sosa (ancêtres et personne centrale) */
  sosa?: number
  /** numéro d'Aboville (descendants) */
  aboville?: string
  /** des ancêtres connus ne sont pas affichés (au-delà de la limite) */
  moreAncestors?: boolean
  /** des descendants connus ne sont pas affichés */
  moreDescendants?: boolean
}

export interface ChartLink {
  key: string
  /** chemin SVG */
  d: string
  /** rectangle englobant [x, y, largeur, hauteur], pour ne dessiner que les traits visibles */
  box: [number, number, number, number]
  /** les deux personnes reliées */
  persons: [string, string]
}

export interface ChartLayout {
  boxes: ChartBox[]
  links: ChartLink[]
  width: number
  height: number
  /** centre de la personne centrale */
  focusX: number
  focusY: number
}

interface TNode {
  personId: string
  key: string
  sosa?: number
  aboville?: string
  kids: TNode[]
  more: boolean
  y: number
}

/** Place les feuilles les unes sous les autres et centre chaque parent sur ses enfants. */
function placeTree(root: TNode): number {
  let cursor = 0
  const place = (n: TNode) => {
    if (!n.kids.length) {
      n.y = cursor
      cursor += ROW
      return
    }
    n.kids.forEach(place)
    n.y = (n.kids[0].y + n.kids[n.kids.length - 1].y) / 2
  }
  place(root)
  return cursor
}

export function computeChart(
  index: FamilyIndex,
  focusId: string,
  opts: { ancestors: number; descendants: number },
): ChartLayout {
  // ---------- ancêtres (une personne peut apparaître deux fois : implexe) ----------
  const buildA = (personId: string, gen: number, sosa: number, path: Set<string>): TNode => {
    const node: TNode = { personId, key: `a${sosa}`, sosa, kids: [], more: false, y: 0 }
    const [father, mother] = orderedParents(index, personId)
    const parents = [
      [father, sosa * 2],
      [mother, sosa * 2 + 1],
    ] as const
    for (const [pid, s] of parents) {
      if (!pid || path.has(pid)) continue
      if (gen >= opts.ancestors) {
        node.more = true
        continue
      }
      node.kids.push(buildA(pid, gen + 1, s, new Set(path).add(pid)))
    }
    return node
  }
  const aRoot = buildA(focusId, 0, 1, new Set([focusId]))

  // ---------- descendants ----------
  const seen = new Set<string>([focusId])
  const buildD = (personId: string, gen: number, aboville: string): TNode => {
    const node: TNode = { personId, key: `d${aboville}`, aboville, kids: [], more: false, y: 0 }
    let i = 0
    for (const cid of childrenSorted(index, personId)) {
      if (seen.has(cid)) continue
      if (gen >= opts.descendants) {
        node.more = true
        break
      }
      seen.add(cid)
      i += 1
      node.kids.push(buildD(cid, gen + 1, `${aboville}.${i}`))
    }
    return node
  }
  const dRoot = buildD(focusId, 0, '1')

  const aHeight = placeTree(aRoot)
  const dHeight = placeTree(dRoot)
  // aligne la personne centrale des deux côtés
  const aShift = Math.max(0, dRoot.y - aRoot.y)
  const dShift = Math.max(0, aRoot.y - dRoot.y)
  const depth = (n: TNode): number => n.kids.reduce((m, k) => Math.max(m, depth(k) + 1), 0)
  const aDepth = depth(aRoot)
  const dDepth = depth(dRoot)

  const boxes: ChartBox[] = []
  const links: ChartLink[] = []
  const xOf = (generation: number) => MARGIN + (aDepth + generation) * COL
  const link = (key: string, persons: [string, string], x1: number, y1: number, x2: number, y2: number) => {
    const mid = (x1 + x2) / 2
    const box: ChartLink['box'] = [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)]
    links.push({ key, persons, d: `M${x1},${y1} H${mid} V${y2} H${x2}`, box })
  }

  const walk = (n: TNode, generation: number, shift: number, dir: -1 | 1) => {
    const x = xOf(generation)
    const y = MARGIN + n.y + shift
    if (generation !== 0 || dir === 1) {
      boxes.push({
        key: n.key,
        personId: n.personId,
        x,
        y,
        generation,
        sosa: generation === 0 ? 1 : n.sosa,
        aboville: n.aboville,
        moreAncestors: dir === -1 ? n.more : generation === 0 && aRoot.more,
        moreDescendants: dir === 1 && n.more,
      })
    }
    for (const k of n.kids) {
      const kx = xOf(generation + dir)
      const ky = MARGIN + k.y + shift
      if (dir === -1) link(`l${k.key}`, [n.personId, k.personId], x, y + BOX_H / 2, kx + BOX_W, ky + BOX_H / 2)
      else link(`l${k.key}`, [n.personId, k.personId], x + BOX_W, y + BOX_H / 2, kx, ky + BOX_H / 2)
      walk(k, generation + dir, shift, dir)
    }
  }
  walk(aRoot, 0, aShift, -1)
  walk(dRoot, 0, dShift, 1)

  const focus = boxes.find((b) => b.generation === 0)!
  return {
    boxes,
    links,
    width: MARGIN * 2 + (aDepth + dDepth) * COL + BOX_W,
    height: MARGIN * 2 + Math.max(aHeight + aShift, dHeight + dShift) - (ROW - BOX_H),
    focusX: focus.x + BOX_W / 2,
    focusY: focus.y + BOX_H / 2,
  }
}

// ---------- Éventail ----------

/** Ouverture de l'éventail, en degrés (le reste du cercle est laissé libre en bas). */
export const FAN_SPAN = 240

export interface FanSlot {
  sosa: number
  /** 1 = personne centrale */
  generation: number
  personId: string | null
  /** angles en degrés, 0 = en haut, sens des aiguilles d'une montre */
  start: number
  end: number
  inner: number
  outer: number
}

/** Rayons de chaque anneau : les premiers plus larges pour y écrire les noms en entier. */
export function fanRadii(generations: number): number[] {
  const radii = [0, 80]
  const widths = [0, 0, 95, 95, 90, 120, 120, 105, 90]
  for (let g = 2; g <= generations; g++) radii.push(radii[g - 1] + (widths[g] ?? 80))
  return radii
}

/** Cases de l'éventail, toutes (même vides), génération par génération. */
export function computeFan(index: FamilyIndex, rootId: string, generations: number): FanSlot[] {
  const radii = fanRadii(generations)
  const slots: FanSlot[] = [
    { sosa: 1, generation: 1, personId: rootId, start: 0, end: 360, inner: 0, outer: radii[1] },
  ]
  let level: Array<string | null> = [rootId]
  for (let g = 2; g <= generations; g++) {
    const next: Array<string | null> = []
    for (const pid of level) {
      const [f, m] = pid ? orderedParents(index, pid) : [null, null]
      next.push(f, m)
    }
    const count = next.length
    const step = FAN_SPAN / count
    next.forEach((pid, k) => {
      const start = -FAN_SPAN / 2 + k * step
      slots.push({
        sosa: count + k,
        generation: g,
        personId: pid,
        start,
        end: start + step,
        inner: radii[g - 1],
        outer: radii[g],
      })
    })
    level = next
  }
  return slots
}

/** Place minimale d'une case le long de l'arc (px), pour que son nom reste lisible : plus large près du centre. */
const minArc = (generation: number) => (generation <= 4 ? 110 : generation <= 6 ? 60 : 38)

interface FanNode {
  sosa: number
  generation: number
  personId: string
  kids: FanNode[]
  /** ouverture nécessaire (radians) à l'échelle 1, pour la case et tous ses ancêtres */
  need: number
}

/**
 * Éventail de tous les ancêtres connus, sans limite de génération. Avec des cases égales, 17 générations en demanderaient
 * 131 071, presque toutes vides et plus fines qu'un trait. Ici, seuls les ancêtres connus ont une case, et chaque lignée
 * reçoit une ouverture à la mesure de ce qu'elle contient. S'il n'y a pas assez de tour, tout l'éventail est agrandi (`scale`).
 */
export function computeFullFan(index: FamilyIndex, rootId: string): { slots: FanSlot[]; scale: number } {
  const base = fanRadii(SOSA_MAX_GENERATIONS)
  const build = (personId: string, sosa: number, generation: number, path: Set<string>): FanNode => {
    const kids: FanNode[] = []
    if (generation < SOSA_MAX_GENERATIONS) {
      orderedParents(index, personId).forEach((pid, k) => {
        if (pid && !path.has(pid)) kids.push(build(pid, sosa * 2 + k, generation + 1, new Set(path).add(pid)))
      })
    }
    const own = minArc(generation) / ((base[generation - 1] + base[generation]) / 2)
    return { sosa, generation, personId, kids, need: Math.max(own, sum(kids)) }
  }
  const sum = (nodes: FanNode[]) => nodes.reduce((total, n) => total + n.need, 0)
  const root = build(rootId, 1, 1, new Set([rootId]))

  const scale = Math.max(1, sum(root.kids) / ((FAN_SPAN * Math.PI) / 180))
  const slots: FanSlot[] = [{ sosa: 1, generation: 1, personId: rootId, start: 0, end: 360, inner: 0, outer: base[1] * scale }]
  const place = (nodes: FanNode[], start: number, end: number) => {
    const total = sum(nodes)
    let at = start
    for (const n of nodes) {
      const to = at + ((end - start) * n.need) / total
      const { sosa, generation, personId } = n
      slots.push({ sosa, generation, personId, start: at, end: to, inner: base[generation - 1] * scale, outer: base[generation] * scale })
      place(n.kids, at, to)
      at = to
    }
  }
  place(root.kids, -FAN_SPAN / 2, FAN_SPAN / 2)
  // génération par génération, comme l'éventail à cases égales : c'est l'ordre de lecture au clavier
  return { slots: slots.sort((a, b) => a.sosa - b.sosa), scale }
}

/** Rectangle qui contient toutes les cases, le centre de l'éventail étant en (0, 0). */
export function fanBounds(slots: FanSlot[]) {
  let [left, top, right, bottom] = [0, 0, 0, 0]
  for (const s of slots) {
    // les coins du bord extérieur, et les points les plus loin en haut, en bas, à gauche et à droite
    const angles = [s.start, s.end, ...[-90, 0, 90, 180, 270].filter((a) => a > s.start && a < s.end)]
    for (const a of angles) {
      const [x, y] = polar(s.outer, a)
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  return { left, top, right, bottom }
}

const rad = (deg: number) => ((deg - 90) * Math.PI) / 180

/** Point à `r` du centre dans la direction `deg` (0 = en haut). */
export function polar(r: number, deg: number): [number, number] {
  return [r * Math.cos(rad(deg)), r * Math.sin(rad(deg))]
}

/** Chemin SVG d'un secteur d'anneau. */
export function sectorPath(s: Pick<FanSlot, 'start' | 'end' | 'inner' | 'outer'>): string {
  if (s.end - s.start >= 360) return `M${-s.outer},0 A${s.outer},${s.outer} 0 1 1 ${s.outer},0 A${s.outer},${s.outer} 0 1 1 ${-s.outer},0 Z`
  const large = s.end - s.start > 180 ? 1 : 0
  const [x1, y1] = polar(s.outer, s.start)
  const [x2, y2] = polar(s.outer, s.end)
  const [x3, y3] = polar(s.inner, s.end)
  const [x4, y4] = polar(s.inner, s.start)
  const f = (n: number) => n.toFixed(2)
  return [
    `M${f(x1)},${f(y1)}`,
    `A${s.outer},${s.outer} 0 ${large} 1 ${f(x2)},${f(y2)}`,
    `L${f(x3)},${f(y3)}`,
    `A${s.inner},${s.inner} 0 ${large} 0 ${f(x4)},${f(y4)}`,
    'Z',
  ].join(' ')
}
