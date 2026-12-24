// Accès aux données : tout passe par le cœur Rust de l'application (src-tauri), qui garde
// la base SQLite et les fichiers dans le dossier de données de l'ordinateur.
import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import type {
  Candidate,
  Citation,
  DocumentKind,
  DocumentRow,
  Find,
  Hypothesis,
  PersonInput,
  Person,
  PlannedSource,
  Source,
  SourcesData,
  Tree,
  TreeData,
  UnionKind,
  Workspace,
} from './types'
import type { BranchFormat, BranchOptions, BranchSummary } from './branch'
import type { ChangeSummary, RowChange } from './changes'
import type { InseeAccount, InseeDeath, InseeQuery } from './insee'
import { isSite, siteCall, siteFileUrl } from './site'

export { isSite } from './site'

/** Vrai quand l'interface tourne dans l'application de bureau (et non dans un simple navigateur). */
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** Vrai sur téléphone ou tablette (Android, iOS) : pas de mises à jour intégrées ni de dossier de données à ouvrir. */
export const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad/i.test(navigator.userAgent)

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  // site familial : mêmes réponses, tirées des données exportées (lecture seule)
  if (isSite) return siteCall<T>(cmd, args)
  try {
    return await invoke<T>(cmd, args)
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : (e as Error)?.message ?? String(e))
  }
}

// ---------- Arbres ----------
export function listTrees(): Promise<Array<Tree & { person_count: number }>> {
  return call('list_trees')
}

export function createTree(name: string): Promise<Tree> {
  return call('create_tree', { name })
}

export function renameTree(id: string, name: string): Promise<void> {
  return call('rename_tree', { id, name })
}

export function setRootPerson(treeId: string, personId: string | null): Promise<void> {
  return call('set_root_person', { tree_id: treeId, person_id: personId })
}

export function deleteTree(id: string): Promise<void> {
  return call('delete_tree', { id })
}

export function loadTree(treeId: string): Promise<TreeData> {
  return call('load_tree', { tree_id: treeId })
}

// ---------- Personnes et liens ----------
export function createPerson(treeId: string, input: PersonInput): Promise<Person> {
  return call('create_person', { tree_id: treeId, input })
}

export function updatePerson(id: string, input: Partial<PersonInput>): Promise<void> {
  return call('update_person', { id, values: input })
}

export function deletePerson(id: string): Promise<void> {
  return call('delete_person', { id })
}

export function addParentLink(treeId: string, parentId: string, childId: string): Promise<void> {
  return call('add_parent_link', { tree_id: treeId, parent_id: parentId, child_id: childId })
}

export function removeParentLink(parentId: string, childId: string): Promise<void> {
  return call('remove_parent_link', { parent_id: parentId, child_id: childId })
}

export async function addUnion(treeId: string, a: string, b: string, kind: UnionKind = 'mariage', date = '', place = '') {
  await call('add_union', { tree_id: treeId, person1_id: a, person2_id: b, kind, date, place })
}

export function updateUnion(id: string, values: { kind?: UnionKind; date?: string; place?: string; ended?: boolean }): Promise<void> {
  return call('update_union', { id, values })
}

export function removeUnion(id: string): Promise<void> {
  return call('remove_union', { id })
}

/** Notes personnelles sur quelqu'un. Réservé à la fiche : elles ne doivent sortir que par la sauvegarde complète. */
export function loadPersonalNote(personId: string): Promise<string> {
  return call('personal_note', { person_id: personId })
}

// ---------- Documents ----------
export const MAX_FILE_MB = 200

export function guessKind(file: File): DocumentKind {
  if (file.type.startsWith('image/')) return 'photo'
  if (file.type.startsWith('text/') || /\.(txt|md|docx?|odt|rtf)$/i.test(file.name)) return 'texte'
  if (file.type === 'application/pdf') return 'acte'
  return 'autre'
}

