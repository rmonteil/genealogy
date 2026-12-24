import { childrenSorted, orderedParents, partners, type FamilyIndex } from './family'
import { CARD_H, CARD_W, H_GAP, MARGIN, V_GAP, normalize, type LayoutEdge, type LayoutNode, type TreeLayout } from './layout'

/**
 * Dessin d'une branche entière : les ancêtres d'une personne et, au choix, leurs autres descendants (oncles,
 * cousins…). Sert à l'impression, où tout doit y être, et à l'écran Arbre pour « L'arbre complet » (`computeWhole`)
 * et « Oncles, tantes et cousins » (`computeCousins`).
 *
 * Une rangée par génération. Quelqu'un qui a sa place à deux endroits (cousins mariés, ancêtre commun) n'est
 * dessiné en entier qu'une fois ; ailleurs, une carte de rappel (`repeat`) garde le lien visible.
 * Un très grand arbre est coupé en groupes numérotés, qui se renvoient l'un à l'autre.
 */
export interface FamilyLayoutOptions {
  /** générations au-dessus de la personne (Infinity = toutes) */
  ancestors: number
  /** générations au-dessous de la personne (Infinity = toutes) */
  descendants: number
  /** ajouter les frères et sœurs de chaque ancêtre, et tous leurs descendants */
  collaterals: boolean
  /** ajouter les conjoints (toujours vrai avec `collaterals`) */
  partners: boolean
  /** oncles, tantes et cousins germains seulement : ni conjoints ni enfants des cousins */
  cousins?: boolean
  /** avec `cousins` : ajouter les frères et sœurs de la personne */
  siblings?: boolean
}

/** Hauteur de la carte d'une personne, quand des lieux ou des métiers y sont écrits (CARD_H sinon). */
export type HeightOf = (personId: string) => number

const SLOT = CARD_W + H_GAP
const HALF = CARD_W / 2
/** écart minimal entre deux traits horizontaux de la même rangée */
const LANE = 14

interface Card {
  id: string
  x: number
  gen: number
  focus: boolean
  repeat: boolean
}

/** Trait qui part d'une personne (ou d'un couple) vers ses enfants. */
interface Bus {
  parent: Card
  /** l'autre parent, s'il est dessiné à côté */
  other?: Card
  kids: Card[]
  /** le père et la mère d'un ancêtre : ils peuvent être loin l'un de l'autre */
  couple: boolean
  /** des cousins sont dessinés entre les deux : le trait du couple passe sous les cartes, pas derrière */
  under?: boolean
}

/** Bords gauche et droit d'un morceau d'arbre, à chaque génération. */
type Contour = Map<number, [number, number]>

function widen(c: Contour, gen: number, l: number, r: number) {
  const e = c.get(gen)
  if (e) {
    e[0] = Math.min(e[0], l)
    e[1] = Math.max(e[1], r)
  } else c.set(gen, [l, r])
}

/** Distance dont `b` doit être décalé vers la droite pour ne pas toucher `a` (-Infinity : rien en face). */
function clearance(a: Contour, b: Contour): number {
  let at = -Infinity
  for (const [gen, [l]] of b) {
    const e = a.get(gen)
    if (e) at = Math.max(at, e[1] - l + H_GAP)
  }
  return at
}

/** Un morceau d'arbre, placé par rapport à sa carte principale (en x = 0). */
class Block {
  cards: Card[] = []
  contour: Contour = new Map()
  readonly main: Card
  /** personne dont part tout le groupe (`main` peut être son frère aîné, à gauche de la rangée) */
  head: Card

  constructor(main: Card) {
    this.main = main
    this.head = main
    this.add(main)
  }
  add(c: Card) {
    this.cards.push(c)
    widen(this.contour, c.gen, c.x - HALF, c.x + HALF)
  }
  shift(dx: number) {
    if (!dx) return
    for (const c of this.cards) c.x += dx
    for (const e of this.contour.values()) {
      e[0] += dx
      e[1] += dx
    }
  }
  merge(b: Block) {
    for (const c of b.cards) this.cards.push(c)
    for (const [gen, [l, r]] of b.contour) widen(this.contour, gen, l, r)
  }
}

