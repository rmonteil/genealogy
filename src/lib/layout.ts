import { childrenSorted, orderedParents, partners, type FamilyIndex } from './family'

export const CARD_W = 210
export const CARD_H = 132
export const H_GAP = 28
export const V_GAP = 76
const SLOT = CARD_W + H_GAP
const ROW = CARD_H + V_GAP

export type PlaceholderKind = 'father' | 'mother' | 'child' | 'partner'

export interface LayoutNode {
  key: string
  /** centre horizontal */
  x: number
  /** haut de la carte */
  y: number
  /** génération relative : -1 = parents, 0 = personne centrale, 1 = enfants */
  generation: number
  personId?: string
  placeholder?: { kind: PlaceholderKind; relativeId: string }
  isFocus?: boolean
}

export interface LayoutEdge {
  key: string
  /** polyligne en coordonnées absolues */
  points: Array<[number, number]>
  kind: 'parent' | 'union'
  /** les deux personnes reliées (pour tracer en pointillés un lien probable) */
  persons: string[]
}

export interface TreeLayout {
  nodes: LayoutNode[]
  edges: LayoutEdge[]
  width: number
  height: number
  focusX: number
  focusY: number
}

export interface LayoutOptions {
  /** nombre de générations d'ancêtres affichées (1 = parents) */
  ancestors: number
  /** nombre de générations de descendants affichées (1 = enfants) */
  descendants: number
  /** afficher les cases « Ajouter... » (désactivé en lecture seule) */
  placeholders: boolean
}

interface ANode {
  key: string
  personId?: string
  placeholder?: { kind: PlaceholderKind; relativeId: string }
  gen: number // 0 = focus, 1 = parents...
  parents: ANode[]
  x: number
}

interface DNode {
  key: string
  personId?: string
  placeholder?: { kind: PlaceholderKind; relativeId: string }
  gen: number // 0 = focus, 1 = enfants...
  partners: DNode[]
  children: DNode[]
  width: number
  x: number
}

/**
 * Calcule la disposition de la vue « lignée » centrée sur une personne :
 * ancêtres au-dessus (en éventail), conjoints à droite, descendants en dessous.
 */
