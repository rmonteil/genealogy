import type { BirthYear } from './birthYears'
import type { LifeEnd } from './lives'
import { childrenSorted, orderedParents, partners, siblingGroups, type FamilyIndex } from './family'

export const CARD_W = 240
export const CARD_H = 136
export const H_GAP = 24
export const V_GAP = 76
const SLOT = CARD_W + H_GAP
export const ROW = CARD_H + V_GAP

export type PlaceholderKind = 'father' | 'mother' | 'child' | 'partner'

export interface LayoutNode {
  key: string
  /** centre horizontal */
  x: number
  /** haut de la carte */
  y: number
  /** hauteur de la carte, si elle est plus haute que CARD_H (lieux et métiers affichés) */
  h?: number
  /** génération relative : -1 = parents, 0 = personne centrale, 1 = enfants */
  generation: number
  personId?: string
  placeholder?: { kind: PlaceholderKind; relativeId: string }
  isFocus?: boolean
  /** piste (src/lib/leads.ts) : personne proposée, pas dans l'arbre ; `personId` est alors absent */
  lead?: string
  /** la carte montre la personne de l'arbre dont parle la piste, vue depuis la personne proposée */
  leadFlipped?: boolean
  /** personne déjà dessinée ailleurs : carte de rappel (impression, familyLayout.ts) */
  repeat?: boolean
  /** grand arbre coupé en groupes : numéro du groupe où la famille de cette personne continue */
  next?: number
  /** ses parents sont déjà dessinés au-dessus : le renvoi vers la suite se met au-dessous de la carte */
  nextBelow?: boolean
  /** carte de rappel : numéro du groupe où la personne est dessinée en entier */
  from?: number
  /** ancêtres connus mais repliés au-dessus de cette carte (bouton « déplier ») */
  moreUp?: number
  /** descendants connus mais repliés sous cette carte */
  moreDown?: number
  /** arbre selon les dates : année écrite sur la carte quand sa place n'est pas une date sûre */
  dating?: Dating
  /** arbre par vies : la partie de la carte qui correspond à sa vie */
  life?: NodeLife
}

/** Fin de vie, et hauteur de la vie à l'échelle du dessin (la carte est plus haute si le nom n'y tient pas). */
export type NodeLife = LifeEnd & { h: number }

/** « vers 1850 » (date approximative), « 1720 ? » (aucune date : estimée d'après les proches), carte décalée */
export interface Dating {
  kind: 'approx' | 'estimated' | 'shifted'
  year: number
}

export interface LayoutEdge {
  key: string
  /** polyligne en coordonnées absolues */
  points: Array<[number, number]>
  kind: 'parent' | 'union'
  /** les deux personnes reliées (pour tracer en pointillés un lien probable) */
  persons: string[]
  /** lien vers un parent déjà dessiné ailleurs (ancêtre présent par deux chemins, cousins mariés) */
  second?: boolean
  /** lien proposé par une piste */
  lead?: string
  /** piste entre deux personnes déjà dessinées : milieu du trait, où l'on touche la piste */
  chip?: [number, number]
  /** arbre par vies : point où le trait touche le parent */
  dot?: [number, number]
  /** arbre par vies : morceaux horizontaux [de, à, hauteur] à repasser par-dessus la carte de quelqu'un d'autre */
  over?: Array<[number, number, number]>
  /** rectangle englobant [x, y, largeur, hauteur], pour ne dessiner que les traits visibles */
  box: [number, number, number, number]
}

export interface TreeLayout {
  nodes: LayoutNode[]
  edges: LayoutEdge[]
  width: number
  height: number
  focusX: number
  focusY: number
  /** nombre de personnes dessinées (sans les cases d'ajout) */
  persons: number
  /** nombre de générations dessinées, la personne centrale comprise */
  generations: number
  /** grand arbre coupé en groupes (impression) : le titre de chacun */
  titles?: Array<{ x: number; y: number; width: number; group: number; personId: string }>
  /** arbre selon les dates ou par vies : `y` du dessin pour une année, et inversement */
  scale?: { yOf: (year: number) => number; yearAt: (y: number) => number }
}