export async function uploadDocument(
  treeId: string,
  file: File,
  meta: { title: string; kind: DocumentKind; description?: string; doc_date?: string },
  personIds: string[],
): Promise<DocumentRow> {
  const info = {
    tree_id: treeId,
    file_name: file.name,
    mime_type: file.type,
    title: meta.title,
    kind: meta.kind,
    description: meta.description ?? '',
    doc_date: meta.doc_date ?? '',
    person_ids: personIds,
  }
  // le fichier part tel quel (sans conversion), ses informations dans un en-tête
  const bytes = new Uint8Array(await file.arrayBuffer())
  try {
    return await invoke<DocumentRow>('add_document', bytes, { headers: { 'x-meta': encodeURIComponent(JSON.stringify(info)) } })
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : (e as Error)?.message ?? String(e))
  }
}

export function updateDocument(id: string, values: Partial<Pick<DocumentRow, 'title' | 'kind' | 'description' | 'doc_date'>>): Promise<void> {
  return call('update_document', { id, values })
}

export function deleteDocument(doc: DocumentRow): Promise<void> {
  return call('delete_document', { id: doc.id })
}

export function linkDocument(treeId: string, documentId: string, personId: string): Promise<void> {
  return call('link_document', { tree_id: treeId, document_id: documentId, person_id: personId })
}

export function unlinkDocument(documentId: string, personId: string): Promise<void> {
  return call('unlink_document', { document_id: documentId, person_id: personId })
}

/** Adresse locale d'un fichier de document, servie par l'application (doc://…). */
export function documentUrl(storagePath: string): string {
  if (isSite) return siteFileUrl(storagePath)
  return isDesktop ? convertFileSrc(storagePath, 'doc') : ''
}

/** Taille des vignettes (plus grand côté, en pixels), voir src-tauri/src/thumbs.rs. */
export type ThumbSize = 320 | 640

/** Petite version d'une photo ou d'un acte, pour les listes et les portraits (site familial : l'image entière). */
export function thumbnailUrl(storagePath: string, size: ThumbSize): string {
  const url = documentUrl(storagePath)
  return url && !isSite ? `${url}?mini=${size}` : url
}

/** Site familial : ouvre une adresse dans un nouvel onglet du navigateur. */
function openInBrowser(url: string): Promise<void> {
  window.open(url, '_blank', 'noopener')
  return Promise.resolve()
}

/** Ouvre le document avec le logiciel habituel de l'ordinateur (site familial : dans un nouvel onglet). */
export function openDocument(doc: DocumentRow): Promise<void> {
  if (isSite) return openInBrowser(documentUrl(doc.storage_path))
  return call('open_document', { id: doc.id })
}

/** Ouvre la page Wikipédia d'une personne connue dans le navigateur de l'ordinateur. */
export function openWikipedia(url: string): Promise<void> {
  if (isSite) return /^https:\/\/([a-z-]+\.)?wikipedia\.org\//.test(url) ? openInBrowser(url) : Promise.reject(new Error('Adresse Wikipédia invalide.'))
  return call('open_wikipedia', { url })
}

/** Demande où enregistrer une copie du document, puis l'y copie. Renvoie false si on a annulé. */
export async function saveDocumentCopy(doc: DocumentRow): Promise<boolean> {
  if (isSite) {
    // site familial : téléchargement par le navigateur
    const a = document.createElement('a')
    a.href = documentUrl(doc.storage_path)
    a.download = `${safeFileName(doc.title || 'document')}.${doc.storage_path.split('.').pop() ?? ''}`
    a.click()
    return false
  }
  const ext = doc.storage_path.split('.').pop() ?? ''
  const dest = await save({ defaultPath: `${safeFileName(doc.title || 'document')}.${ext}` })
  if (!dest) return false
  await call('save_document_copy', { id: doc.id, dest })
  return true
}

// ---------- Sauvegarde, export et import ----------
export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'arbre'
}

const today = () => new Date().toISOString().slice(0, 10)

/** Sauvegarde complète (données + documents) dans une archive .zip. Renvoie false si on a annulé. */
export async function exportArchive(tree: Tree): Promise<boolean> {
  const dest = await save({
    title: 'Enregistrer la sauvegarde',
    defaultPath: `${safeFileName(tree.name)} - sauvegarde ${today()}.zip`,
    filters: [{ name: 'Sauvegarde (zip)', extensions: ['zip'] }],
  })
  if (!dest) return false
  await call('export_archive', { tree_id: tree.id, dest })
  return true
}

