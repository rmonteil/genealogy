/**
 * Arbre « par vies » : chaque carte va de la naissance au décès, sur la même échelle de temps pour tous.
 * Deux personnes qui ont vécu en même temps sont donc côte à côte, jamais l'une au-dessus de l'autre.
 *
 * Un parent est vivant à la naissance de son enfant : il ne peut pas être au-dessus de lui. Les ancêtres sont à
 * gauche (la mère, puis le père), les conjoints et les enfants à droite, et tout descend en escalier avec le temps.
 */
import type { BirthYear } from './birthYears'
import type { FamilyIndex } from './family'
import { lifeEnd } from './lives'
import {
  CARD_H, CARD_W, H_GAP, MARGIN, V_GAP, buildLineage, generationsOf, heightOfNode, linkDrawnTwice, linkLeads, normalize, siblingParents,
  type ANode, type DNode, type Dating, type LayoutEdge, type LayoutNode, type LayoutOptions, type NodeLife, type TreeLayout,
} from './layout'
import { Contour } from './timeLayout'

/** hauteur d'une année, à l'échelle 1 : une vie de 80 ans tient dans la moitié d'un écran */
export const LIFE_YEAR_H = 6
/** partie estompée sous une vie dont on ignore la fin */
export const TAIL = 42
/** du trait commun des enfants au haut de l'aîné */
const DROP = 14
/** entre deux traits qui se suivent */
const LANE = 10
/** vide gardé sous une carte avant une autre branche */
const PAD = 24
const HALF = CARD_W / 2
const SLOT = CARD_W + H_GAP

type Node = ANode | DNode
type Point = [number, number]