export interface LayoutOptions {
  /** nombre de générations d'ancêtres affichées (1 = parents ; Infinity = toutes) */
  ancestors: number
  /** nombre de générations de descendants affichées (1 = enfants ; Infinity = toutes) */
  descendants: number
  /** afficher les cases « Ajouter... » (désactivé en lecture seule) */
  placeholders: boolean
  /** `false` : sans les conjoints (seulement les ancêtres, à l'impression) */
  partners?: boolean
  /** personnes dont la branche a été dépliée : UNFOLD_STEP générations de plus au-delà d'elles */
  expanded?: ReadonlySet<string>
  /** frères et sœurs de la personne centrale, sur sa rangée */
  siblings?: boolean
  /** pistes à montrer en plus, à la place qu'elles auraient (aucune par défaut) */
  leads?: LeadSlot[]
  /** hauteur de la carte d'une personne ou d'une piste, au moins CARD_H (CARD_H par défaut) */
  heightOf?: (n: { personId?: string; lead?: LeadSlot }) => number
}

/** Place d'une piste : `personId` si la personne proposée a déjà sa fiche dans l'arbre. */
export interface LeadSlot {
  id: string
  relation: 'pere' | 'mere' | 'conjoint' | 'enfant'
  subjectId: string
  personId?: string
  /** arbre selon les dates */
  birth?: BirthYear
  subjectBirth?: BirthYear
  /** retournée : seule la personne proposée est dessinée, on montre l'autre à côté d'elle */
  flipped?: boolean
}

/** La même piste vue depuis la personne proposée : « Anne, mère de Jean ? » devient « Jean, enfant d'Anne ? ». */
function flip(index: FamilyIndex, l: LeadSlot): LeadSlot {
  const relation = l.relation === 'conjoint' ? 'conjoint' : l.relation !== 'enfant' ? 'enfant' : index.byId.get(l.subjectId)?.sex === 'F' ? 'mere' : 'pere'
  return { ...l, relation, subjectId: l.personId!, personId: l.subjectId, birth: l.subjectBirth, flipped: true }
}

/**
 * Générations d'ancêtres à montrer d'emblée : autant que possible, à condition de voir en entier les deux parents
 * sans rien déplacer (chaque génération de plus les écarte du centre). Le reste se déplie d'un appui.
 */
export function openingAncestors(width: number): number {
  let shown = 1
  // avec n générations, le père et la mère sont à SLOT × 2^(n-2) du centre
  while (shown < 4 && 2 * (SLOT * 2 ** (shown - 1) + CARD_W / 2) <= width) shown++
  return shown
}

/** Hauteur d'une carte déjà placée. */
export const heightOfNode = (n: LayoutNode) => n.h ?? CARD_H

/** Hauteur de ce qu'on lit en haut d'une carte : une vie entière peut dépasser l'écran. */
export const headOfNode = (n: LayoutNode) => (n.life ? CARD_H : heightOfNode(n))

/** générations ajoutées quand on déplie une branche */
export const UNFOLD_STEP = 3

export interface ANode {
  key: string
  personId?: string
  placeholder?: { kind: PlaceholderKind; relativeId: string }
  lead?: LeadSlot
  gen: number // 0 = focus, 1 = parents...
  parents: ANode[]
  x: number
  folded?: boolean
}

export interface DNode {
  key: string
  personId?: string
  placeholder?: { kind: PlaceholderKind; relativeId: string }
  lead?: LeadSlot
  gen: number // 0 = focus, 1 = enfants...
  partners: DNode[]
  children: DNode[]
  x: number
  folded?: boolean
  /** frère ou sœur relié à un seul des deux parents de la personne centrale */
  only?: 'father' | 'mother'
}

/** Frères et sœurs de la personne centrale, du plus proche d'elle au plus éloigné. */
export interface SiblingRow {
  left: DNode[]
  right: DNode[]
}