interface ANode {
  id: string
  gen: number
  repeat: boolean
  parents: [ANode | null, ANode | null]
}

/** Dessine des morceaux d'arbre l'un après l'autre, en retenant qui est déjà placé. */
class Drawing {
  readonly drawn = new Set<string>()
  readonly buses: Bus[] = []
  readonly unions: Array<[Card, Card]> = []
  /** liens déjà dessinés, « parent>enfant » */
  private readonly links = new Set<string>()
  private readonly index: FamilyIndex
  private readonly opts: FamilyLayoutOptions

  constructor(index: FamilyIndex, opts: FamilyLayoutOptions) {
    this.index = index
    this.opts = opts
  }

  private card(id: string, gen: number, repeat = false): Card {
    return { id, gen, x: 0, focus: false, repeat }
  }

  /** ancêtres du dernier morceau dont les parents restent à dessiner dans un autre groupe, et leur génération */
  frontier: Array<{ id: string; up: number }> = []

  /** Les ancêtres, réservés avant tout le reste : ce sont leurs frères et sœurs qui se placent autour d'eux. */
  private ancestors(id: string, limit: number): ANode {
    const root: ANode = { id, gen: 0, repeat: false, parents: [null, null] }
    // génération par génération : un ancêtre commun garde sa place la plus proche de la personne
    let level = [root]
    this.frontier = []
    for (let up = 1; level.length && up <= limit; up++) {
      const next: ANode[] = []
      for (const n of level) {
        n.parents = orderedParents(this.index, n.id).map((pid) => {
          if (!pid) return null
          const p: ANode = { id: pid, gen: -up, repeat: this.drawn.has(pid), parents: [null, null] }
          if (!p.repeat) {
            this.drawn.add(pid)
            next.push(p)
          } else this.frontier.push({ id: pid, up })
          return p
        }) as ANode['parents']
      }
      level = next
    }
    for (const n of level) this.frontier.push({ id: n.id, up: -n.gen })
    return root
  }

  /** Morceau d'arbre autour d'une personne. `repeat` : elle est déjà dessinée ailleurs, on complète sa famille. */
  start(id: string, up: number, repeat = false): Block {
    this.drawn.add(id)
    const node = this.ancestors(id, up)
    node.repeat = repeat
    const own = this.descend(id, 0, this.opts.descendants, repeat)
    own.main.focus = !repeat
    const block = this.withParents(node, own, 'middle')
    block.head = own.main
    return block
  }

  /** Il reste quelqu'un à dessiner parmi `ids`. */
  missing(ids: string[] | undefined): boolean {
    return (ids ?? []).some((id) => !this.drawn.has(id))
  }

  /** Une personne, ses conjoints à droite, ses descendants au-dessous. */
  private descend(id: string, gen: number, budget: number, repeat = false): Block {
    const main = this.card(id, gen, repeat)
    const block = new Block(main)
    const mates = this.mates(id, gen, new Set(), repeat)
    mates.forEach((m, i) => {
      m.x = (i + 1) * SLOT
      block.add(m)
      this.unions.push([main, m])
    })
    if (budget > 0) {
      const kids = childrenSorted(this.index, id)
      const row = this.row(kids.map((c) => [c, [id]]), gen + 1, budget - 1)
      if (row) {
        const middle = (mates.length * SLOT) / 2
        row.block.shift(middle - (row.kids[0].x + row.kids[row.kids.length - 1].x) / 2)
        block.merge(row.block)
        this.connect(main, mates, row.kids)
      }
    }
    return block
  }

