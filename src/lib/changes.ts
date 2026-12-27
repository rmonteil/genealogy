// Aperçu et historique des modifications : voir docs/HISTORIQUE.md.
// Le cœur Rust (src-tauri/src/history.rs) note chaque ligne de la base touchée par une
// écriture ; ici on appelle ses commandes et on traduit ces lignes en phrases lisibles.
import { invoke } from '@tauri-apps/api/core'
import { fullName } from './family'
import { reasonLabel } from './highlights'
import type { PersonInput, Residence, TreeData, UnionKind } from './types'

/** Une ligne de la base modifiée : `before` absent pour un ajout, `after` absent pour une suppression. */
export interface RowChange {
  tbl: string
  op: 'insert' | 'update' | 'delete'
  key: Record<string, unknown>
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}

export interface ChangeSummary {
  id: number
  /** identifiant stable, le même sur tous les ordinateurs */
  uid: string
  tree_id: string
  label: string
  /** "local", ou l'origine d'un lot (import, synchronisation…) */
  source: string
  created_at: string
  /** entrée qui a annulé celle-ci (null si elle est en vigueur) */
  undone_by: number | null
  /** entrées que celle-ci annule (vide pour une modification ordinaire) */
  undoes: number[]
  row_count: number
}

export interface ChangeDetail {
  change: ChangeSummary
  rows: RowChange[]
}

export interface UndoPreview {
  rows: RowChange[]
  /** lignes retouchées depuis : l'annulation seule est impossible */
  conflicts: RowChange[]
}

/** Opérations simples, exécutées par le cœur Rust (enum history::Op). */
export type Op =
  | { op: 'create_person'; person: Partial<PersonInput> & { id?: string } }
  | { op: 'update_person'; id: string; values: Partial<PersonInput> }
  | { op: 'delete_person'; id: string }
  | { op: 'add_parent_link'; parent_id: string; child_id: string }
  | { op: 'remove_parent_link'; parent_id: string; child_id: string }
  | { op: 'add_union'; id?: string; person1_id: string; person2_id: string; kind?: UnionKind; date?: string; place?: string }
  | { op: 'update_union'; id: string; values: { kind?: UnionKind; date?: string; place?: string; ended?: boolean } }
  | { op: 'remove_union'; id: string }
  | { op: 'update_document'; id: string; values: Record<string, string> }
  | { op: 'link_document'; document_id: string; person_id: string }
  | { op: 'unlink_document'; document_id: string; person_id: string }
  | { op: 'delete_document'; id: string }
  | { op: 'set_root_person'; person_id: string | null }
  | { op: 'rename_tree'; name: string }
  | { op: 'set_highlight'; person_id: string; reason: string; hidden?: boolean; text?: string }
  | { op: 'remove_highlight'; person_id: string; reason: string }
  | { op: 'add_residence'; residence: Omit<Residence, 'id' | 'tree_id'> & { id?: string } }
  | { op: 'update_residence'; id: string; values: Partial<Pick<Residence, 'place' | 'address' | 'date' | 'citation_id'>> }
  | { op: 'remove_residence'; id: string }
  | { op: 'set_personal_note'; person_id: string; text: string }

export interface Applied {
  change: ChangeSummary | null
  /** un résultat par opération : identifiant créé, ou null */
  results: Array<string | null>
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args)
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : (e as Error)?.message ?? String(e))
  }
}

/** Nouvel identifiant, pour créer une personne et y faire référence dans le même lot. */
export const newId = () => crypto.randomUUID()

export function previewOps(treeId: string, ops: Op[]): Promise<RowChange[]> {
  return call('preview_ops', { tree_id: treeId, ops })
}

export function applyOps(treeId: string, label: string, ops: Op[]): Promise<Applied> {
  return call('apply_ops', { tree_id: treeId, label, ops })
}

export function listHistory(treeId: string, limit = 100, offset = 0): Promise<ChangeSummary[]> {
  return call('list_history', { tree_id: treeId, limit, offset })
}