/** Export GEDCOM (format commun aux logiciels de généalogie, sans les documents). */
export async function exportGedcom(tree: Tree): Promise<boolean> {
  const dest = await save({
    title: 'Exporter au format GEDCOM',
    defaultPath: `${safeFileName(tree.name)}.ged`,
    filters: [{ name: 'GEDCOM', extensions: ['ged'] }],
  })
  if (!dest) return false
  await call('export_gedcom', { tree_id: tree.id, dest })
  return true
}

export interface SiteOptions {
  /** Ce que le site montre des personnes vivantes (par défaut : leur nom seulement). */
  living: import('./site').LivingMode
  /** Joindre les photos et documents. */
  include_documents: boolean
}

export interface SiteResult {
  persons: number
  hidden: number
  documents: number
}

/** Site familial en lecture seule (.zip à décompresser, puis ouvrir index.html). Renvoie null si on a annulé. */
export async function exportSite(tree: Tree, options: SiteOptions): Promise<SiteResult | null> {
  const dest = await save({
    title: 'Enregistrer le site familial',
    defaultPath: `${safeFileName(tree.name)} - site familial ${today()}.zip`,
    filters: [{ name: 'Site familial (zip)', extensions: ['zip'] }],
  })
  if (!dest) return null
  return call('export_site', { tree_id: tree.id, dest, options })
}

const branchFileName = (name: string, format: BranchFormat) =>
  `${safeFileName(name)}${format === 'site' ? ' - site familial' : ''} ${today()}.${format === 'gedcom' ? 'ged' : 'zip'}`

/** Ce que contiendra une branche, sans rien écrire. */
export function previewBranch(treeId: string, options: BranchOptions): Promise<BranchSummary> {
  return call('preview_branch', { tree_id: treeId, options })
}

/** Enregistre une branche à l'endroit choisi ; renvoie ce chemin, ou null si on a annulé. */
export async function exportBranch(treeId: string, name: string, options: BranchOptions): Promise<string | null> {
  const ext = options.format === 'gedcom' ? 'ged' : 'zip'
  const dest = await save({
    title: 'Enregistrer la branche',
    defaultPath: branchFileName(name, options.format),
    filters: [{ name: ext === 'ged' ? 'GEDCOM' : 'Branche de l’arbre (zip)', extensions: [ext] }],
  })
  if (!dest) return null
  await call('export_branch', { tree_id: treeId, dest, options })
  return dest
}

/** Sur téléphone : prépare la branche et ouvre le menu « Partager ». */
export async function shareBranch(treeId: string, name: string, options: BranchOptions): Promise<void> {
  await call('share_branch', { tree_id: treeId, file_name: branchFileName(name, options.format), options })
}

/** Montre un fichier enregistré dans le gestionnaire de fichiers de l'ordinateur. */
export function showInFolder(path: string): Promise<void> {
  return call('show_in_folder', { path })
}

/** Importe une sauvegarde .zip ou un fichier GEDCOM dans un nouvel arbre. Renvoie null si on a annulé. */
export async function importFile(): Promise<Tree | null> {
  const path = await open({
    title: 'Choisir une sauvegarde ou un fichier GEDCOM',
    multiple: false,
    directory: false,
    filters: [{ name: 'Sauvegarde ou GEDCOM', extensions: ['zip', 'ged', 'gedcom'] }],
  })
  if (!path) return null
  return call('import_file', { path })
}

/** Bilan d'une mise à jour d'un arbre depuis une sauvegarde (src-tauri/src/update.rs). */
export interface UpdateSummary {
  persons: number
  matched: number
  completed: number
  added: number
  links: number
  unions: number
  documents: number
  sources: number
  citations: number
  readings: number
  highlights: number
  /** personnes dont les notes personnelles sont complétées */
  personal_notes: number
  /** pistes à vérifier */
  leads: number
  differences: { person: string; field: string; here: string; backup: string }[]
  replaced: boolean
  /** personnes ajoutées qui sont peut-être déjà dans l'arbre sous un autre nom */
  uncertain: { id: string; name: string; other_id: string; other_name: string }[]
  /** copies de trop parmi les documents de l'arbre */
  duplicate_documents: number
  skipped_links: string[]
}