  /** Cartes des conjoints. Pour une personne déjà dessinée, seulement ceux qui ne le sont pas. */
  private mates(id: string, gen: number, except: Set<string>, onlyNew = false): Card[] {
    if (!this.opts.partners && !this.opts.collaterals) return []
    if (this.opts.cousins && gen >= 0) return []
    const out: Card[] = []
    for (const pid of partners(this.index, id)) {
      const known = this.drawn.has(pid)
      if (except.has(pid) || (known && onlyNew)) continue
      // la seconde épouse d'un grand-père n'a sa place que si l'on montre leurs enfants
      if (this.opts.cousins && gen === -2 && !this.index.childrenOf.get(id)?.some((c) => this.index.parentsOf.get(c)!.includes(pid))) continue
      this.drawn.add(pid)
      out.push(this.card(pid, gen, known))
    }
    return out
  }

  /** Une rangée d'enfants avec leurs descendants, serrés les uns contre les autres. */
  private row(kids: Array<[string, string[]]>, gen: number, budget: number, own?: { id: string; block: Block; place: 'first' | 'last' | 'middle' }) {
    const blocks: Block[] = []
    if (own?.place === 'first') blocks.push(own.block)
    for (const [id, parents] of kids) {
      if (id === own?.id) {
        if (own.place === 'middle') blocks.push(own.block)
        continue
      }
      if (parents.every((p) => this.links.has(`${p}>${id}`))) continue
      for (const p of this.index.parentsOf.get(id) ?? []) this.links.add(`${p}>${id}`)
      if (this.drawn.has(id)) {
        blocks.push(new Block(this.card(id, gen, true)))
        continue
      }
      this.drawn.add(id)
      blocks.push(this.descend(id, gen, budget))
    }
    if (own?.place === 'last') blocks.push(own.block)
    if (!blocks.length) return null
    const [first, ...rest] = blocks
    const mains = blocks.map((b) => b.main)
    for (const b of rest) {
      b.shift(clearance(first.contour, b.contour))
      first.merge(b)
    }
    return { block: first, kids: mains }
  }

  /** Relie des enfants à leurs parents : un trait par couple. */
  private connect(parent: Card, mates: Card[], kids: Card[], spouse?: Card) {
    const groups = new Map<Card | undefined, Card[]>()
    for (const k of kids) {
      const parents = this.index.parentsOf.get(k.id) ?? []
      if (!parents.includes(parent.id)) continue
      const other = mates.find((m) => parents.includes(m.id))
      groups.set(other, [...(groups.get(other) ?? []), k])
    }
    for (const [other, group] of groups) this.buses.push({ parent, other, kids: group, couple: !!spouse && other === spouse })
  }

  /**
   * Un ancêtre : ses parents au-dessus, ses frères et sœurs du côté opposé à son conjoint
   * (père : à gauche, mère : à droite) pour que le couple reste côte à côte.
   */
  private climb(n: ANode, side: 'left' | 'right', spouse: string | undefined): { block: Block; main: Card; mates: Card[] } {
    const main = this.card(n.id, n.gen, n.repeat)
    const block = new Block(main)
    if (n.repeat) return { block, main, mates: [] }
    // les autres mariages d'un ancêtre ne viennent qu'avec le reste de la famille
    const mates = this.opts.collaterals && !(this.opts.cousins && n.gen > -2) ? this.mates(n.id, n.gen, new Set(spouse ? [spouse] : [])) : []
    mates.forEach((m, i) => {
      m.x = (side === 'left' ? -1 : 1) * (i + 1) * SLOT
      block.add(m)
      this.unions.push([main, m])
    })
    const whole = this.withParents(n, block, side === 'left' ? 'last' : 'first')
    whole.shift(-main.x)
    return { block: whole, main, mates }
  }