export function historyChange(id: number): Promise<ChangeDetail> {
  return call('history_change', { id })
}

export function previewUndo(treeId: string, ids: number[]): Promise<UndoPreview> {
  return call('preview_undo', { tree_id: treeId, ids })
}

export function undoChanges(treeId: string, ids: number[], label: string): Promise<ChangeSummary> {
  return call('undo_changes', { tree_id: treeId, ids, label })
}

/** Entrées à annuler pour revenir à l'état d'avant l'entrée `id`. */
export function revertTargets(treeId: string, id: number): Promise<number[]> {
  return call('revert_targets', { tree_id: treeId, id })
}

export function previewValidateHypothesis(id: string, candidateId: string, otherParent: string | null = null): Promise<RowChange[]> {
  return call('preview_validate_hypothesis', { id, candidate_id: candidateId, other_parent: otherParent })
}

export function previewDismissLead(candidateId: string, reason: string): Promise<RowChange[]> {
  return call('preview_dismiss_lead', { id: candidateId, reason })
}

// ---------------------------------------------------------------------
// Traduction en phrases
// ---------------------------------------------------------------------

export interface FieldChange {
  label: string
  before: string
  after: string
}

export interface ChangeLine {
  kind: 'add' | 'edit' | 'remove'
  /** table touchée, pour regrouper un long aperçu */
  tbl: string
  title: string
  fields: FieldChange[]
}

const FIELD_LABELS: Record<string, string> = {
  first_names: 'Prénoms',
  last_name: 'Nom',
  birth_name: 'Nom de naissance',
  sex: 'Sexe',
  birth_date: 'Naissance',
  birth_place: 'Lieu de naissance',
  death_date: 'Décès',
  death_place: 'Lieu de décès',
  is_deceased: 'Décédé(e)',
  occupation: 'Métier',
  notes: 'Notes',
  photo_document_id: 'Photo de profil',
  wikipedia_url: 'Page Wikipédia',
  name: 'Nom de l’arbre',
  root_person_id: 'Personne affichée à l’ouverture',
  kind: 'Type',
  date: 'Date',
  place: 'Lieu',
  ended: 'Terminée',
  title: 'Titre',
  description: 'Description',
  doc_date: 'Date du document',
  content: 'Contenu',
  url: 'Lien',
  source: 'Source',
  relation: 'Lien recherché',
  status: 'État',
  arguments: 'Arguments',
  person_id: 'Personne',
  hypothesis_id: 'Hypothèse',
  document_id: 'Document',
  chosen_candidate_id: 'Piste retenue',
  repository: 'Lieu de conservation',
  cote: 'Cote',
  page: 'Page, vue ou numéro d’acte',
  quality: 'Qualité de la preuve',
  event: 'Événement',
  extract: 'Ce que dit la source',
  ai_reading: 'Lecture de l’acte',
  source_id: 'Source',
  reason: 'Raison',
  address: 'Adresse',
  citation_id: 'Source',
}

/** Colonnes techniques jamais montrées. */
const HIDDEN = new Set(['id', 'tree_id', 'created_at', 'updated_at', 'storage_path', 'mime_type', 'size_bytes'])

const SEX: Record<string, string> = { F: 'Femme', M: 'Homme', U: 'Inconnu' }
const QUALITY_LABELS: Record<string, string> = { original: 'Acte original', copie: 'Copie ou relevé', indirect: 'Arbre ou témoignage', supposition: 'Supposition' }
const AI_LABELS: Record<string, string> = { 'a-verifier': 'Lu par l’IA, à vérifier', verifiee: 'Lu par l’IA, vérifié' }

const STATUS_LABELS: Record<string, string> = { ouverte: 'En cours', validee: 'Résolue', abandonnee: 'Abandonnée' }
const RELATION_LABELS: Record<string, string> = { pere: 'Son père', mere: 'Sa mère', conjoint: 'Son conjoint', enfant: 'Un enfant', autre: 'Autre' }

type Row = Record<string, unknown>