/** Les personnes à dessiner autour de `focusId` (sans leur place) : arbre des ancêtres et arbre des descendants. */
export function buildLineage(index: FamilyIndex, focusId: string, opts: LayoutOptions) {
  const visited = new Set<string>([focusId])

  // ---------- Ancêtres ----------
  const expanded = opts.expanded ?? new Set<string>()
  // `budget` : générations encore à afficher au-dessus (une branche dépliée en rajoute)
  const buildA = (personId: string, gen: number, key: string, budget: number): ANode => {
    const node: ANode = { key, personId, gen, parents: [], x: 0 }
    if (expanded.has(personId)) budget = Math.max(budget, UNFOLD_STEP)
    if (budget <= 0) {
      node.folded = true
      return node
    }
    const [father, mother] = orderedParents(index, personId)
    const slots: Array<[string | null, PlaceholderKind]> = [
      [father, 'father'],
      [mother, 'mother'],
    ]
    for (const [pid, kind] of slots) {
      if (pid && !visited.has(pid)) {
        visited.add(pid)
        node.parents.push(buildA(pid, gen + 1, `${key}.${kind[0]}`, budget - 1))
      } else if (!pid && opts.placeholders && gen + 1 <= 2) {
        node.parents.push({
          key: `${key}.${kind[0]}+`,
          placeholder: { kind, relativeId: personId },
          gen: gen + 1,
          parents: [],
          x: 0,
        })
      }
    }
    return node
  }
  const aRoot = buildA(focusId, 0, 'a', opts.ancestors)

  // ---------- Descendants ----------
  const buildD = (personId: string, gen: number, key: string, budget: number): DNode => {
    const node: DNode = { key, personId, gen, partners: [], children: [], x: 0 }
    if (gen > 0 && expanded.has(personId)) budget = Math.max(budget, UNFOLD_STEP)
    for (const pid of opts.partners === false ? [] : partners(index, personId)) {
      if (visited.has(pid)) continue
      visited.add(pid)
      node.partners.push({ key: `${key}~${pid}`, personId: pid, gen, partners: [], children: [], x: 0 })
    }
    if (gen === 0 && opts.placeholders) {
      node.partners.push({
        key: `${key}~+`,
        placeholder: { kind: 'partner', relativeId: personId },
        gen,
        partners: [],
        children: [],
        x: 0,
      })
    }
    if (budget <= 0) node.folded = true
    else {
      for (const cid of childrenSorted(index, personId)) {
        if (visited.has(cid)) continue
        visited.add(cid)
        node.children.push(buildD(cid, gen + 1, `${key}/${cid}`, budget - 1))
      }
      if (gen === 0 && opts.placeholders) {
        node.children.push({
          key: `${key}/+`,
          placeholder: { kind: 'child', relativeId: personId },
          gen: gen + 1,
          partners: [],
          children: [],
          x: 0,
        })
      }
    }
    return node
  }
  const dRoot = buildD(focusId, 0, 'd', opts.descendants)
  // aînés à gauche, cadets à droite ; aux deux bouts, ceux du père seul et ceux de la mère seule
  const siblings: SiblingRow = { left: [], right: [] }
  const beside = new Set<string>()
  if (opts.siblings) {
    const { older, younger, ofFather, ofMother } = siblingGroups(index, focusId)
    const row = (ids: string[], only?: DNode['only']) =>
      ids.filter((id) => !visited.has(id)).map((id): DNode => ({ key: `f${id}`, personId: id, gen: 0, partners: [], children: [], x: 0, only }))
    siblings.left = [...row(older).reverse(), ...row(ofFather, 'father').reverse()]
    siblings.right = [...row(younger), ...row(ofMother, 'mother')]
    for (const n of [...siblings.left, ...siblings.right]) beside.add(n.personId!)
    // pas de case vide entre la personne et ses cadets (« Ajouter un proche » reste au clic droit et sur la fiche)
    if (siblings.right.length) dRoot.partners = dRoot.partners.filter((p) => !p.placeholder)
  }
  for (const id of beside) visited.add(id)
  const drawnLeads = placeLeads(index, aRoot, dRoot, visited, beside, opts.leads ?? [])

  /** personnes repliées au-delà de `id` (ses ancêtres ou ses descendants pas encore dessinés) */
  const hidden = (id: string, next: Map<string, string[]>) => {
    const seen = new Set<string>()
    const stack = [...(next.get(id) ?? [])]
    while (stack.length) {
      const x = stack.pop()!
      if (seen.has(x) || visited.has(x)) continue
      seen.add(x)
      stack.push(...(next.get(x) ?? []))
    }
    return seen.size || undefined
  }
  const foldedUp = (n: ANode) => Boolean(n.folded && n.personId && index.parentsOf.has(n.personId))
  const foldedDown = (n: DNode) => Boolean(n.folded && n.personId && index.childrenOf.has(n.personId))
  return { aRoot, dRoot, siblings, hidden, foldedUp, foldedDown, drawnLeads }
}

