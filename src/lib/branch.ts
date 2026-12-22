import { partners, type FamilyIndex } from './family'
import type { LivingMode } from './site'
import type { TreeData } from './types'

/** Qui fait partie de la branche (src-tauri/src/branch.rs). */
export type BranchScope = 'ancetres' | 'famille' | 'descendants'
export type BranchFormat = 'zip' | 'site' | 'gedcom'

export interface BranchOptions {
  person_id: string
  scope: BranchScope
  format: BranchFormat
  living: LivingMode
  include_documents: boolean
}

export interface BranchSummary {
  name: string
  persons: number
  hidden: number
  living: number
  documents: number
  bytes: number
  counts: Record<BranchScope, number>
}

export const SCOPES: Record<BranchScope, { label: string; help: string }> = {
  ancetres: { label: 'Ses ancêtres', help: 'ses parents, ses grands-parents, et ainsi de suite.' },
  famille: { label: 'Toute sa branche', help: 'ses ancêtres et tous leurs descendants (oncles, tantes, cousins, enfants…), avec les conjoints.' },
  descendants: { label: 'Ses descendants', help: 'ses enfants, ses petits-enfants, et ainsi de suite, avec les conjoints.' },
}

export const FORMATS: Record<BranchFormat, { label: string; help: string; receive: string }> = {
  zip: {
    label: 'Pour l’application Arbre de famille',
    help: 'la personne pourra continuer l’arbre de son côté.',
    receive:
      'La personne qui le reçoit ouvre l’application et choisit «\u00a0Importer\u00a0» sur l’écran des arbres. Si elle a déjà un arbre\u00a0: Réglages › Sauvegarde et partage › «\u00a0Mettre à jour cet arbre\u00a0».',
  },
  site: {
    label: 'Un site à consulter',
    help: 'se lit dans un navigateur, sans installer l’application. Plutôt sur ordinateur.',
    receive: 'La personne qui le reçoit décompresse le fichier, puis ouvre «\u00a0index.html\u00a0» : l’arbre s’affiche dans son navigateur.',
  },
  gedcom: {
    label: 'Pour un autre logiciel (GEDCOM)',
    help: 'Geneanet, Heredis… Les personnes et les liens, sans les photos ni les documents.',
    receive: 'La personne qui le reçoit l’importe dans son logiciel ou son site de généalogie.',
  },
}

/** Au-delà, la plupart des messageries refusent une pièce jointe. */
export const MAIL_LIMIT = 20_000_000

/** « 15 Mo », « 300 Ko » */
export function fileSize(bytes: number): string {
  return bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} Ko` : `${Math.round(bytes / 1_000_000)} Mo`
}

/** « Personne vivante » sans nom n'existe que dans le site : ailleurs, on garde le nom. */
export function effectiveLiving(living: LivingMode, format: BranchFormat): LivingMode {
  return living === 'anonyme' && format !== 'site' ? 'nom' : living
}

/** « 230 personnes, 39 documents (15 Mo) » */
export function contents(s: Pick<BranchSummary, 'persons' | 'documents' | 'bytes'>): string {
  const persons = `${s.persons} personne${s.persons > 1 ? 's' : ''}`
  if (!s.documents) return persons
  return `${persons}, ${s.documents} photo${s.documents > 1 ? 's' : ''} ou document${s.documents > 1 ? 's' : ''} (${fileSize(s.bytes)})`
}

/** Personnes de la branche de `personId` : même calcul que `members` dans src-tauri/src/branch.rs. */
export function branchMembers(index: FamilyIndex, personId: string, scope: BranchScope): Set<string> {
  const reach = (start: Iterable<string>, next: Map<string, string[]>) => {
    const seen = new Set<string>()
    const stack = [...start]
    while (stack.length) {
      const id = stack.pop()!
      if (seen.has(id)) continue
      seen.add(id)
      stack.push(...(next.get(id) ?? []))
    }
    return seen
  }
  if (scope === 'ancetres') return reach([personId], index.parentsOf)
  const ids = reach(scope === 'famille' ? reach([personId], index.parentsOf) : [personId], index.childrenOf)
  // les conjoints, sans leur propre famille
  const spouses = [...ids].flatMap((id) => partners(index, id))
  return new Set([...ids, ...spouses])
}

/** L'arbre réduit à ces personnes et à ce qui les concerne (mariages entre elles, leurs documents). */
export function restrictTree(data: TreeData, ids: ReadonlySet<string>): TreeData {
  const documentPersons = data.documentPersons.filter((l) => ids.has(l.person_id))
  const docs = new Set(documentPersons.map((l) => l.document_id))
  return {
    ...data,
    persons: data.persons.filter((p) => ids.has(p.id)),
    parentLinks: data.parentLinks.filter((l) => ids.has(l.parent_id) && ids.has(l.child_id)),
    unions: data.unions.filter((u) => ids.has(u.person1_id) && ids.has(u.person2_id)),
    documents: data.documents.filter((d) => docs.has(d.id)),
    documentPersons,
  }
}