  /** Ajoute au-dessus de `own` les parents de `n`, et à côté ses frères et sœurs. */
  private withParents(n: ANode, own: Block, place: 'first' | 'last' | 'middle'): Block {
    const [f, m] = n.parents
    if (!f && !m) return own
    const father = f && this.climb(f, 'left', m?.id)
    const mother = m && this.climb(m, 'right', f?.id)
    // les enfants du père d'un autre mariage à gauche, ceux de la mère à droite, les frères et sœurs au milieu
    const kids: Array<[string, string[]]> = []
    if (this.opts.collaterals && !(this.opts.cousins && !this.opts.siblings && n.gen === 0)) {
      const of = (p: ANode | null) => (p && !p.repeat ? childrenSorted(this.index, p.id) : [])
      const [ofF, ofM] = [of(f), of(m)]
      for (const c of ofF) if (!ofM.includes(c) && c !== n.id) kids.push([c, [f!.id]])
      const common = ofF.filter((c) => ofM.includes(c) || c === n.id)
      if (!common.includes(n.id)) common.push(n.id)
      for (const c of common) kids.push([c, [f, m].filter((p) => p !== null).map((p) => p.id)])
      for (const c of ofM) if (!ofF.includes(c) && c !== n.id) kids.push([c, [m!.id]])
    } else kids.push([n.id, []])
    for (const p of [f, m]) if (p && !p.repeat) this.links.add(`${p.id}>${n.id}`)
    const row = this.row(kids, n.gen, this.opts.cousins ? -n.gen : Infinity, { id: n.id, block: own, place })!
    const xs = row.kids.map((k) => k.x)
    row.block.shift(-(Math.min(...xs) + Math.max(...xs)) / 2)

    // le père en 0, la mère en `d`, les enfants en `r` : au plus serré, les enfants au milieu si possible
    const all = row.block
    const low = father ? clearance(father.block.contour, all.contour) : -Infinity
    const high = mother ? clearance(all.contour, mother.block.contour) : -Infinity
    if (father && mother) {
      const d = Math.max(SLOT, clearance(father.block.contour, mother.block.contour), low + high)
      all.shift(Math.min(Math.max(d / 2, low), d - high))
      mother.block.shift(d)
      this.unions.push([father.main, mother.main])
      this.connect(father.main, [mother.main, ...father.mates], row.kids, mother.main)
      const onlyHers = row.kids.filter((k) => !(this.index.parentsOf.get(k.id) ?? []).includes(f!.id))
      this.connect(mother.main, mother.mates, onlyHers)
    } else if (father) {
      all.shift(Math.max(0, low))
      this.connect(father.main, father.mates, row.kids)
    } else if (mother) {
      all.shift(-Math.max(0, high))
      this.connect(mother.main, mother.mates, row.kids)
    }
    if (father) all.merge(father.block)
    if (mother) all.merge(mother.block)
    return all
  }
}

/** Hauteur de chaque trait horizontal : deux traits qui se chevaucheraient ne sont jamais à la même hauteur. */
function lanes(buses: Bus[]): { lane: Map<Bus, number>; count: Map<number, number> } {
  const lane = new Map<Bus, number>()
  const count = new Map<number, number>()
  const byGen = new Map<number, Array<{ bus: Bus; l: number; r: number }>>()
  for (const bus of buses) {
    const xs = [...(bus.under ? [bus.parent.x, bus.other!.x] : [busX(bus)]), ...bus.kids.map((k) => k.x)]
    const list = byGen.get(bus.parent.gen) ?? []
    list.push({ bus, l: Math.min(...xs), r: Math.max(...xs) })
    byGen.set(bus.parent.gen, list)
  }
  for (const [gen, list] of byGen) {
    list.sort((a, b) => a.l - b.l)
    const ends: number[] = []
    for (const { bus, l, r } of list) {
      let i = ends.findIndex((e) => e + LANE < l)
      if (i < 0) i = ends.length
      ends[i] = r
      lane.set(bus, i)
    }
    count.set(gen, ends.length)
  }
  return { lane, count }
}

/** D'où part le trait vers les enfants : le milieu du couple, ou juste avant le conjoint s'il est plus loin. */
function busX({ parent, other, couple }: Bus): number {
  if (!other) return parent.x
  const gap = other.x - parent.x
  return couple ? parent.x + gap / 2 : other.x - (Math.sign(gap) * SLOT) / 2
}