/** `null` quand personne n'est datable autour de `focusId` : il n'y a pas d'échelle à montrer. */
export function computeLifeLayout(
  index: FamilyIndex,
  focusId: string,
  opts: Omit<LayoutOptions, 'placeholders'>,
  years: Map<string, BirthYear>,
  now = new Date().getFullYear(),
): TreeLayout | null {
  const origin = years.get(focusId)?.year
  if (origin === undefined) return null
  const { aRoot, dRoot, siblings, hidden, foldedUp, foldedDown, drawnLeads } = buildLineage(index, focusId, { ...opts, placeholders: false })

  // ---------- Hauteurs : la naissance de la personne centrale est à 0 ----------
  const yOf = (year: number) => (year - origin) * LIFE_YEAR_H
  const birthOf = (n: Node): BirthYear => (n.lead ? n.lead.birth ?? { year: origin, kind: 'estimated' } : years.get(n.personId!)!)
  const topOf = (n: Node) => yOf(birthOf(n).year)
  const lives = new Map<Node, NodeLife | undefined>()
  const lifeOf = (n: Node): NodeLife | undefined => {
    // une piste n'est qu'une proposition : on ne lui dessine pas de vie
    if (!n.personId || n.lead) return undefined
    if (!lives.has(n)) {
      const birth = birthOf(n)
      const end = lifeEnd(index, n.personId, birth, years, now)
      lives.set(n, { ...end, h: (end.year - birth.year) * LIFE_YEAR_H })
    }
    return lives.get(n)
  }
  /** au moins la place du nom : la partie pleine de la carte garde, elle, la vraie durée */
  const heightOf = (n: Node) => {
    const life = lifeOf(n)
    return Math.max(opts.heightOf?.(n) ?? CARD_H, life ? life.h + (life.kind === 'atLeast' ? TAIL : 0) : 0)
  }
  const bottomOf = (n: Node) => topOf(n) + heightOf(n)

  const nodes: LayoutNode[] = []
  const edges: LayoutEdge[] = []
  const x = new Map<Node, number>()
  const dating = (n: Node): Dating | undefined => {
    const { year, kind } = birthOf(n)
    return kind === 'known' ? undefined : { kind, year }
  }
  const place = (n: Node, generation: number, more: Partial<LayoutNode> = {}) =>
    nodes.push({
      key: n.key, x: x.get(n)!, y: topOf(n), h: heightOf(n), generation, personId: n.personId, lead: n.lead?.id, leadFlipped: n.lead?.flipped,
      life: lifeOf(n), dating: dating(n), ...more,
    })
  /** Trait d'un enfant à un parent, à la hauteur `y` : il s'arrête au bord de la carte du parent s'il vivait alors. */
  const link = (key: string, child: Node, parent: Node, y: number) => {
    const [cx, px] = [x.get(child)!, x.get(parent)!]
    const end: Point[] =
      y < topOf(parent) ? [[px, y], [px, topOf(parent)]] : y > bottomOf(parent) ? [[px, y], [px, bottomOf(parent)]] : [[px + HALF, y]]
    edges.push({
      key, kind: 'parent',
      points: [[cx, topOf(child)], [cx, y], ...end],
      persons: [child, parent].flatMap((n) => n.personId ?? []),
      lead: child.lead?.id ?? parent.lead?.id,
      dot: end[end.length - 1],
      box: [0, 0, 0, 0],
    })
  }
  /** Hauteur du trait commun à des enfants : au-dessus de tout le groupe, mais du vivant de leurs parents si possible. */
  const busOf = (kids: Node[], groupTop: number, parents: Node[]) => {
    const first = Math.min(...kids.map(topOf)) - DROP
    return Math.min(first, Math.max(groupTop - DROP, ...parents.map((p) => topOf(p) + LANE)))
  }
  const column = (n: Node, from: number, to: number) => {
    const c = new Contour()
    c.add(-HALF, HALF, Math.min(from, topOf(n)), Math.max(to, bottomOf(n) + PAD))
    return c
  }

  // ---------- Frères et sœurs, puis ancêtres : vers la gauche ----------
  const offset = new Map<Node, number>()
  const beside = [...siblings.left, ...siblings.right]
  const byAge = (a: DNode, b: DNode) => topOf(b) - topOf(a)
  const row = [...beside.filter((s) => !s.only).sort(byAge), ...beside.filter((s) => s.only).sort(byAge)]
  const rowTop = Math.min(...[aRoot, ...row].map(topOf))
  const rowBus = busOf([aRoot, ...row], rowTop, aRoot.parents)
  // un demi-frère a son propre trait, jamais confondu avec le trait commun
  const besideBus = (s: DNode) => rowBus - (s.only === 'father' ? LANE : s.only === 'mother' ? 2 * LANE : 0)
  const busAbove = (n: ANode) => (n === aRoot ? rowBus : topOf(n) - DROP)

  /** `until` : le trait qui rejoint l'enfant, si le parent était déjà mort */
  const spreadA = (n: ANode, until: number): Contour => {
    const all = column(n, foldedUp(n) ? topOf(n) - V_GAP - CARD_H : busAbove(n), until)
    let last = 0
    const toLeft = (m: Node, c: Contour) => {
      last = Math.min(last - SLOT, -c.clear(all))
      offset.set(m, last)
      all.merge(c, last)
    }
    if (n === aRoot) for (const s of row) toLeft(s, column(s, besideBus(s), -Infinity))
    for (const p of [...n.parents].reverse()) toLeft(p, spreadA(p, busAbove(n)))
    return all
  }
  spreadA(aRoot, -Infinity)
  const walkA = (n: ANode, at: number) => {
    x.set(n, at)
    if (n.gen > 0) place(n, -n.gen, { moreUp: n.folded && n.personId ? hidden(n.personId, index.parentsOf) : undefined })
    for (const p of n.parents) {
      walkA(p, at + offset.get(p)!)
      link(`e${p.key}`, n, p, busAbove(n))
    }
  }
  walkA(aRoot, 0)
  for (const s of row) {
    x.set(s, offset.get(s)!)
    place(s, 0)
    for (const p of siblingParents(index, aRoot, s)) link(`f${p.key}|${s.personId}`, s, p, besideBus(s))
  }

  // ---------- Conjoints et descendants : vers la droite ----------
  const isParent = (parent: DNode, child: DNode) => (index.parentsOf.get(child.personId ?? '') ?? []).includes(parent.personId ?? '')
  const top = new Map<DNode, number>()
  /** naissance la plus ancienne de toute une branche */
  const groupTop = (n: DNode): number => {
    if (!top.has(n)) top.set(n, Math.min(topOf(n), ...n.partners.map(topOf), ...n.children.map(groupTop)))
    return top.get(n)!
  }
  /** les enfants de chaque couple, puis ceux dont l'autre parent n'est pas dessiné */
  const couples = (n: DNode) =>
    [...n.partners, undefined].map((mate) => {
      const kids = n.children.filter((c) => n.partners.find((p) => isParent(p, c)) === mate)
      const bus = kids.length ? busOf(kids, Math.min(...kids.map(groupTop)), mate ? [n, mate] : [n]) : -Infinity
      return { mate, kids, bus }
    })
  const spreadD = (n: DNode, from: number): Contour => {
    const groups = couples(n)
    const all = column(n, from, foldedDown(n) ? bottomOf(n) + V_GAP + CARD_H : Math.max(...groups.map((g) => (g.mate ? -Infinity : g.bus))))
    let last = 0
    const toRight = (m: DNode, c: Contour) => {
      last = Math.max(last + SLOT, all.clear(c))
      offset.set(m, last)
      all.merge(c, last)
    }
    for (const { mate, kids, bus } of groups) {
      if (mate) toRight(mate, column(mate, Infinity, bus))
      for (const c of kids) toRight(c, spreadD(c, bus))
    }
    return all
  }
  spreadD(dRoot, Infinity)
  const walkD = (n: DNode, at: number) => {
    x.set(n, at)
    place(n, n.gen, { isFocus: n === dRoot, moreDown: n.folded && n.personId ? hidden(n.personId, index.childrenOf) : undefined })
    const groups = couples(n)
    groups.forEach(({ mate, kids, bus }, i) => {
      if (mate) {
        const mx = at + offset.get(mate)!
        x.set(mate, mx)
        place(mate, n.gen)
        // le premier conjoint est juste à côté ; le trait des suivants passe si possible au-dessus des premiers enfants
        const born = Math.max(topOf(n), topOf(mate))
        const before = groups.slice(0, i).map((g) => g.bus).filter((b) => b - LANE > born + LANE)
        const y = Math.min(i && before.length ? Math.min(...before) - LANE : born + CARD_H / 2, bottomOf(n) - LANE, bottomOf(mate) - LANE)
        edges.push({
          key: `u${mate.key}`, kind: 'union', points: y < born ? [[at + HALF, y], [mx, y], [mx, topOf(mate)]] : [[at + HALF, y], [mx - HALF, y]],
          persons: [n, mate].flatMap((m) => m.personId ?? []), lead: mate.lead?.id, box: [0, 0, 0, 0],
        })
      }
      for (const c of kids) {
        walkD(c, at + offset.get(c)!)
        link(`e${c.key}`, c, mate ?? n, bus)
        // le lien reste celui de la personne : le trait d'union dit l'autre parent
        edges[edges.length - 1].persons = [n, c].flatMap((m) => m.personId ?? [])
      }
    })
  }
  walkD(dRoot, 0)
  linkDrawnTwice(index, nodes, edges)
  linkLeads(drawnLeads, nodes, edges)

  // ---------- Assemblage ----------
  let first = Infinity
  let last = -Infinity
  for (const n of nodes) {
    first = Math.min(first, n.moreUp ? n.y - V_GAP - CARD_H : n.y - DROP)
    last = Math.max(last, n.y + heightOfNode(n) + (n.moreDown ? V_GAP + CARD_H : 0))
  }
  for (const e of edges) for (const [, y] of e.points) first = Math.min(first, y)
  const { width } = normalize(nodes, edges, first)
  passOver(index, nodes, edges, opts.heightOf)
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
    scale: { yOf: (year) => zero + (year - origin) * LIFE_YEAR_H, yearAt: (y) => origin + (y - zero) / LIFE_YEAR_H },
  }
}

