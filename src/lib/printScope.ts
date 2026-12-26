import { birthYears } from './birthYears'
import type { FamilyIndex } from './family'
import { computeFamily, type FamilyLayouts } from './familyLayout'
import type { TreeArrangement } from './preferences'
import { computeTimeLayout } from './timeLayout'

/** Quelle partie de l'arbre imprimer. Les trois premiers choix sont ceux de « Envoyer une branche ». */
export type PrintScope = 'ancetres' | 'famille' | 'descendants' | 'lignee' | 'tout'

export const PRINT_SCOPES: Record<PrintScope, { label: string; help: string; subtitle: string }> = {
  tout: { label: 'Tout l’arbre', help: 'toutes les personnes, y compris la famille des conjoints.', subtitle: '' },
  famille: {
    label: 'Toute sa branche',
    help: 'ses ancêtres et tous leurs descendants (oncles, tantes, cousins…), avec les conjoints.',
    subtitle: 'Branche de',
  },
  ancetres: { label: 'Ses ancêtres', help: 'ses parents, ses grands-parents, et ainsi de suite.', subtitle: 'Ascendance de' },
  descendants: { label: 'Ses descendants', help: 'ses enfants, ses petits-enfants, avec les conjoints.', subtitle: 'Descendance de' },
  lignee: { label: 'Ses ancêtres et ses descendants', help: 'sans les oncles, tantes ni cousins.', subtitle: 'Famille de' },
}

/** Sur le papier, pas de durées de vie : les cartes y ont toutes la même taille. */
export type PrintArrangement = Exclude<TreeArrangement, 'vies'>

export interface PrintChoice {
  scope: PrintScope
  /** générations d'ancêtres et de descendants (Infinity : toutes) */
  ancestors: number
  descendants: number
  arrangement: PrintArrangement
}

export const usesAncestors = (s: PrintScope) => s === 'ancetres' || s === 'lignee' || s === 'famille'
export const usesDescendants = (s: PrintScope) => s === 'descendants' || s === 'lignee'
/** Les dates ne rangent que des lignées directes : avec les cousins, les cartes se chevaucheraient. */
export const canUseDates = (s: PrintScope) => s === 'ancetres' || usesDescendants(s)

/** Dispose les personnes choisies. Sans aucune date connue, l'arbre reste rangé par générations. */
export function printLayouts(index: FamilyIndex, focusId: string, choice: PrintChoice): FamilyLayouts {
  const { scope } = choice
  if (scope === 'tout') return computeFamily(index, focusId, 'tout')
  const opts = {
    ancestors: usesAncestors(scope) ? choice.ancestors : 0,
    descendants: scope === 'famille' ? Infinity : usesDescendants(scope) ? choice.descendants : 0,
    partners: scope !== 'ancetres',
  }
  if (choice.arrangement === 'dates' && canUseDates(scope)) {
    const byDates = computeTimeLayout(index, focusId, opts, birthYears(index))
    if (byDates) return { plain: byDates }
  }
  return computeFamily(index, focusId, { ...opts, collaterals: scope === 'famille' })
}
