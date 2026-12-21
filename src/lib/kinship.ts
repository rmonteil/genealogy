import { partners, type FamilyIndex } from './family'
import type { Sex } from './types'

/**
 * Calcul du lien de parenté entre deux personnes, en français courant :
 * « cousin issu de germain », « arrière-grand-mère », « oncle à la mode de Bretagne »…
 */

export interface BloodLink {
  /** générations entre A et l'ancêtre commun */
  up: number
  /** générations entre B et l'ancêtre commun */
  down: number
  /** ancêtres communs les plus proches (souvent un couple) */
  ancestors: string[]
  /** chemin de A jusqu'à l'ancêtre (A inclus, ancêtre inclus) */
  pathA: string[]
  /** chemin de B jusqu'à l'ancêtre (B inclus, ancêtre inclus) */
  pathB: string[]
  /** un seul parent commun pour des frères et sœurs, cousins… (« demi- ») */
  half: boolean
}

export interface Kinship {
  /** « cousin germain », « belle-mère »… ; vide quand aucun lien n'est trouvé */
  label: string
  /** phrase complète : « Robin est le cousin germain de Léa. » */
  blood?: BloodLink
  /** lien par alliance : la personne par qui passe le lien (conjoint de A ou de B) */
  via?: { personId: string; side: 'A' | 'B'; label: string }
}

/** Ancêtres de `id` avec leur distance (0 = la personne elle-même) et le chemin pour y arriver. */
function ancestorsOf(index: FamilyIndex, id: string): Map<string, { dist: number; path: string[] }> {
  const out = new Map<string, { dist: number; path: string[] }>([[id, { dist: 0, path: [id] }]])
  let frontier = [id]
  while (frontier.length) {
    const next: string[] = []
    for (const cur of frontier) {
      const base = out.get(cur)!
      for (const p of index.parentsOf.get(cur) ?? []) {
        if (out.has(p)) continue
        out.set(p, { dist: base.dist + 1, path: [...base.path, p] })
        next.push(p)
      }
    }
    frontier = next
  }
  return out
}

/** Lien du sang entre A et B : ancêtre(s) commun(s) le(s) plus proche(s). */
export function bloodLink(index: FamilyIndex, a: string, b: string): BloodLink | null {
  const ancA = ancestorsOf(index, a)
  const ancB = ancestorsOf(index, b)
  let best: BloodLink | null = null
  for (const [id, ia] of ancA) {
    const ib = ancB.get(id)
    if (!ib) continue
    const total = ia.dist + ib.dist
    const bestTotal = best ? best.up + best.down : Infinity
    if (total < bestTotal || (total === bestTotal && ia.dist < best!.up)) {
      best = { up: ia.dist, down: ib.dist, ancestors: [id], pathA: ia.path, pathB: ib.path, half: false }
    } else if (best && total === bestTotal && ia.dist === best.up) {
      best.ancestors.push(id)
    }
  }
  if (!best) return null
  // un seul ancêtre commun alors que celui-ci a un conjoint connu, parent du même enfant : demi-lien
  if (best.up > 0 && best.down > 0 && best.ancestors.length === 1) {
    const childA = best.pathA[best.pathA.length - 2]
    const childB = best.pathB[best.pathB.length - 2]
    const parentsA = index.parentsOf.get(childA) ?? []
    const parentsB = index.parentsOf.get(childB) ?? []
    best.half = parentsA.length >= 2 && parentsB.length >= 2 && parentsA.some((p) => !parentsB.includes(p))
  }
  return best
}

const fem = (sex: Sex) => sex === 'F'
const g = (sex: Sex, m: string, f: string) => (fem(sex) ? f : m)

