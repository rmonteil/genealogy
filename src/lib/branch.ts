import type { FamilyIndex } from './family'
import { joinFr } from './updateSummary'
import type { LivingMode } from './site'
import type { TreeData } from './types'

/** Qui fait partie de la branche (src-tauri/src/branch.rs). */
export type BranchScope = 'ancetres' | 'famille' | 'descendants'
/** Ce que l'on exporte : tout l'arbre, ou une branche. */
export type ExportScope = 'tout' | BranchScope
export type BranchFormat = 'zip' | 'site' | 'gedcom'

export interface BranchOptions {
  /** vide pour tout l'arbre */
  person_id: string
  scope: ExportScope
  format: BranchFormat
  living: LivingMode
  include_documents: boolean
  remove_notes: boolean
  remove_testimony: boolean
  /** documents et sources de `mentions` que l'on laisse partir quand même */
  allowed: string[]
}

/** Document ou source qui semble nommer une personne vivante sans être rattaché à elle (src-tauri/src/mentions.rs). */
export interface Mention {
  id: string
  kind: 'document' | 'source'
  title: string
  /** personnes vivantes de l'arbre ; vide si `born` */
  names: string[]
  /** année de naissance d'une personne que l'arbre ne connaît pas */
  born: number | null
  excerpt: string
}

export interface BranchSummary {
  name: string
  persons: number
  hidden: number
  living: number
  /** fiches qui ont des notes, témoignages cités : retirés ou non selon les options */
  notes: number
  testimony: number
  /** à vérifier : retirés, sauf ceux de `allowed` */
  mentions: Mention[]
  documents: number
  bytes: number
  counts: Record<ExportScope, number>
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
      'La personne qui le reçoit ouvre l’application et choisit «\u00a0Importer\u00a0» sur l’écran des arbres. Si elle a déjà un arbre\u00a0: Réglages › Sauvegarde › «\u00a0Reprendre une sauvegarde dans cet arbre\u00a0».',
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

/** Cases « À retirer ». `names` absent : la personne n'a pas touché à cette case. */
export interface Removal {
  details: boolean
  names?: boolean
  notes: boolean
  testimony: boolean
}

export const REMOVE_ALL: Removal = { details: true, notes: true, testimony: true }

/**
 * Faut-il retirer aussi le nom des vivants ? D'office pour un GEDCOM, qui finit souvent sur un site public. Pas pour le site
 * familial, sauf demande. Jamais pour l'application : des fiches sans nom y seraient impossibles à reconnaître.
 */
export function hidesNames(r: Removal, format: BranchFormat): boolean {
  return r.details && format !== 'zip' && (r.names ?? format === 'gedcom')
}

export function livingMode(r: Removal, format: BranchFormat): LivingMode {
  return !r.details ? 'tout' : hidesNames(r, format) ? 'anonyme' : 'nom'
}

/** « Semble nommer Anne ROUX, Paul ROUX et 3 autres. » */
export function mentionReason(m: Pick<Mention, 'names' | 'born'>): string {
  if (!m.names.length) return `Cite une personne née en ${m.born}, absente de l’arbre et peut-être vivante.`
  const more = m.names.length - 3
  return `Semble nommer ${joinFr(more > 0 ? [...m.names.slice(0, 3), `${more} autre${more > 1 ? 's' : ''}`] : m.names)}.`
}

/** « les dates, lieux et notes de 12 personnes vivantes, et les notes de 80 fiches » ; vide si rien n'est retiré. */
export function removedText(
  s: Pick<BranchSummary, 'hidden' | 'notes' | 'testimony' | 'mentions'>,
  r: Removal,
  format: BranchFormat,
  allowed: readonly string[] = [],
): string {
  const parts: string[] = []
  const what = hidesNames(r, format) ? 'le nom et les détails' : 'les détails'
  if (r.details && s.hidden) parts.push(`${what} ${s.hidden > 1 ? `de ${s.hidden.toLocaleString('fr-FR')} personnes vivantes` : 'd’une personne vivante'}`)
  const count = (kind: Mention['kind']) => s.mentions.filter((m) => m.kind === kind && !allowed.includes(m.id)).length
  const named = [
    count('document') && `${count('document')} document${count('document') > 1 ? 's' : ''}`,
    count('source') && `${count('source')} source${count('source') > 1 ? 's' : ''}`,
  ].filter((x): x is string => !!x)
  if (named.length) parts.push(`${named.join(' et ')} à vérifier`)
  if (r.notes && s.notes) parts.push(`les notes ${s.notes > 1 ? `de ${s.notes.toLocaleString('fr-FR')} fiches` : 'd’une fiche'}`)
  if (r.testimony && s.testimony) parts.push(s.testimony > 1 ? `${s.testimony.toLocaleString('fr-FR')} témoignages` : 'un témoignage')
  return joinFr(parts)
}

/** « 230 personnes, 39 documents (15 Mo) » */
export function contents(s: Pick<BranchSummary, 'persons' | 'documents' | 'bytes'>): string {
  const persons = `${s.persons.toLocaleString('fr-FR')} personne${s.persons > 1 ? 's' : ''}`
  if (!s.documents) return persons
  return `${persons}, ${s.documents.toLocaleString('fr-FR')} photo${s.documents > 1 ? 's' : ''} ou document${s.documents > 1 ? 's' : ''} (${fileSize(s.bytes)})`
}

/**
 * Personnes liées par le sang à `personId`, pour les statistiques. Contrairement à la branche envoyée ou imprimée
 * (`members` dans src-tauri/src/branch.rs), les conjoints n'en font pas partie.
 */
export function bloodline(index: FamilyIndex, personId: string, scope: BranchScope): Set<string> {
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
  return reach(scope === 'famille' ? reach([personId], index.parentsOf) : [personId], index.childrenOf)
}

/** L'arbre réduit à ces personnes et à ce qui les concerne (tous leurs mariages, même avec un conjoint non compté, leurs documents). */
export function restrictTree(data: TreeData, ids: ReadonlySet<string>): TreeData {
  const documentPersons = data.documentPersons.filter((l) => ids.has(l.person_id))
  const docs = new Set(documentPersons.map((l) => l.document_id))
  return {
    ...data,
    persons: data.persons.filter((p) => ids.has(p.id)),
    parentLinks: data.parentLinks.filter((l) => ids.has(l.parent_id) && ids.has(l.child_id)),
    unions: data.unions.filter((u) => ids.has(u.person1_id) || ids.has(u.person2_id)),
    residences: data.residences?.filter((r) => ids.has(r.person_id)),
    documents: data.documents.filter((d) => docs.has(d.id)),
    documentPersons,
  }
}