/** Un morceau d'arbre avec ses rangées et ses traits, prêt à être posé sur le papier. */
interface Piece {
  block: Block
  buses: Bus[]
  unions: Array<[Card, Card]>
  lane: Map<Bus, number>
  count: Map<number, number>
  rowY: Map<number, number>
  /** hauteur de chaque rangée : sa plus haute carte */
  rowH: Map<number, number>
  left: number
  width: number
  height: number
  generations: number
  x: number
  y: number
}

function measure(blocks: Block[], d: Drawing, heightOf: HeightOf = () => CARD_H): Piece[] {
  const blockOf = new Map<Card, number>()
  blocks.forEach((b, i) => b.cards.forEach((c) => blockOf.set(c, i)))
  const buses: Bus[][] = blocks.map(() => [])
  const unions: Array<Array<[Card, Card]>> = blocks.map(() => [])
  for (const b of d.buses) buses[blockOf.get(b.parent)!].push(b)
  for (const u of d.unions) unions[blockOf.get(u[0])!].push(u)
  return blocks.map((block, i) => {
    for (const b of buses[i]) {
      const { parent, other, couple } = b
      b.under = couple && block.cards.some((c) => c.gen === parent.gen && c.x > parent.x && c.x < other!.x)
      if (b.under) unions[i] = unions[i].filter(([x, y]) => x !== parent || y !== other)
    }
    const { lane, count } = lanes(buses[i])
    const gens = [...block.contour.keys()]
    const [first, last] = [Math.min(...gens), Math.max(...gens)]
    const rowY = new Map<number, number>()
    const rowH = new Map<number, number>()
    for (const c of block.cards) rowH.set(c.gen, Math.max(rowH.get(c.gen) ?? CARD_H, heightOf(c.id)))
    let y = 0
    for (let g = first; g <= last; g++) {
      rowY.set(g, y)
      y += (rowH.get(g) ?? CARD_H) + (g < last ? Math.max(V_GAP, ((count.get(g) ?? 0) + 1) * LANE) : 0)
    }
    const edges = [...block.contour.values()]
    const left = Math.min(...edges.map((e) => e[0]))
    const right = Math.max(...edges.map((e) => e[1]))
    return {
      block, buses: buses[i], unions: unions[i], lane, count, rowY, rowH, left,
      width: right - left, height: y, generations: last - first + 1, x: 0, y: 0,
    }
  })
}

/** Range les morceaux en rangées d'au plus `max` de large : le premier en tête, puis du plus haut au plus bas. */
function shelve(pieces: Piece[], max: number, titleH = TITLE_H): { pieces: Piece[]; width: number; height: number } {
  const title = pieces.length > 1 ? titleH : 0
  const [head, ...others] = pieces
  const shelves: Array<{ width: number; height: number; pieces: Piece[] }> = []
  for (const p of [head, ...others.sort((a, b) => b.height - a.height)]) {
    let s = shelves.find((s) => s.width + BLOCK_GAP + p.width <= max)
    if (!s) shelves.push((s = { width: -BLOCK_GAP, height: 0, pieces: [] }))
    p.x = s.width + BLOCK_GAP
    s.width = p.x + p.width
    s.height = Math.max(s.height, p.height)
    s.pieces.push(p)
  }
  let y = 0
  for (const s of shelves) {
    for (const p of s.pieces) p.y = y + title
    y += s.height + title + BLOCK_GAP
  }
  return { pieces: shelves.flatMap((s) => s.pieces), width: Math.max(...shelves.map((s) => s.width)), height: y - BLOCK_GAP }
}

/** Surface de papier d'un dessin, en feuilles A4, à une taille où les noms se lisent (1 unité = 0,135 mm). */
function paper(width: number, height: number): number {
  const sheets = (w: number, h: number) => Math.ceil((width * 0.135) / w) * Math.ceil((height * 0.135 + 25) / h)
  return Math.min(sheets(180, 267), sheets(267, 180))
}

