import type { LivingMode } from './site'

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