/**
 * Glisse les pistes à leur place, une fois les vraies personnes placées : parents proposés au-dessus,
 * conjoints à droite, enfants en dessous. Une piste ne déplace ni ne remplace personne (seulement la
 * case « Ajouter le père » dont elle prend la place). Renvoie celles dont les deux personnes sont
 * déjà dessinées : il ne leur faut qu'un trait. `beside` : frères et sœurs, autour de qui rien ne se place.
 */
function placeLeads(index: FamilyIndex, aRoot: ANode, dRoot: DNode, visited: Set<string>, beside: Set<string>, leads: LeadSlot[]): LeadSlot[] {
  if (!leads.length) return []
  const drawn = leads.filter((l) => l.personId && visited.has(l.personId) && visited.has(l.subjectId))
  const bySubject = new Map<string, LeadSlot[]>()
  for (const lead of leads) {
    if (drawn.includes(lead)) continue
    const l = lead.personId && visited.has(lead.personId) && !beside.has(lead.personId) ? flip(index, lead) : lead
    bySubject.set(l.subjectId, [...(bySubject.get(l.subjectId) ?? []), l])
  }
  const of = (id: string | undefined, relation: LeadSlot['relation']) => (bySubject.get(id ?? '') ?? []).filter((l) => l.relation === relation)

  const up = (n: ANode) => {
    const real = [...n.parents]
    // une branche repliée garde ses parents cachés, et leurs pistes avec eux
    if (n.personId && !(n.folded && index.parentsOf.has(n.personId))) {
      n.parents = (['pere', 'mere'] as const).flatMap((relation) => {
        const kind = relation === 'pere' ? 'f' : 'm'
        const found = of(n.personId, relation)
        const slot = real.filter((p) => p.key === `${n.key}.${kind}` || (p.key === `${n.key}.${kind}+` && !found.length))
        return [...slot, ...found.map((lead): ANode => ({ key: `${n.key}.${kind}?${lead.id}`, lead, gen: n.gen + 1, parents: [], x: 0 }))]
      })
    }
    for (const p of real) if (p.personId) up(p)
  }
  up(aRoot)

  const down = (n: DNode) => {
    const node = (lead: LeadSlot, gen: number): DNode => ({ key: `${n.key}?${lead.id}`, lead, gen, partners: [], children: [], x: 0 })
    const kids = n.children.filter((c) => c.personId)
    // avant la case « Ajouter… », qui reste au bout
    const before = (list: DNode[], more: DNode[]) => [...list.filter((x) => !x.placeholder), ...more, ...list.filter((x) => x.placeholder)]
    n.partners = before(n.partners, of(n.personId, 'conjoint').map((l) => node(l, n.gen)))
    if (!(n.folded && index.childrenOf.has(n.personId ?? ''))) n.children = before(n.children, of(n.personId, 'enfant').map((l) => node(l, n.gen + 1)))
    kids.forEach(down)
  }
  down(dRoot)
  return drawn
}

/** Trait d'une piste entre deux cartes déjà dessinées, avec le point où la toucher. */
export function linkLeads(leads: LeadSlot[], nodes: LayoutNode[], edges: LayoutEdge[]) {
  const nodeOf = new Map(nodes.flatMap((n) => (n.personId ? [[n.personId, n] as const] : [])))
  for (const l of leads) {
    const a = nodeOf.get(l.subjectId)
    const b = nodeOf.get(l.personId!)
    if (!a || !b) continue
    const points = join(a, b)
    edges.push({ key: `l${l.id}`, kind: 'parent', lead: l.id, persons: [], points, chip: [(points[1][0] + points[2][0]) / 2, points[1][1]], box: [0, 0, 0, 0] })
  }
}

/** Trait coudé d'une carte à une autre, décalé pour ne pas se confondre avec les traits du milieu des cartes. */
function join(c: LayoutNode, p: LayoutNode): LayoutEdge['points'] {
  const cx = c.x + SECOND_SHIFT
  const px = p.x - SECOND_SHIFT
  const pBottom = p.y + heightOfNode(p)
  const cBottom = c.y + heightOfNode(c)
  if (pBottom < c.y) return elbow(cx, c.y, px, pBottom, c.y - Math.min(V_GAP / 4, (c.y - pBottom) / 2))
  if (cBottom < p.y) return elbow(cx, cBottom, px, p.y, (cBottom + p.y) / 2)
  // à la même hauteur : le trait passe au-dessus des deux cartes
  return elbow(cx, c.y, px, p.y, Math.min(c.y, p.y) - V_GAP / 4)
}