/** La largeur de rangée qui demande le moins de feuilles. */
function bestShelf(pieces: Piece[]) {
  const widest = Math.max(...pieces.map((p) => p.width))
  const total = pieces.reduce((s, p) => s + p.width + BLOCK_GAP, 0)
  let best = { max: total, cost: Infinity }
  if (pieces.length === 1) return { max: widest, cost: paper(widest, pieces[0].height) }
  for (let max = Math.max(widest, 4000); ; max *= 1.2) {
    const { width, height } = shelve([...pieces], max)
    const cost = paper(width, height)
    if (cost < best.cost) best = { max, cost }
    if (max >= total) return best
  }
}

function assemble(all: Piece[], max: number, titleH = TITLE_H, heightOf: HeightOf = () => CARD_H): TreeLayout {
  const { pieces, height } = shelve(all, max, titleH)
  const nodes: LayoutNode[] = []
  const edges: LayoutEdge[] = []
  const titles: NonNullable<TreeLayout['titles']> = []
  const box: LayoutEdge['box'] = [0, 0, 0, 0]
  const several = pieces.length > 1
  /** où chaque personne est dessinée en entier : numéro du groupe et carte */
  const home = new Map<string, { group: number; node: LayoutNode }>()

  for (const [i, p] of pieces.entries()) {
    const dx = p.x - p.left
    const top = (c: Card) => p.rowY.get(c.gen)! + p.y
    for (const [k, c] of p.block.cards.entries()) {
      const node: LayoutNode = {
        key: `${i}-${k}`, x: c.x + dx, y: top(c), generation: c.gen, personId: c.id,
        isFocus: c.focus || undefined, repeat: c.repeat || undefined,
      }
      const h = heightOf(c.id)
      if (h !== CARD_H) node.h = h
      nodes.push(node)
      if (!c.repeat) home.set(c.id, { group: i + 1, node })
    }
    for (const bus of p.buses) {
      const from = busX(bus) + dx
      const start = top(bus.parent) + (bus.other ? CARD_H / 2 : heightOf(bus.parent.id))
      const bottom = top(bus.parent) + p.rowH.get(bus.parent.gen)!
      const gap = top(bus.kids[0]) - bottom
      const elbow = bottom + (gap * (p.lane.get(bus)! + 1)) / (p.count.get(bus.parent.gen)! + 1)
      if (bus.under) {
        const [l, r] = [bus.parent.x + dx, bus.other!.x + dx]
        edges.push({
          key: `e${edges.length}`, kind: 'parent', persons: [bus.parent.id, bus.other!.id], box,
          points: [[l, top(bus.parent) + heightOf(bus.parent.id)], [l, elbow], [r, elbow], [r, top(bus.other!) + heightOf(bus.other!.id)]],
        })
        for (const k of bus.kids) {
          const x = k.x + dx
          edges.push({
            key: `e${edges.length}`, kind: 'parent', persons: [bus.parent.id, k.id], box,
            points: [[Math.min(Math.max(x, l), r), elbow], [x, elbow], [x, top(k)]],
          })
        }
        continue
      }
      for (const k of bus.kids) {
        edges.push({
          key: `e${edges.length}`, kind: 'parent', persons: [bus.parent.id, k.id], box,
          points: [[from, start], [from, elbow], [k.x + dx, elbow], [k.x + dx, top(k)]],
        })
      }
    }
    for (const [a, b] of p.unions) {
      const y = top(a) + CARD_H / 2
      const s = Math.sign(b.x - a.x)
      edges.push({ key: `u${edges.length}`, kind: 'union', persons: [a.id, b.id], box, points: [[a.x + dx + s * HALF, y], [b.x + dx - s * HALF, y]] })
    }
    if (several) titles.push({ x: p.x, y: p.y - 24, width: p.width, group: i + 1, personId: p.block.head.id })
  }
  // d'un groupe à l'autre : « suite : groupe 12 » d'un côté, « vient du groupe 3 » de l'autre
  if (several) {
    let k = 0
    for (const [i, p] of pieces.entries()) {
      const main = nodes[k + p.block.cards.indexOf(p.block.head)]
      k += p.block.cards.length
      const from = main.repeat && home.get(main.personId!)
      if (from) {
        const { node } = from
        node.next = i + 1
        node.nextBelow = edges.some((e) => e.kind === 'parent' && e.persons[1] === node.personId && e.points[e.points.length - 1][1] === node.y) || undefined
      }
    }
    for (const n of nodes) if (n.repeat) n.from = home.get(n.personId!)?.group
  }
  const before = nodes[0].x
  const { width } = normalize(nodes, edges, 0)
  for (const t of titles) {
    t.x += nodes[0].x - before
    t.y += MARGIN
  }
  const focus = nodes.find((n) => n.isFocus) ?? nodes[0]
  return {
    nodes, edges, width,
    height: height + MARGIN * 2,
    focusX: focus.x,
    focusY: focus.y,
    persons: new Set(nodes.map((n) => n.personId)).size,
    generations: Math.max(...pieces.map((p) => p.generations)),
    titles: several ? titles : undefined,
  }
}