/** Choisit la sauvegarde (.zip) ou le GEDCOM à faire entrer dans l'arbre ; null si on a annulé. */
export async function pickUpdateFile(): Promise<string | null> {
  const path = await open({
    title: 'Choisir la sauvegarde qui contient les nouveautés',
    multiple: false,
    directory: false,
    filters: [{ name: 'Sauvegarde ou GEDCOM', extensions: ['zip', 'ged', 'gedcom'] }],
  })
  return path ?? null
}

/** Aperçu de la mise à jour, sans rien changer. */
export function previewUpdateFromFile(treeId: string, path: string, replace: boolean): Promise<{ summary: UpdateSummary; rows: RowChange[] }> {
  return call('preview_update_from_file', { tree_id: treeId, path, replace })
}

/** Fait entrer la sauvegarde dans l'arbre (entrée d'historique annulable). */
export function updateFromFile(treeId: string, path: string, replace: boolean): Promise<{ summary: UpdateSummary; change: ChangeSummary | null }> {
  return call('update_from_file', { tree_id: treeId, path, replace })
}

/** Sur téléphone : nouvelle version publiée avec son APK, ou null si l'application est à jour. */
export function checkApkUpdate(): Promise<{ version: string; url: string } | null> {
  return call('check_apk_update')
}

/** Ouvre l'APK de la nouvelle version dans le navigateur du téléphone, qui le télécharge. */
export function openApkUpdate(url: string): Promise<void> {
  return call('open_apk_update', { url })
}

export function appInfo(): Promise<{ data_dir: string; version: string }> {
  return call('app_info')
}

export function openDataFolder(): Promise<void> {
  return call('open_data_folder')
}

// ---------- Espace de travail : trouvailles et hypothèses ----------
type FindInput = Partial<Pick<Find, 'kind' | 'title' | 'content' | 'url' | 'source' | 'document_id' | 'hypothesis_id'>>
type HypothesisInput = Partial<Pick<Hypothesis, 'title' | 'notes' | 'person_id' | 'relation'>>
type CandidateInput = Partial<Omit<Candidate, 'id' | 'tree_id' | 'hypothesis_id' | 'created_at'>>

export function loadWorkspace(treeId: string): Promise<Workspace> {
  return call('load_workspace', { tree_id: treeId })
}

export function createFind(treeId: string, input: FindInput): Promise<Find> {
  return call('create_find', { tree_id: treeId, input })
}

export function updateFind(id: string, values: Omit<FindInput, 'kind' | 'document_id'>): Promise<void> {
  return call('update_find', { id, values })
}

/** Supprime la trouvaille (et son document s'il ne sert nulle part ailleurs). */
export function deleteFind(id: string): Promise<void> {
  return call('delete_find', { id })
}

/** Range la trouvaille sur la fiche d'une personne et la retire de l'espace de travail. */
export function attachFind(id: string, personId: string): Promise<void> {
  return call('attach_find', { id, person_id: personId })
}

export function createHypothesis(treeId: string, input: HypothesisInput): Promise<Hypothesis> {
  return call('create_hypothesis', { tree_id: treeId, input })
}

export function updateHypothesis(id: string, values: HypothesisInput & { status?: Hypothesis['status'] }): Promise<void> {
  return call('update_hypothesis', { id, values })
}

export function deleteHypothesis(id: string): Promise<void> {
  return call('delete_hypothesis', { id })
}

export function addCandidate(hypothesisId: string, input: CandidateInput): Promise<Candidate> {
  return call('add_candidate', { hypothesis_id: hypothesisId, input })
}

export function updateCandidate(id: string, values: CandidateInput): Promise<void> {
  return call('update_candidate', { id, values })
}

export function deleteCandidate(id: string): Promise<void> {
  return call('delete_candidate', { id })
}

/**
 * Valide l'hypothèse avec cette piste : la personne entre dans l'arbre. Renvoie son identifiant.
 * `otherParent` : pour un enfant, son autre parent, relié en même temps.
 */
export function validateHypothesis(id: string, candidateId: string, otherParent: string | null = null): Promise<string> {
  return call('validate_hypothesis', { id, candidate_id: candidateId, other_parent: otherParent })
}

/** Écarte une piste en gardant la raison. */
export function dismissLead(candidateId: string, reason: string): Promise<void> {
  return call('dismiss_lead', { id: candidateId, reason })
}

