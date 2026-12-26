import type { MenuItem } from '../components/Menu'
import { fullName, orderedParents, siblings, unclesAndCousins, type FamilyIndex } from './family'
import { worthSearching } from './insee'
import type { PlaceholderKind } from './layout'
import type { Person } from './types'

/**
 * À étaler sur l'élément qui montre une personne (`<button {...personTarget(p.id)}>`) : clic droit, appui long
 * et touche Menu y ouvrent les raccourcis de cette personne (src/components/PersonMenu.tsx).
 */
export const personTarget = (id: string) => ({ 'data-person': id })

const TARGET = '[data-person]'
/** Dans une fenêtre où l'on choisit quelqu'un, partir ailleurs ferait perdre la saisie : pas de raccourcis. */
const CHOOSING = 'dialog .search-results, dialog form'

/** Élément d'une personne autour de `target`, s'il y en a un. */
export function personAt(target: EventTarget | null): Element | null {
  const el = target instanceof Element ? target : null
  if (!el || el.closest('input, textarea, select, [contenteditable="true"]') || el.closest(CHOOSING)) return null
  return el.closest(TARGET)
}

export interface ShortcutContext {
  person: Person
  index: FamilyIndex
  canEdit: boolean
  /** nombre de pistes à vérifier qui parlent de cette personne */
  leads?: number
  /** adresse de l'arbre : /arbre/… */
  treeUrl: string
  /** écran ouvert, sans les paramètres */
  pathname: string
  /** personne au centre, si l'écran ouvert est l'arbre ou les lignées */
  centerId?: string
  go: (to: string) => void
  /** ouvre sa fiche ; absent si elle est déjà ouverte à côté du dessin */
  showSheet?: () => void
  /** met la personne au centre de l'arbre ou des lignées (`path`) */
  center: (path: string) => void
  /** arbre centré sur la personne, avec ses pistes et seulement les siennes */
  showLeads?: () => void
  /** arbre réduit à ses oncles, tantes et cousins ; absent s'il est déjà affiché */
  showCousins?: () => void
  /** arbre centré sur la personne, avec ses frères et sœurs ; absent s'ils sont déjà affichés */
  showSiblings?: () => void
  /** l'arbre ouvert montre tout le monde, ou les oncles et cousins : la vue habituelle reste à proposer */
  otherView?: boolean
  edit: () => void
  addDocuments: () => void
  addRelative: (kind: PlaceholderKind) => void
  highlight: () => void
  /** la montrer à l'ouverture de l'arbre ; absent si c'est déjà elle */
  openOn?: () => void
  searchDeath: () => void
  /** recherche avec l'IA ; absent sur téléphone, dans le site familial et pour une personne peut-être vivante */
  research?: () => void
  remove: () => void
}

const RELATIVES: Array<{ kind: PlaceholderKind; label: string }> = [
  { kind: 'father', label: 'Son père' },
  { kind: 'mother', label: 'Sa mère' },
  { kind: 'partner', label: 'Un conjoint' },
  { kind: 'child', label: 'Un enfant' },
]

/**
 * Tout ce qu'on peut faire avec une personne, à un seul endroit : le clic droit et le menu ⋮ de la fiche s'en servent.
 * `main` : le plus courant ; `more` : le reste, derrière « Plus d'actions ». Ce qui mènerait là où l'on est déjà est omis.
 */