/**
 * Calcule la disposition de la vue « lignée » centrée sur une personne :
 * ancêtres au-dessus (en éventail), conjoints à droite, descendants en dessous.
 */
export function computeLayout(index: FamilyIndex, focusId: string, opts: LayoutOptions): TreeLayout {
  const { aRoot, dRoot, siblings, hidden, foldedUp, foldedDown, drawnLeads } = buildLineage(index, focusId, opts)

  // placement compact : chaque branche se glisse au plus près de sa voisine, génération par génération
  // une branche repliée garde la place d'une carte au-dessus d'elle pour son bouton « déplier »
  tidy(aRoot, (n) => n.parents, () => [-CARD_W / 2, CARD_W / 2], () => 0, foldedUp)
  const aMaxGen = maxGenA(aRoot)
  // rangée de plus en haut si une branche repliée y a son bouton
  const aTop = Math.max(aMaxGen, maxGenA(aRoot, (n) => (foldedUp(n) ? 1 : 0)))


  // la personne et ses conjoints forment une rangée, centrée au-dessus de leurs enfants
  tidy(
    dRoot,
    (n) => n.children,
    (n) => [-CARD_W / 2, CARD_W / 2 + n.partners.length * SLOT],
    (n) => (n.partners.length * SLOT) / 2,
    foldedDown,
  )
  const placePartners = (n: DNode) => {
    n.partners.forEach((p, i) => (p.x = n.x + (i + 1) * SLOT))
    n.children.forEach(placePartners)
  }
  placePartners(dRoot)
  const dMaxGen = maxGenD(dRoot)
  const dBottom = Math.max(
    dMaxGen,
    maxGenD(dRoot, (n) => (foldedDown(n) ? 1 : 0)),
  )

  // ---------- Assemblage ----------
  // Aligne la personne centrale des deux arbres.
  const aShift = 0
  const dShift = aRoot.x - dRoot.x
  const nodes: LayoutNode[] = []
  const edges: LayoutEdge[] = []
  // chaque rangée est aussi haute que sa plus haute carte (0 = la personne centrale, -1 = ses parents)
  const heightOf = (n: ANode | DNode) => (n.placeholder ? CARD_H : opts.heightOf?.(n) ?? CARD_H)
  const rowHeights = new Map<number, number>()
  const rowH = (row: number) => rowHeights.get(row) ?? CARD_H
  const grow = (row: number, n: ANode | DNode) => rowHeights.set(row, Math.max(rowH(row), heightOf(n)))
  const growA = (n: ANode) => {
    if (n.gen > 0) grow(-n.gen, n)
    n.parents.forEach(growA)
  }
  const growD = (n: DNode) => {
    grow(n.gen, n)
    n.partners.forEach((p) => grow(n.gen, p))
    n.children.forEach(growD)
  }
  growA(aRoot)
  growD(dRoot)
  const beside = [...siblings.left, ...siblings.right]
  for (const s of beside) grow(0, s)
  const rowTops = new Map<number, number>()
  let bottomRow = 0
  for (let row = -aTop, y = 0; row <= dBottom; row++) {
    rowTops.set(row, y)
    bottomRow = y + rowH(row)
    y = bottomRow + V_GAP
  }
  const yOfA = (gen: number) => rowTops.get(-gen)!
  const yOfD = (gen: number) => rowTops.get(gen)!

  const walkA = (n: ANode) => {
    if (n.gen > 0) {
      nodes.push({
        key: n.key,
        x: n.x + aShift,
        y: yOfA(n.gen),
        h: heightOf(n),
        generation: -n.gen,
        personId: n.personId,
        placeholder: n.placeholder,
        lead: n.lead?.id,
        leadFlipped: n.lead?.flipped,
        moreUp: n.folded && n.personId ? hidden(n.personId, index.parentsOf) : undefined,
      })
    }
    if (n.parents.length) {
      const childTop = yOfA(n.gen)
      const parentTop = yOfA(n.gen + 1)
      const midY = (childTop + parentTop + rowH(-n.gen - 1)) / 2
      for (const p of n.parents) {
        edges.push({
          key: `e${p.key}`,
          kind: 'parent',
          lead: p.lead?.id,
          box: [0, 0, 0, 0],
          persons: [n.personId, p.personId].filter((id): id is string => Boolean(id)),
          points: [
            [n.x + aShift, childTop],
            [n.x + aShift, midY],
            [p.x + aShift, midY],
            [p.x + aShift, parentTop + heightOf(p)],
          ],
        })
      }
      n.parents.forEach(walkA)
    }
  }
  walkA(aRoot)

  const walkD = (n: DNode) => {
    const y = yOfD(n.gen)
    nodes.push({
      key: n.key,
      x: n.x + dShift,
      y,
      h: heightOf(n),
      generation: n.gen,
      personId: n.personId,
      placeholder: n.placeholder,
      lead: n.lead?.id,
      leadFlipped: n.lead?.flipped,
      isFocus: n.gen === 0 && n === dRoot,
      moreDown: n.folded && n.personId ? hidden(n.personId, index.childrenOf) : undefined,
    })
    for (const p of n.partners) {
      nodes.push({ key: p.key, x: p.x + dShift, y, h: heightOf(p), generation: n.gen, personId: p.personId, placeholder: p.placeholder, lead: p.lead?.id, leadFlipped: p.lead?.flipped })
      if (p.personId || p.lead) {
        edges.push({
          key: `u${p.key}`,
          kind: 'union',
          lead: p.lead?.id,
          box: [0, 0, 0, 0],
          persons: [n.personId, p.personId].filter((id): id is string => Boolean(id)),
          points: [
            [n.x + dShift + CARD_W / 2, y + CARD_H / 2],
            [p.x + dShift - CARD_W / 2, y + CARD_H / 2],
          ],
        })
      }
    }
    if (n.children.length) {
      const bottom = y + heightOf(n)
      const childTop = yOfD(n.gen + 1)
      const midY = (y + rowH(n.gen) + childTop) / 2
      for (const c of n.children) {
        // le trait part du milieu entre la personne et l'autre parent s'il est affiché
        let fromX = n.x
        if (c.personId) {
          const coParent = n.partners.find(
            (p) => p.personId && (index.parentsOf.get(c.personId!) ?? []).includes(p.personId),
          )
          if (coParent) fromX = (n.x + coParent.x) / 2
        }
        const fromY = fromX === n.x ? bottom : y + CARD_H / 2
        edges.push({
          key: `e${c.key}`,
          kind: 'parent',
          lead: c.lead?.id,
          box: [0, 0, 0, 0],
          persons: [n.personId, c.personId].filter((id): id is string => Boolean(id)),
          points: [
            [fromX + dShift, fromY],
            [fromX + dShift, midY],
            [c.x + dShift, midY],
            [c.x + dShift, childTop],
          ],
        })
      }
      n.children.forEach(walkD)
    }
  }
  walkD(dRoot)

  // frères et sœurs : sur la rangée de la personne, hors de la place des descendants (rien d'autre n'y est)
  siblings.left.forEach((s, i) => (s.x = aRoot.x - (i + 1) * SLOT))
  siblings.right.forEach((s, i) => (s.x = aRoot.x + (dRoot.partners.length + i + 1) * SLOT))
  const rowTop = yOfD(0)
  const busY = beside.length ? (rowTop + (rowTops.get(-1) ?? 0) + rowH(-1)) / 2 : 0
  const bus = busSpan(aRoot, beside)
  for (const s of beside) {
    nodes.push({ key: s.key, x: s.x, y: rowTop, h: heightOf(s), generation: 0, personId: s.personId })
    // un seul parent commun : un trait à part, au-dessus de l'autre, ou au-dessous s'il devait le traverser
    const lane = !s.only ? busY : busY + (beside.some((o) => o.only === s.only && o.x >= bus[0] && o.x <= bus[1]) ? LANE : -LANE)
    for (const p of siblingParents(index, aRoot, s)) {
      edges.push(siblingEdge(s, p, rowTop, lane, yOfA(1) + heightOf(p)))
    }
  }
  linkDrawnTwice(index, nodes, edges)
  linkLeads(drawnLeads, nodes, edges)

  const { width } = normalize(nodes, edges, 0)
  const focus = nodes.find((n) => n.isFocus)!
  return {
    nodes,
    edges,
    width,
    height: bottomRow + MARGIN * 2,
    focusX: focus.x,
    focusY: focus.y,
    persons: nodes.filter((n) => n.personId).length,
    generations: generationsOf(nodes),
  }
}