/** Noms des personnes et titres des documents, y compris ceux créés ou supprimés par le lot. */
function namer(rows: RowChange[], data?: TreeData) {
  const persons = new Map<string, string>()
  const docs = new Map<string, string>()
  const sources = new Map<string, string>()
  const cited = new Map<string, unknown>()
  for (const p of data?.persons ?? []) persons.set(p.id, fullName(p))
  for (const d of data?.documents ?? []) docs.set(d.id, d.title || 'Sans titre')
  const leads = new Map<string, string>()
  for (const r of rows) {
    const v = (r.after ?? r.before) as Row
    if (r.tbl === 'hypothesis_candidates') leads.set(String(v.id), `${v.first_names ?? ''} ${v.last_name ?? ''}`.trim() || (persons.get(String(v.person_id)) ?? ''))
    if (r.tbl === 'persons') {
      const n = `${v.first_names ?? ''} ${v.birth_name || v.last_name || ''}`.trim()
      if (!persons.has(String(v.id)) || r.after) persons.set(String(v.id), n || 'Sans nom')
    }
    if (r.tbl === 'documents') docs.set(String(v.id), String(v.title || 'Sans titre'))
    if (r.tbl === 'citations') cited.set(String(v.id), v.source_id)
    if (r.tbl === 'sources') sources.set(String(v.id), String(v.title || 'Sans titre'))
  }
  return {
    lead: (id: unknown) => (id ? leads.get(String(id)) || 'Oui' : ''),
    person: (id: unknown) => (id ? (persons.get(String(id)) ?? 'une personne') : ''),
    doc: (id: unknown) => (id ? (docs.get(String(id)) ?? 'un document') : ''),
    // les sources ne sont pas dans TreeData : leur titre n'est connu que si le lot y touche
    citation: (id: unknown) => (id ? (sources.get(String(cited.get(String(id)))) ?? 'une source de sa fiche') : ''),
    source: (id: unknown) => (id ? (sources.get(String(id)) ?? 'une source') : ''),
  }
}

function formatValue(field: string, v: unknown, n: ReturnType<typeof namer>): string {
  if (v === null || v === undefined || v === '') return ''
  if (field === 'sex') return SEX[String(v)] ?? String(v)
  if (field === 'is_deceased' || field === 'ended') return v === 1 || v === true ? 'Oui' : 'Non'
  if (field === 'root_person_id' || field === 'person_id' || field === 'person1_id' || field === 'person2_id') return n.person(v)
  if (field === 'photo_document_id' || field === 'document_id') return n.doc(v)
  if (field === 'source_id') return n.source(v)
  if (field === 'citation_id') return n.citation(v)
  if (field === 'quality') return QUALITY_LABELS[String(v)] ?? String(v)
  if (field === 'ai_reading') return AI_LABELS[String(v)] ?? String(v)
  if (field === 'status') return STATUS_LABELS[String(v)] ?? String(v)
  if (field === 'relation') return RELATION_LABELS[String(v)] ?? String(v)
  if (field === 'chosen_candidate_id') return n.lead(v)
  return String(v)
}

function fieldsOf(r: RowChange, n: ReturnType<typeof namer>, skip: string[] = []): FieldChange[] {
  const b = r.before ?? {}
  const a = r.after ?? {}
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])]
  return keys
    .filter((k) => !HIDDEN.has(k) && !skip.includes(k))
    .map((k) => ({ label: FIELD_LABELS[k] ?? k, before: formatValue(k, b[k], n), after: formatValue(k, a[k], n) }))
    .filter((f) => f.before !== f.after)
}

const VERB = { insert: 'add', update: 'edit', delete: 'remove' } as const

/** La première ligne qui diffère entre deux textes : un acte entier serait illisible dans l'historique. */
function changedLine(before: string, after: string) {
  if (before === after) return []
  const [a, b] = [before.split('\n'), after.split('\n')]
  const i = Math.max(0, a.findIndex((l, n) => l !== b[n]))
  return [{ label: 'Texte lu', before: a[i] ?? '', after: b[i] ?? '' }]
}