export function personShortcuts(c: ShortcutContext): { main: MenuItem[]; more: MenuItem[] } {
  const { person: p, treeUrl } = c
  const sheet = `${treeUrl}/personne/${p.id}`
  const lineages = `${treeUrl}/lignees`
  const [father, mother] = orderedParents(c.index, p.id)
  const missing = RELATIVES.filter((r) => !(r.kind === 'father' && father) && !(r.kind === 'mother' && mother))

  // six entrées au plus : ses frères et sœurs, ses cousins et ses pistes prennent la place des documents,
  // puis des lignées, puis de « Modifier » (aussi sur la fiche), qui passent dans « Plus d'actions »
  const near = c.showCousins && unclesAndCousins(c.index, p.id)
  const cousins = !!near && near.uncles.length > 0
  const leads = c.leads && c.showLeads ? c.leads : 0
  const family = !!c.showSiblings && siblings(c.index, p.id).length > 0
  const added = [family, cousins, leads > 0].filter(Boolean).length
  const documents = c.canEdit && { label: 'Ajouter des documents', icon: 'upload', onSelect: c.addDocuments } as const
  const itsLineages = !(c.pathname === lineages && c.centerId === p.id) && {
    label: c.pathname === lineages ? 'Mettre au centre des lignées' : 'Voir ses lignées',
    icon: 'fan',
    onSelect: () => c.center(lineages),
  } as const

  const edit = c.canEdit && { label: 'Modifier', icon: 'edit', onSelect: c.edit } as const

  const main: Array<MenuItem | false> = [
    c.pathname !== sheet && !!c.showSheet && { label: 'Voir sa fiche', icon: 'person', onSelect: c.showSheet },
    (c.otherView || !(c.pathname === treeUrl && c.centerId === p.id)) && {
      label: c.otherView ? 'Voir ses ancêtres et descendants' : c.pathname === treeUrl ? 'Mettre au centre de l’arbre' : 'Voir dans l’arbre',
      icon: 'tree',
      onSelect: () => c.center(treeUrl),
    },
    family && { label: 'Voir ses frères et sœurs', icon: 'group', onSelect: c.showSiblings },
    cousins && { label: 'Voir ses oncles, tantes et cousins', icon: 'group', onSelect: c.showCousins },
    added < 2 && itsLineages,
    leads > 0 && { label: leads > 1 ? `Voir ses pistes (${leads})` : 'Voir sa piste', icon: 'lightbulb', onSelect: c.showLeads },
    c.canEdit && {
      label: 'Ajouter un proche',
      icon: 'person-add',
      items: missing.map((r) => ({ label: r.label, icon: 'add', onSelect: () => c.addRelative(r.kind) })),
    },
    added < 1 && documents,
    added < 3 && edit,
  ]
  const more: Array<MenuItem | false> = [
    added > 2 && edit,
    added > 1 && itsLineages,
    added > 0 && documents,
    { label: 'Lien de parenté avec…', icon: 'kinship', onSelect: () => c.go(`${treeUrl}/parente?a=${p.id}`) },
    { label: 'Statistiques de sa branche', icon: 'chart', onSelect: () => c.go(`${treeUrl}/statistiques?p=${p.id}`) },
    c.canEdit && { label: 'Imprimer sa branche…', icon: 'print', onSelect: () => c.go(`${treeUrl}/impression?p=${p.id}`) },
    c.canEdit && { label: 'Envoyer sa branche…', icon: 'share', onSelect: () => c.go(`${treeUrl}/envoyer?p=${p.id}`) },
    c.canEdit && { label: 'Mettre en avant…', icon: 'award', onSelect: c.highlight },
    c.canEdit && !!c.openOn && { label: 'Ouvrir l’arbre sur cette personne', icon: 'home', onSelect: c.openOn },
    c.canEdit && !!c.research && { label: 'Chercher avec l’IA…', icon: 'search', onSelect: c.research },
    c.canEdit && worthSearching(p) && { label: 'Chercher son décès (INSEE)', icon: 'search', onSelect: c.searchDeath },
    c.canEdit && { label: 'Supprimer de l’arbre', icon: 'delete', danger: true, onSelect: c.remove },
  ]
  const kept = (items: Array<MenuItem | false>) => items.filter((i): i is MenuItem => i !== false)
  return { main: kept(main), more: kept(more) }
}

/** Texte de suppression, commun à tous les endroits d'où l'on peut supprimer. */
export function removalTexts(p: Person) {
  return {
    title: `Suppression de ${fullName(p)}`,
    options: {
      intro: 'Ses liens de famille seront retirés. Ses documents restent dans l’arbre. Vous pourrez annuler depuis l’historique.',
      confirmLabel: 'Supprimer',
      doneText: `${fullName(p)} a été supprimé${p.sex === 'F' ? 'e' : ''} de l’arbre.`,
    },
  }
}