/** Nom du lien du sang de A envers B (« A est le … de B »). */
export function bloodLabel(up: number, down: number, sex: Sex, half = false): string {
  const demi = half ? 'demi-' : ''
  if (up === 0 && down === 0) return 'même personne'
  if (up === 0) {
    const base = ['', g(sex, 'père', 'mère'), g(sex, 'grand-père', 'grand-mère')]
    if (down < 3) return base[down]
    if (down <= 5) return 'arrière-'.repeat(down - 2) + base[2]
    return `${g(sex, 'ancêtre', 'ancêtre')} à la ${down}e génération`
  }
  if (down === 0) {
    const base = ['', g(sex, 'fils', 'fille'), g(sex, 'petit-fils', 'petite-fille')]
    if (up < 3) return base[up]
    if (up <= 5) return 'arrière-'.repeat(up - 2) + base[2]
    return `${g(sex, 'descendant', 'descendante')} à la ${up}e génération`
  }
  if (up === 1 && down === 1) return demi + g(sex, 'frère', 'sœur')
  if (up === 1) {
    // A est un frère ou une sœur d'un ancêtre de B
    const base = g(sex, 'oncle', 'tante')
    if (down === 2) return demi + base
    if (down === 3) return demi + g(sex, 'grand-oncle', 'grand-tante')
    if (down <= 5) return demi + 'arrière-'.repeat(down - 3) + g(sex, 'grand-oncle', 'grand-tante')
    return `${demi}${base} à la ${down}e génération`
  }
  if (down === 1) {
    const base = g(sex, 'neveu', 'nièce')
    if (up === 2) return demi + base
    if (up === 3) return demi + g(sex, 'petit-neveu', 'petite-nièce')
    if (up <= 5) return demi + 'arrière-'.repeat(up - 3) + g(sex, 'petit-neveu', 'petite-nièce')
    return `${demi}${base} à la ${up}e génération`
  }
  const cousin = g(sex, 'cousin', 'cousine')
  if (up === down) {
    if (up === 2) return `${demi}${cousin} ${g(sex, 'germain', 'germaine')}`
    if (up === 3) return `${demi}${cousin} issu${g(sex, '', 'e')} de germain`
    if (up === 4) return `${demi}${cousin} issu${g(sex, '', 'e')} d’issu de germain`
    return `${demi}${cousin} éloigné${g(sex, '', 'e')} (${up}e génération)`
  }
  if (up === 2 && down === 3) return `${demi}${g(sex, 'oncle', 'tante')} à la mode de Bretagne`
  if (up === 3 && down === 2) return `${demi}${g(sex, 'neveu', 'nièce')} à la mode de Bretagne`
  return `${demi}${cousin} éloigné${g(sex, '', 'e')}`
}

/** Nom des liens par alliance les plus courants, ou null. */
function inLawLabel(index: FamilyIndex, a: string, b: string, sex: Sex): string | null {
  const parentsOf = (id: string) => index.parentsOf.get(id) ?? []
  const childrenOf = (id: string) => index.childrenOf.get(id) ?? []
  const matesA = partners(index, a)
  const matesB = partners(index, b)
  if (matesB.includes(a)) return g(sex, 'conjoint', 'conjointe')
  // A est le parent du conjoint de B
  if (matesB.some((m) => parentsOf(m).includes(a))) return g(sex, 'beau-père', 'belle-mère')
  // A est le conjoint d'un parent de B (sans être son parent)
  if (parentsOf(b).some((p) => matesA.includes(p))) return g(sex, 'beau-père', 'belle-mère')
  // A est le conjoint d'un enfant de B
  if (childrenOf(b).some((c) => matesA.includes(c))) return g(sex, 'gendre', 'belle-fille')
  // A est l'enfant du conjoint de B (sans être son enfant)
  if (matesB.some((m) => childrenOf(m).includes(a))) return g(sex, 'beau-fils', 'belle-fille')
  // A est frère/sœur du conjoint de B, ou conjoint d'un frère/sœur de B
  const sibs = (id: string) => new Set(parentsOf(id).flatMap((p) => childrenOf(p)).filter((c) => c !== id))
  if (matesB.some((m) => sibs(m).has(a)) || [...sibs(b)].some((s) => matesA.includes(s))) return g(sex, 'beau-frère', 'belle-sœur')
  return null
}

/** Lien de A envers B : du sang d'abord, sinon par alliance. */
export function kinship(index: FamilyIndex, a: string, b: string): Kinship {
  const pa = index.byId.get(a)
  if (!pa || !index.byId.get(b)) return { label: '' }
  const blood = bloodLink(index, a, b)
  if (blood) return { label: bloodLabel(blood.up, blood.down, pa.sex, blood.half), blood }
  const inLaw = inLawLabel(index, a, b, pa.sex)
  if (inLaw) return { label: inLaw }
  // A est parent du sang du conjoint de B (ou l'inverse) : « cousin de son conjoint »
  for (const m of partners(index, b)) {
    const l = bloodLink(index, a, m)
    if (l) return { label: '', blood: l, via: { personId: m, side: 'B', label: bloodLabel(l.up, l.down, pa.sex, l.half) } }
  }
  for (const m of partners(index, a)) {
    const l = bloodLink(index, m, b)
    const pm = index.byId.get(m)!
    if (l) return { label: '', blood: l, via: { personId: m, side: 'A', label: bloodLabel(l.up, l.down, pm.sex, l.half) } }
  }
  return { label: '' }
}

/** Article défini devant le nom du lien : « le », « la », « l’ ». */
export function withArticle(label: string, sex: Sex): string {
  if (/^[aeiouéèêh]/i.test(label)) return `l’${label}`
  return `${fem(sex) ? 'la' : 'le'} ${label}`
}