/**
 * Un trait peut croiser quelqu'un d'autre : à la naissance d'un enfant, ses grands-parents vivent souvent encore.
 * Caché derrière la carte, il semblerait s'y arrêter. On le repasse donc par-dessus, sauf sur le nom.
 */
function passOver(index: FamilyIndex, nodes: LayoutNode[], edges: LayoutEdge[], heightOf: LayoutOptions['heightOf']) {
  const sorted = nodes.filter((n) => n.life).sort((a, b) => a.x - b.x)
  const xs = sorted.map((n) => n.x)
  for (const e of edges) {
    // l'autre parent de l'enfant n'est pas un étranger : le trait s'arrête à lui, puis repart
    const parentsOf = (id: string) => index.parentsOf.get(id) ?? []
    const child = e.kind === 'parent' ? e.persons.find((id) => e.persons.some((p) => parentsOf(id).includes(p))) : undefined
    const kin = new Set([...e.persons, ...(child ? parentsOf(child) : [])])
    for (let i = 1; i < e.points.length; i++) {
      const [[x1, y1], [x2, y2]] = [e.points[i - 1], e.points[i]]
      if (y1 !== y2) continue
      const [l, r] = [Math.min(x1, x2), Math.max(x1, x2)]
      for (let k = firstAbove(xs, l - HALF); k < sorted.length && xs[k] < r + HALF; k++) {
        const n = sorted[k]
        const head = heightOf?.({ personId: n.personId }) ?? CARD_H
        if (kin.has(n.personId!) || y1 <= n.y + head || y1 >= n.y + heightOfNode(n)) continue
        const from = Math.max(l, n.x - HALF)
        const to = Math.min(r, n.x + HALF)
        if (to > from) (e.over ??= []).push([from, to, y1])
      }
    }
  }
}

/** premier indice dont la valeur dépasse `min`, dans une liste triée */
function firstAbove(xs: number[], min: number) {
  let [lo, hi] = [0, xs.length]
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (xs[mid] <= min) lo = mid + 1
    else hi = mid
  }
  return lo
}