/** espace entre deux groupes, et hauteur du titre d'un groupe */
const BLOCK_GAP = 160
const TITLE_H = 70

/** Les morceaux d'une branche : `step` générations d'ancêtres à la fois, puis la suite dans un autre groupe. */
function branchPieces(index: FamilyIndex, focusId: string, opts: FamilyLayoutOptions, step: number): Piece[] {
  const d = new Drawing(index, opts)
  const blocks: Block[] = []
  const queue = [{ id: focusId, left: opts.ancestors }]
  const passed = new Set<string>()
  for (const { id, left } of queue) {
    if (left < 1 && blocks.length) continue
    const parents = index.parentsOf.get(id) ?? []
    if (blocks.length && !d.missing(parents)) {
      // ses parents sont déjà là (dessinés comme conjoints d'un cousin…), mais pas forcément les leurs
      for (const p of parents) if (!passed.has(p)) queue.push({ id: p, left: left - 1 })
      for (const p of parents) passed.add(p)
      continue
    }
    blocks.push(d.start(id, Math.min(step, left), blocks.length > 0))
    for (const f of d.frontier) if (left > f.up) queue.push({ id: f.id, left: left - f.up })
  }
  return measure(blocks, d)
}

/**
 * Tout l'arbre : la famille de la personne, puis celle des conjoints, puis les personnes sans lien.
 * Chaque morceau ajouté part d'une carte de rappel, pour savoir où il se raccroche.
 */
function wholePieces(index: FamilyIndex, focusId: string, step: number, heightOf?: HeightOf): Piece[] {
  const d = new Drawing(index, EVERYONE)
  const blocks = [d.start(focusId, step)]
  const queue = blocks[0].cards.map((c) => c.id)
  const everyone = [...index.byId.keys()]
  let [done, next] = [0, 0]
  for (;;) {
    let block: Block
    if (done < queue.length) {
      const id = queue[done++]
      if (!d.missing(index.parentsOf.get(id)) && !d.missing(index.childrenOf.get(id)) && !d.missing(partners(index, id))) continue
      block = d.start(id, step, true)
    } else {
      while (next < everyone.length && d.drawn.has(everyone[next])) next++
      if (next === everyone.length) return measure(blocks, d, heightOf)
      block = d.start(everyone[next], step)
      block.head.focus = false
    }
    blocks.push(block)
    for (const c of block.cards) queue.push(c.id)
  }
}
const EVERYONE: FamilyLayoutOptions = { ancestors: Infinity, descendants: Infinity, collaterals: true, partners: true }

export interface FamilyLayouts {
  /** le moins de groupes possible : un seul, sauf pour rattacher la famille des conjoints */
  plain: TreeLayout
  /** coupé en groupes numérotés rangés les uns sous les autres ; absent si l'arbre est assez petit sans cela */
  grouped?: TreeLayout
}