export function computeLayout(index: FamilyIndex, focusId: string, opts: LayoutOptions): TreeLayout {
  const visited = new Set<string>([focusId])

  // ---------- Ancêtres ----------
  const buildA = (personId: string, gen: number, key: string): ANode => {
    const node: ANode = { key, personId, gen, parents: [], x: 0 }
    if (gen >= opts.ancestors) return node
    const [father, mother] = orderedParents(index, personId)
    const slots: Array<[string | null, PlaceholderKind]> = [
      [father, 'father'],
      [mother, 'mother'],
    ]
    for (const [pid, kind] of slots) {
      if (pid && !visited.has(pid)) {
        visited.add(pid)
        node.parents.push(buildA(pid, gen + 1, `${key}.${kind[0]}`))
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
  const aRoot = buildA(focusId, 0, 'a')

  // placement : feuilles de gauche à droite, parents centrés au-dessus... (ici « enfants » = parents)
  let cursor = 0
  const placeA = (n: ANode) => {
    if (n.parents.length === 0) {
      n.x = cursor * SLOT
      cursor += 1
      return
    }
    n.parents.forEach(placeA)
    n.x = (n.parents[0].x + n.parents[n.parents.length - 1].x) / 2
  }
  placeA(aRoot)
  const aMaxGen = maxGenA(aRoot)

  // ---------- Descendants ----------
  const buildD = (personId: string, gen: number, key: string): DNode => {
    const node: DNode = { key, personId, gen, partners: [], children: [], width: 0, x: 0 }
    for (const pid of partners(index, personId)) {
      if (visited.has(pid)) continue
      visited.add(pid)
      node.partners.push({ key: `${key}~${pid}`, personId: pid, gen, partners: [], children: [], width: 0, x: 0 })
    }
    if (gen === 0 && opts.placeholders) {
      node.partners.push({
        key: `${key}~+`,
        placeholder: { kind: 'partner', relativeId: personId },
        gen,
        partners: [],
        children: [],
        width: 0,
        x: 0,
      })
    }
    if (gen < opts.descendants) {
      for (const cid of childrenSorted(index, personId)) {
        if (visited.has(cid)) continue
        visited.add(cid)
        node.children.push(buildD(cid, gen + 1, `${key}/${cid}`))
      }
      if (gen === 0 && opts.placeholders) {
        node.children.push({
          key: `${key}/+`,
          placeholder: { kind: 'child', relativeId: personId },
          gen: gen + 1,
          partners: [],
          children: [],
          width: 0,
          x: 0,
        })
      }
    }
    return node
  }
  const dRoot = buildD(focusId, 0, 'd')

  const measure = (n: DNode): number => {
    const unit = (1 + n.partners.length) * SLOT
    const kids = n.children.reduce((s, c) => s + measure(c), 0)
    n.width = Math.max(unit, kids)
    return n.width
  }
  measure(dRoot)
  // x = centre de la carte de la personne
  const placeD = (n: DNode, left: number) => {
    const unit = (1 + n.partners.length) * SLOT
    const kidsWidth = n.children.reduce((s, c) => s + c.width, 0)
    const center = left + n.width / 2
    const unitLeft = center - unit / 2
    n.x = unitLeft + SLOT / 2
    n.partners.forEach((p, i) => (p.x = unitLeft + (i + 1) * SLOT + SLOT / 2))
    let childLeft = center - kidsWidth / 2
    for (const c of n.children) {
      placeD(c, childLeft)
      childLeft += c.width
    }
  }
  placeD(dRoot, 0)
  const dMaxGen = maxGenD(dRoot)

  // ---------- Assemblage ----------
  // Aligne la personne centrale des deux arbres.
  const aShift = 0
  const dShift = aRoot.x - dRoot.x
  const nodes: LayoutNode[] = []
  const edges: LayoutEdge[] = []
  const yOfA = (gen: number) => (aMaxGen - gen) * ROW
  const yOfD = (gen: number) => (aMaxGen + gen) * ROW

  const walkA = (n: ANode) => {
    if (n.gen > 0) {
      nodes.push({
        key: n.key,
        x: n.x + aShift,
        y: yOfA(n.gen),
        generation: -n.gen,
        personId: n.personId,
        placeholder: n.placeholder,
      })
    }
    if (n.parents.length) {
      const childTop = yOfA(n.gen)
      const parentBottom = yOfA(n.gen + 1) + CARD_H
      const midY = (childTop + parentBottom) / 2
      for (const p of n.parents) {
        edges.push({
          key: `e${p.key}`,
          kind: 'parent',
          persons: [n.personId, p.personId].filter((id): id is string => Boolean(id)),
          points: [
            [n.x + aShift, childTop],
            [n.x + aShift, midY],
            [p.x + aShift, midY],
            [p.x + aShift, parentBottom],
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
      generation: n.gen,
      personId: n.personId,
      placeholder: n.placeholder,
      isFocus: n.gen === 0 && n === dRoot,
    })
    for (const p of n.partners) {
      nodes.push({ key: p.key, x: p.x + dShift, y, generation: n.gen, personId: p.personId, placeholder: p.placeholder })
      if (p.personId) {
        edges.push({
          key: `u${p.key}`,
          kind: 'union',
          persons: [n.personId, p.personId].filter((id): id is string => Boolean(id)),
          points: [
            [n.x + dShift + CARD_W / 2, y + CARD_H / 2],
            [p.x + dShift - CARD_W / 2, y + CARD_H / 2],
          ],
        })
      }
    }
    if (n.children.length) {
      const bottom = y + CARD_H
      const childTop = yOfD(n.gen + 1)
      const midY = (bottom + childTop) / 2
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

  // Normalisation : tout en coordonnées positives avec marge.
  const margin = 40
  const minX = Math.min(...nodes.map((n) => n.x)) - CARD_W / 2 - margin
  const maxX = Math.max(...nodes.map((n) => n.x)) + CARD_W / 2 + margin
  for (const n of nodes) {
    n.x -= minX
    n.y += margin
  }
  for (const e of edges) e.points = e.points.map(([x, y]) => [x - minX, y + margin])
  const focus = nodes.find((n) => n.isFocus)!
  return {
    nodes,
    edges,
    width: maxX - minX,
    height: (aMaxGen + dMaxGen) * ROW + CARD_H + margin * 2,
    focusX: focus.x,
    focusY: focus.y,
  }
}

function maxGenA(n: ANode): number {
  return n.parents.reduce((m, p) => Math.max(m, maxGenA(p)), n.gen)
}
function maxGenD(n: DNode): number {
  return n.children.reduce((m, c) => Math.max(m, maxGenD(c)), n.gen)
}