/** écart entre le trait des frères et sœurs et celui d'un demi-frère */
const LANE = 14

/** Ceux des parents dessinés au-dessus de la personne centrale qui sont aussi ceux de son frère ou de sa sœur. */
export const siblingParents = (index: FamilyIndex, aRoot: ANode, s: DNode) =>
  aRoot.parents.filter((p) => p.personId && index.parentsOf.get(s.personId!)!.includes(p.personId))

/** Bouts du trait commun aux enfants des deux parents. */
function busSpan(aRoot: ANode, siblings: DNode[]): [number, number] {
  const xs = [aRoot, ...aRoot.parents, ...siblings.filter((s) => !s.only)].map((n) => n.x)
  return [Math.min(...xs), Math.max(...xs)]
}

/** Trait d'un frère ou d'une sœur à un parent, avec son coude à la hauteur `y`. */
export function siblingEdge(s: DNode, p: ANode, top: number, y: number, parentBottom: number): LayoutEdge {
  // à part du trait commun : vers la gauche pour le père, vers la droite pour la mère
  const px = p.x + (s.only === 'father' ? -SECOND_SHIFT : s.only === 'mother' ? SECOND_SHIFT : 0)
  return { key: `f${p.key}|${s.personId}`, kind: 'parent', persons: [s.personId!, p.personId!], points: elbow(s.x, top, px, parentBottom, y), box: [0, 0, 0, 0] }
}