/**
 * Dispose une branche (`opts`) ou tout l'arbre (`'tout'`). Un grand arbre est surtout large et vide : 1 300
 * personnes font 12 m de long. Le couper toutes les quelques générations divise par trois le nombre de feuilles.
 */
export function computeFamily(index: FamilyIndex, focusId: string, opts: FamilyLayoutOptions | 'tout'): FamilyLayouts {
  const build = (step: number) => {
    const pieces = opts === 'tout' ? wholePieces(index, focusId, step) : branchPieces(index, focusId, opts, step)
    return { pieces, ...bestShelf(pieces) }
  }
  const plain = build(Infinity)
  // chaque renvoi d'un groupe à l'autre complique la lecture : trois groupes de plus valent une feuille
  const price = (b: typeof plain) => b.cost + b.pieces.length / 3
  const cut = plain.cost > 4 ? [3, 4, 5, 6, 8].map(build).reduce((a, b) => (price(b) < price(a) ? b : a)) : null
  return {
    plain: assemble(plain.pieces, plain.max),
    grouped: cut && price(cut) < price(plain) * 0.8 ? assemble(cut.pieces, cut.max) : undefined,
  }
}

/** hauteur d'un titre de groupe à l'écran : au moins de quoi le lire de près, sans jamais prendre plus de place que les familles */
const SCREEN_TITLE: [number, number] = [220, 1500]
/** un arbre qui se voit d'un coup à cette échelle n'a pas besoin d'être coupé (les noms s'y lisent encore) */
const EASY_ZOOM = 0.2

/**
 * Tout l'arbre pour l'écran, aux proportions de la zone (`view`), afin qu'il s'y voie en entier le plus grand possible.
 * D'un seul tenant, 1 600 personnes feraient un ruban cent fois plus large que haut : un grand arbre est coupé en
 * groupes, un titre pour chacun. Le dessin part toujours de la même personne (`anchorId`) : rien ne bouge d'une fois à l'autre.
 */
export function computeWhole(index: FamilyIndex, anchorId: string, view: { width: number; height: number }, heightOf?: HeightOf, titlePx = 20): TreeLayout {
  let best: { pieces: Piece[]; max: number; zoom: number; score: number; titleH: number } | null = null
  for (const step of [Infinity, 6, 5, 4]) {
    const pieces = wholePieces(index, anchorId, step, heightOf)
    const widest = Math.max(...pieces.map((p) => p.width))
    const total = pieces.reduce((s, p) => s + p.width + BLOCK_GAP, 0)
    for (let max = widest; ; max *= 1.1) {
      // les titres gardent leur taille à l'écran (`titlePx`) : plus le dessin est réduit, plus il leur faut de place
      const at = (titleH: number) => {
        const { width, height } = shelve([...pieces], max, titleH)
        return Math.min(view.width / width, view.height / height)
      }
      const titleH = Math.min(SCREEN_TITLE[1], Math.max(SCREEN_TITLE[0], titlePx / at(SCREEN_TITLE[0])))
      const zoom = at(titleH)
      // chaque coupure complique la lecture : cent groupes de plus doivent faire gagner un dixième de la taille
      const score = zoom * (1 - pieces.length / 1000)
      if (!best || score > best.score) best = { pieces, max, zoom, score, titleH }
      if (max >= total) break
    }
    if (best.zoom >= EASY_ZOOM) break
  }
  return assemble(best!.pieces, best!.max, best!.titleH, heightOf)
}

/** La personne, ses parents et grands-parents, et de chaque côté les oncles, les tantes et leurs enfants. `siblings` : avec ses frères et sœurs. */
export function computeCousins(index: FamilyIndex, focusId: string, heightOf?: HeightOf, siblings = false): TreeLayout {
  const d = new Drawing(index, { ancestors: 2, descendants: 0, collaterals: true, partners: true, cousins: true, siblings })
  return assemble(measure([d.start(focusId, 2)], d, heightOf), Infinity, TITLE_H, heightOf)
}