/** Reprend une piste écartée. */
export function restoreLead(candidateId: string): Promise<void> {
  return call('restore_lead', { id: candidateId })
}

/** Ouvre un lien dans le navigateur de l'ordinateur. */
export function openLink(url: string): Promise<void> {
  if (isSite) return /^https?:\/\//.test(url) ? openInBrowser(url) : Promise.reject(new Error('Adresse invalide.'))
  return call('open_link', { url })
}

// ---------- Bases en ligne ----------
/** Fichier des décès de l'INSEE (matchID) : rien n'est écrit dans l'arbre. */
export function searchInseeDeaths(query: InseeQuery): Promise<InseeDeath[]> {
  return call('search_insee_deaths', { query })
}

/** Inscription facultative (quand la limite sans inscription est atteinte). */
export function inseeRequestCode(email: string): Promise<string> {
  return call('insee_request_code', { email })
}

export function inseeConfirmCode(email: string, code: string): Promise<InseeAccount> {
  return call('insee_confirm_code', { email, code })
}

export function inseeAccount(): Promise<InseeAccount | null> {
  return call('insee_account')
}

export function inseeForgetAccount(): Promise<void> {
  return call('insee_forget_account')
}

// ---------- Carte des lieux ----------
export interface Place {
  name: string
  status: 'trouve' | 'introuvable' | 'manuel'
  lat: number | null
  lon: number | null
  label: string
  /** vide : le lieu lui-même ; sinon, position moins sûre (src/lib/geocode.ts) */
  precision: PlacePrecision
  /** version de la recherche automatique ; 0 : version 0.8.0 ou plus ancienne */
  method: number
}
/** « commune » : hameau introuvable, placé sur sa commune ; « a-verifier » : nom ou région un peu différents */
export type PlacePrecision = '' | 'commune' | 'a-verifier'
export interface PlaceSuggestion {
  lat: number
  lon: number
  label: string
}

/** Positions déjà connues (gardées sur l'ordinateur) parmi ces lieux. */
export function listPlaces(names: string[]): Promise<Place[]> {
  return call('list_places', { names })
}

/** Un résultat de recherche, avec de quoi vérifier que c'est le bon lieu. */
export interface PlaceHit extends PlaceSuggestion {
  name: string
  category: string
  kind: string
  /** code du pays (« it ») */
  country: string
}

/** Cherche sur Internet (une recherche par seconde au plus) ; `countries` : « it », « fr,lu », vide pour le monde. */
export function searchPlace(query: string, countries = ''): Promise<PlaceHit[]> {
  return call('search_place', { query, countries })
}

/** Garde le résultat de la recherche automatique (`null` : introuvable). */
export function saveFoundPlace(name: string, found: PlaceSuggestion | null, precision: PlacePrecision, method: number): Promise<Place> {
  return call('save_found_place', { name, found: found && { lat: found.lat, lon: found.lon, label: found.label }, precision, method })
}

export function setPlace(name: string, s: PlaceSuggestion): Promise<Place> {
  return call('set_place', { name, lat: s.lat, lon: s.lon, label: s.label })
}

export function forgetPlace(name: string): Promise<void> {
  return call('forget_place', { name })
}

/** Adresse des tuiles de carte, servies (et gardées en cache) par l'application. */
export function tileUrlTemplate(): string {
  // site familial : directement depuis OpenStreetMap France (avec Internet ; sinon le fond simplifié reste)
  if (isSite) return 'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png'
  return isDesktop ? convertFileSrc('', 'tuile') + '{z}/{x}/{y}.png' : ''
}

// ---------- Aide à la lecture (Claude Code installé sur l'ordinateur) ----------
export interface ClaudeInfo {
  path: string
  version: string
}

let claudeCheck: Promise<ClaudeInfo | null> | null = null
/** Claude Code est-il installé ? (vérifié une fois par lancement de l'application) */
export function claudeStatus(): Promise<ClaudeInfo | null> {
  if (!isDesktop) return Promise.resolve(null)
  claudeCheck ??= call<ClaudeInfo | null>('claude_status').catch(() => null)
  return claudeCheck
}