/** décalage des traits « second », pour ne pas les confondre avec ceux du même enfant ou du même parent */
const SECOND_SHIFT = 16

/**
 * Chaque personne n'est dessinée qu'une fois. Quand on y arrive par deux chemins (ancêtre commun à deux
 * branches, enfant de deux cousins…), le second lien parent-enfant n'a pas de trait : on l'ajoute ici,
 * d'une carte à l'autre. Sans lui, l'enfant semblerait ne pas avoir ce parent.
 */
export function linkDrawnTwice(index: FamilyIndex, nodes: LayoutNode[], edges: LayoutEdge[]) {
  const nodeOf = new Map(nodes.flatMap((n) => (n.personId ? [[n.personId, n] as const] : [])))
  const isParent = (parent: string, child: string) => (index.parentsOf.get(child) ?? []).includes(parent)
  const couples = new Set(edges.filter((e) => e.kind === 'union').map((e) => e.persons.join('|')))
  const drawn = new Set<string>()
  for (const e of edges) {
    if (e.kind !== 'parent' || e.persons.length !== 2) continue
    const [parent, child] = isParent(e.persons[0], e.persons[1]) ? e.persons : [e.persons[1], e.persons[0]]
    drawn.add(`${parent}|${child}`)
    // le trait d'un enfant part du milieu du couple : il vaut aussi pour l'autre parent
    const other = (index.parentsOf.get(child) ?? []).find((p) => couples.has(`${parent}|${p}`))
    if (other) drawn.add(`${other}|${child}`)
  }
  for (const [childId, c] of nodeOf) {
    for (const parentId of index.parentsOf.get(childId) ?? []) {
      const p = nodeOf.get(parentId)
      if (!p || drawn.has(`${parentId}|${childId}`)) continue
      const points = join(c, p)
      edges.push({ key: `s${parentId}|${childId}`, kind: 'parent', second: true, persons: [childId, parentId], points, box: [0, 0, 0, 0] })
    }
  }
}

const elbow = (x1: number, y1: number, x2: number, y2: number, y: number): LayoutEdge['points'] => [[x1, y1], [x1, y], [x2, y], [x2, y2]]

/** marge autour du dessin */
export const MARGIN = 40