/** Traduit les lignes touchées en phrases (« Nouvelle personne : Jean Monteil », champ par champ). */
export function describeRows(rows: RowChange[], data?: TreeData): ChangeLine[] {
  const n = namer(rows, data)
  // identifiants techniques qui accompagnent les fiches (src-tauri/src/identity.rs) : jamais détaillés,
  // mais annoncés s'ils sont le seul changement
  const shown = rows.filter((r) => r.tbl !== 'person_uids')
  if (!shown.length && rows.length) {
    const title = rows.some((r) => r.op !== 'delete')
      ? 'Aucune information ne change. Vos fiches seront seulement mieux reconnues aux prochaines mises à jour.'
      : 'Aucune information ne change. Vos fiches seront moins bien reconnues aux prochaines mises à jour.'
    return [{ tbl: 'person_uids', kind: 'edit', title, fields: [] }]
  }
  return shown.map((r) => ({ tbl: r.tbl, ...describeRow(r, n) }))
}

function describeRow(r: RowChange, n: ReturnType<typeof namer>): Omit<ChangeLine, 'tbl'> {
  const v = (r.after ?? r.before ?? {}) as Row
  const kind = VERB[r.op]
  const add = r.op === 'insert'
  const del = r.op === 'delete'
  switch (r.tbl) {
    case 'persons': {
      const name = n.person(v.id)
      return { kind, title: add ? `Nouvelle personne : ${name}` : del ? `Suppression de ${name}` : `Fiche de ${name}`, fields: del ? [] : fieldsOf(r, n) }
    }
    case 'parent_links': {
      const p = n.person(v.parent_id)
      const c = n.person(v.child_id)
      return { kind, title: add ? `${p} devient parent de ${c}` : `${p} n’est plus parent de ${c}`, fields: [] }
    }
    case 'unions': {
      const t = `${n.person(v.person1_id)} et ${n.person(v.person2_id)}`
      return { kind, title: add ? `Nouvelle union : ${t}` : del ? `Union retirée : ${t}` : `Union de ${t}`, fields: del ? [] : fieldsOf(r, n, ['person1_id', 'person2_id']) }
    }
    case 'documents': {
      const t = `« ${n.doc(v.id)} »`
      return { kind, title: add ? `Nouveau document ${t}` : del ? `Suppression du document ${t}` : `Document ${t}`, fields: del || add ? [] : fieldsOf(r, n) }
    }
    case 'document_persons': {
      const t = `« ${n.doc(v.document_id)} »`
      return { kind, title: add ? `Document ${t} rattaché à ${n.person(v.person_id)}` : `Document ${t} détaché de ${n.person(v.person_id)}`, fields: [] }
    }
    case 'trees':
      return { kind, title: 'Réglages de l’arbre', fields: fieldsOf(r, n) }
    case 'finds':
      return { kind, title: add ? `Nouvelle trouvaille « ${v.title} »` : del ? `Suppression de la trouvaille « ${v.title} »` : `Trouvaille « ${v.title} »`, fields: del ? [] : fieldsOf(r, n) }
    case 'hypotheses':
      return { kind, title: add ? `Nouvelle hypothèse « ${v.title} »` : del ? `Suppression de l’hypothèse « ${v.title} »` : `Hypothèse « ${v.title} »`, fields: del ? [] : fieldsOf(r, n) }
    case 'hypothesis_candidates': {
      const t = `${v.first_names ?? ''} ${v.last_name ?? ''}`.trim() || n.person(v.person_id)
      return { kind, title: add ? `Nouvelle piste : ${t}` : del ? `Piste retirée : ${t}` : `Piste : ${t}`, fields: del ? [] : fieldsOf(r, n, ['hypothesis_id']) }
    }
    case 'dismissed_leads': {
      const who = n.lead(v.candidate_id)
      const t = who && who !== 'Oui' ? ` : ${who}` : ''
      return { kind: 'edit', title: del ? `Piste reprise${t}` : `Piste écartée${t}`, fields: del ? [] : [{ label: 'Raison', before: '', after: String(v.reason ?? '') }] }
    }
    case 'sources':
      return { kind, title: add ? `Nouvelle source « ${v.title} »` : del ? `Suppression de la source « ${v.title} »` : `Source « ${v.title} »`, fields: del ? [] : fieldsOf(r, n) }
    case 'citations': {
      const t = `« ${n.source(v.source_id)} » pour ${n.person(v.person_id)}`
      return { kind, title: add ? `Source ${t}` : del ? `Source retirée : ${t}` : `Source ${t}`, fields: del || add ? [] : fieldsOf(r, n, ['person_id']) }
    }
    case 'document_readings': {
      const t = `« ${n.doc(v.document_id)} »`
      const who = v.tool ? String(v.tool) : 'un outil d’IA'
      return {
        kind,
        title: add ? `Lecture par ${who} de ${t} (à vérifier)` : del ? `Lecture de ${t} retirée` : `Lecture de ${t}`,
        fields: add || del ? [] : changedLine(String(r.before?.text ?? ''), String(v.text ?? '')),
      }
    }
    case 'highlights': {
      const who = n.person(v.person_id)
      const where = `« ${reasonLabel(String(v.reason))} »`
      if (del) return { kind: 'edit', title: `${who}, ${where} : l’application décide de nouveau seule`, fields: [] }
      if (v.hidden) return { kind: 'remove', title: `${who} ne sera plus dans ${where}`, fields: [] }
      const before = r.before && !r.before.hidden ? String(r.before.text ?? '') : ''
      const text = String(v.text ?? '')
      return {
        kind: before ? 'edit' : 'add',
        title: before ? `${who}, dans ${where}` : `${who} sera dans ${where}`,
        fields: text && text !== before ? [{ label: 'Pourquoi', before, after: text }] : [],
      }
    }
    case 'residences': {
      const who = n.person(v.person_id)
      const where = [v.address, v.place].filter(Boolean).join(', ')
      const title = add ? `Lieu de vie de ${who} : ${where}${v.date ? ` (${v.date})` : ''}` : del ? `Lieu de vie retiré : ${who}, ${where}` : `Lieu de vie de ${who}`
      return { kind, title, fields: add || del ? [] : fieldsOf(r, n, ['person_id']) }
    }
    case 'personal_notes': {
      const who = n.person(v.person_id)
      const [before, after] = [String(r.before?.text ?? ''), String(r.after?.text ?? '')]
      return { kind, title: del ? `Notes personnelles effacées : ${who}` : `Notes personnelles sur ${who}`, fields: del ? [] : [{ label: 'Texte', before, after }] }
    }
    default:
      return { kind, title: `${add ? 'Ajout' : del ? 'Suppression' : 'Modification'} (${r.tbl})`, fields: del ? [] : fieldsOf(r, n) }
  }
}