/** Lecture d'un acte faite par un outil d'IA, gardée avec le document. */
export interface DocumentReading {
  id: string
  tree_id: string
  document_id: string
  tool: string
  text: string
  status: 'a-verifier' | 'verifiee'
  created_at: string
  /** place de chaque ligne sur l'image (voir `parseLayout`), vide ou absente si inconnue */
  layout?: string
}

/** Partie d'une image, en fractions : gauche, haut, largeur, hauteur. */
export type Zone = [number, number, number, number]

/**
 * Fait lire un acte par Claude Code (abonnement de la personne) ; la lecture est gardée.
 * `zone` : seulement cette partie de l'image.
 */
export function readDocumentWithClaude(id: string, zone?: Zone): Promise<DocumentReading> {
  return call('read_document_with_claude', { id, zone: zone ?? null })
}

/** Traduit en français un texte déjà transcrit, sans revoir l'image. Rien n'est enregistré : à l'appelant de le faire. */
export function translateWithClaude(title: string, text: string): Promise<string> {
  return call('translate_with_claude', { title, text })
}

/** Corrige le texte d'une lecture (`before` : le texte affiché). `label` va dans l'historique. */
export function correctReading(id: string, before: string, text: string, layout: string, label: string): Promise<void> {
  return call('correct_reading', { id, before, text, layout, label })
}

/** Lectures déjà faites pour ce document, la plus récente d'abord. */
export function listDocumentReadings(documentId: string): Promise<DocumentReading[]> {
  return isDesktop || isSite ? call('list_document_readings', { document_id: documentId }) : Promise.resolve([])
}

export function setReadingStatus(id: string, status: DocumentReading['status']): Promise<void> {
  return call('set_reading_status', { id, status })
}

// ---------- Fusion de deux fiches ----------
type MergeValues = Record<string, string | boolean>

export function previewMergePersons(keep: string, drop: string, values: MergeValues): Promise<RowChange[]> {
  return call('preview_merge_persons', { keep, drop, values })
}

export function mergePersons(keep: string, drop: string, values: MergeValues): Promise<void> {
  return call('merge_persons', { keep, drop, values })
}

// ---------- Documents en double ----------
/** Un document présent plusieurs fois : même fichier, même titre. */
export interface DuplicateDocument {
  title: string
  keep: string
  extra: string[]
}

export function duplicateDocuments(treeId: string): Promise<DuplicateDocument[]> {
  return isDesktop ? call('duplicate_documents', { tree_id: treeId }) : Promise.resolve([])
}

export function previewMergeDocuments(treeId: string): Promise<RowChange[]> {
  return call('preview_merge_documents', { tree_id: treeId })
}

export function mergeDocuments(treeId: string): Promise<number> {
  return call('merge_documents', { tree_id: treeId })
}

// ---------- Sources structurées ----------
export type SourceOp =
  | { op: 'create_source'; source: Partial<Source> & { title: string } }
  | { op: 'update_source'; id: string; values: Partial<Omit<Source, 'id' | 'tree_id' | 'created_at' | 'updated_at'>> }
  | { op: 'delete_source'; id: string }
  | { op: 'create_citation'; citation: Partial<Citation> & { source_id: string; person_id: string } }
  | { op: 'update_citation'; id: string; values: Partial<Pick<Citation, 'source_id' | 'document_id' | 'event' | 'page' | 'quality' | 'extract' | 'ai_reading'>> }
  | { op: 'delete_citation'; id: string }

export function loadSources(treeId: string): Promise<SourcesData> {
  return call('load_sources', { tree_id: treeId })
}

export function previewSourceOps(treeId: string, ops: SourceOp[]): Promise<RowChange[]> {
  return call('preview_source_ops', { tree_id: treeId, ops })
}

export function applySourceOps(treeId: string, label: string, ops: SourceOp[]): Promise<Array<string | null>> {
  return call('apply_source_ops', { tree_id: treeId, label, ops })
}

/** Sources repérées dans les notes et les actes (rien n'est écrit). */
export function planSourceImport(treeId: string): Promise<{ sources: PlannedSource[] }> {
  return call('plan_source_import', { tree_id: treeId })
}

export function previewSourceImport(plan: { sources: PlannedSource[] }): Promise<RowChange[]> {
  return call('preview_source_import', { plan })
}

export function applySourceImport(plan: { sources: PlannedSource[] }): Promise<void> {
  return call('apply_source_import', { plan })
}