/** Met tout en coordonnées positives avec une marge (`top` : ordonnée du haut du dessin) et calcule les rectangles des traits. */
export function normalize(nodes: LayoutNode[], edges: LayoutEdge[], top: number) {
  let minX = Infinity
  let maxX = -Infinity
  for (const n of nodes) {
    minX = Math.min(minX, n.x)
    maxX = Math.max(maxX, n.x)
  }
  minX -= CARD_W / 2 + MARGIN
  maxX += CARD_W / 2 + MARGIN
  const dy = MARGIN - top
  for (const n of nodes) {
    n.x -= minX
    n.y += dy
  }
  for (const e of edges) {
    e.points = e.points.map(([x, y]) => [x - minX, y + dy])
    if (e.chip) e.chip = [e.chip[0] - minX, e.chip[1] + dy]
    if (e.dot) e.dot = [e.dot[0] - minX, e.dot[1] + dy]
    const xs = e.points.map((p) => p[0])
    const ys = e.points.map((p) => p[1])
    const x0 = Math.min(...xs)
    const y0 = Math.min(...ys)
    e.box = [x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0]
  }
  return { width: maxX - minX }
}

/** Nombre de générations dessinées, sans celles qui n'ont que des pistes. */
export function generationsOf(nodes: LayoutNode[]): number {
  const gens = nodes.filter((n) => !n.lead).map((n) => n.generation)
  return gens.reduce((a, b) => Math.max(a, b)) - gens.reduce((a, b) => Math.min(a, b)) + 1
}

export function maxGenA(n: ANode, extra: (n: ANode) => number = () => 0): number {
  return n.parents.reduce((m, p) => Math.max(m, maxGenA(p, extra)), n.gen + extra(n))
}
export function maxGenD(n: DNode, extra: (n: DNode) => number = () => 0): number {
  return n.children.reduce((m, c) => Math.max(m, maxGenD(c, extra)), n.gen + extra(n))
}

/**
 * Placement « en arbre compact » (à la Reingold-Tilford) : les sous-arbres frères sont rapprochés
 * jusqu'à se toucher (à H_GAP près) sur la génération où ils sont le plus proches, au lieu de réserver
 * une colonne entière à chaque feuille. Le nœud est centré au-dessus de ses enfants.
 *
 * `bounds` : bords gauche et droit de la rangée du nœud (lui et ses conjoints), par rapport à son x.
 * `anchor` : point de la rangée à centrer au-dessus des enfants, par rapport à son x.
 * `stub` : nœud replié dont la génération suivante réserve la place d'une carte (bouton « déplier »).
 * Fixe le x de chaque nœud (celui de la racine vaut 0). Coût : nombre de nœuds × profondeur.
 */
function tidy<N extends { x: number }>(
  root: N,
  kids: (n: N) => N[],
  bounds: (n: N) => [number, number],
  anchor: (n: N) => number,
  stub: (n: N) => boolean = () => false,
) {
  const offset = new Map<N, number>() // x d'un enfant par rapport à son parent
  // contour d'un sous-arbre : pour chaque génération (0 = la rangée du nœud), bords gauche et droit
  // par rapport au x du nœud
  const walk = (n: N): { l: number[]; r: number[] } => {
    const [bl, br] = bounds(n)
    const ks = kids(n)
    if (ks.length === 0) return stub(n) ? { l: [bl, -CARD_W / 2], r: [br, CARD_W / 2] } : { l: [bl], r: [br] }
    const l: number[] = []
    const r: number[] = []
    const pos: number[] = []
    for (const k of ks) {
      const c = walk(k)
      let at = 0
      if (pos.length) {
        at = -Infinity
        for (let d = 0; d < Math.min(r.length, c.l.length); d++) at = Math.max(at, r[d] - c.l[d] + H_GAP)
      }
      pos.push(at)
      for (let d = 0; d < c.l.length; d++) {
        if (d >= l.length) {
          l.push(c.l[d] + at)
          r.push(c.r[d] + at)
        } else r[d] = Math.max(r[d], c.r[d] + at)
      }
    }
    const x = (pos[0] + pos[pos.length - 1]) / 2 - anchor(n)
    ks.forEach((k, i) => offset.set(k, pos[i] - x))
    return { l: [bl, ...l.map((v) => v - x)], r: [br, ...r.map((v) => v - x)] }
  }
  walk(root)
  const absolute = (n: N, x: number) => {
    n.x = x
    for (const k of kids(n)) absolute(k, x + offset.get(k)!)
  }
  absolute(root, 0)
}