/** Au-delà, l'aperçu est regroupé par genre de changement (une mise à jour peut en avoir des centaines). */
export const GROUP_FROM = 13

export interface ChangeGroup {
  key: string
  kind: ChangeLine['kind']
  /** « 79 nouvelles personnes », « 24 fiches modifiées » */
  title: string
  lines: ChangeLine[]
}

const GROUP_TEXT: Record<string, Partial<Record<ChangeLine['kind'], [string, string]>>> = {
  persons: { add: ['nouvelle personne', 'nouvelles personnes'], edit: ['fiche modifiée', 'fiches modifiées'], remove: ['personne supprimée', 'personnes supprimées'] },
  parent_links: { add: ['nouveau lien de parenté', 'nouveaux liens de parenté'], remove: ['lien de parenté retiré', 'liens de parenté retirés'] },
  unions: { add: ['nouvelle union', 'nouvelles unions'], edit: ['union modifiée', 'unions modifiées'], remove: ['union retirée', 'unions retirées'] },
  documents: { add: ['nouveau document', 'nouveaux documents'], edit: ['document modifié', 'documents modifiés'], remove: ['document supprimé', 'documents supprimés'] },
  document_persons: { add: ['document rattaché à une personne', 'documents rattachés à des personnes'], remove: ['document détaché d’une personne', 'documents détachés de personnes'] },
  sources: { add: ['nouvelle source', 'nouvelles sources'], edit: ['source modifiée', 'sources modifiées'], remove: ['source supprimée', 'sources supprimées'] },
  citations: { add: ['source citée sur une fiche', 'sources citées sur les fiches'], edit: ['citation modifiée', 'citations modifiées'], remove: ['citation retirée', 'citations retirées'] },
  highlights: { add: ['personne remarquable', 'personnes remarquables'], edit: ['personne remarquable modifiée', 'personnes remarquables modifiées'], remove: ['personne remarquable retirée', 'personnes remarquables retirées'] },
  residences: { add: ['lieu de vie', 'lieux de vie'], edit: ['lieu de vie modifié', 'lieux de vie modifiés'], remove: ['lieu de vie retiré', 'lieux de vie retirés'] },
  personal_notes: { add: ['note personnelle', 'notes personnelles'], edit: ['note personnelle modifiée', 'notes personnelles modifiées'], remove: ['note personnelle effacée', 'notes personnelles effacées'] },
  hypotheses: { add: ['nouvelle question à résoudre', 'nouvelles questions à résoudre'], edit: ['question modifiée', 'questions modifiées'], remove: ['question supprimée', 'questions supprimées'] },
  hypothesis_candidates: { add: ['nouvelle piste', 'nouvelles pistes'], edit: ['piste modifiée', 'pistes modifiées'], remove: ['piste retirée', 'pistes retirées'] },
  dismissed_leads: { edit: ['piste écartée ou reprise', 'pistes écartées ou reprises'] },
  document_readings: { add: ['lecture d’acte', 'lectures d’actes'], edit: ['lecture d’acte modifiée', 'lectures d’actes modifiées'], remove: ['lecture d’acte retirée', 'lectures d’actes retirées'] },
}
const OTHER_TEXT: Record<ChangeLine['kind'], [string, string]> = {
  add: ['autre ajout', 'autres ajouts'],
  edit: ['autre modification', 'autres modifications'],
  remove: ['autre suppression', 'autres suppressions'],
}
const KIND_ORDER = { remove: 0, edit: 1, add: 2 } as const

/** Regroupe un long aperçu : d'abord ce qui est supprimé ou modifié, puis les ajouts. */
export function groupLines(lines: ChangeLine[]): ChangeGroup[] {
  const tables = Object.keys(GROUP_TEXT)
  const groups = new Map<string, { kind: ChangeLine['kind']; text: [string, string]; order: number; lines: ChangeLine[] }>()
  for (const l of lines) {
    const text = GROUP_TEXT[l.tbl]?.[l.kind]
    const key = `${l.kind}:${text ? l.tbl : 'autre'}`
    const group = groups.get(key)
    if (group) group.lines.push(l)
    else groups.set(key, { kind: l.kind, text: text ?? OTHER_TEXT[l.kind], order: KIND_ORDER[l.kind] * 100 + (text ? tables.indexOf(l.tbl) : 99), lines: [l] })
  }
  return [...groups]
    .sort(([, a], [, b]) => a.order - b.order)
    .map(([key, g]) => ({ key, kind: g.kind, title: `${g.lines.length} ${g.text[g.lines.length > 1 ? 1 : 0]}`, lines: g.lines }))
}

/** « aujourd'hui à 14 h 05 », « hier à 9 h 30 », « le 3 mars 2026 à 18 h 00 » */
export function formatWhen(iso: string, now = new Date()): string {
  const d = new Date(iso)
  const time = `${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(now) - day(d)) / 86_400_000)
  if (diff === 0) return `aujourd’hui à ${time}`
  if (diff === 1) return `hier à ${time}`
  return `le ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })} à ${time}`
}
