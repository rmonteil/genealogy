export type Sex = 'F' | 'M' | 'U'
export type DocumentKind = 'photo' | 'acte' | 'texte' | 'autre'
export type UnionKind = 'mariage' | 'pacs' | 'union' | 'autre'

export interface Tree {
  id: string
  name: string
  root_person_id: string | null
  created_at: string
}

export interface Person {
  id: string
  tree_id: string
  first_names: string
  last_name: string
  birth_name: string
  sex: Sex
  birth_date: string
  birth_place: string
  death_date: string
  death_place: string
  is_deceased: boolean
  occupation: string
  notes: string
  photo_document_id: string | null
  /** page Wikipédia d'une personne connue ('' sinon) */
  wikipedia_url: string
}

export type PersonInput = Omit<Person, 'id' | 'tree_id'>

export interface ParentLink {
  tree_id: string
  parent_id: string
  child_id: string
}

export interface Union {
  id: string
  tree_id: string
  person1_id: string
  person2_id: string
  kind: UnionKind
  date: string
  place: string
  ended: boolean
}

export interface DocumentRow {
  id: string
  tree_id: string
  title: string
  kind: DocumentKind
  description: string
  doc_date: string
  storage_path: string
  mime_type: string
  size_bytes: number
  created_at: string
}

export interface DocumentPerson {
  tree_id: string
  document_id: string
  person_id: string
}

/** Décision prise à la main sur une personne remarquable (voir src/lib/highlights.ts). */
export interface Highlight {
  tree_id: string
  person_id: string
  /** `combat`, `charge`, `metier`… ; une raison inconnue vient d'une version plus récente */
  reason: string
  /** ne pas montrer cette personne pour cette raison, même si l'application la repère */
  hidden: boolean
  /** la phrase affichée ; vide : celle trouvée dans la fiche */
  text: string
}

/** Un endroit où une personne a habité (src-tauri/src/residences.rs). */
export interface Residence {
  id: string
  tree_id: string
  person_id: string
  /** commune, écrite comme les autres lieux */
  place: string
  /** rue et numéro ; vide si on ne connaît que la commune */
  address: string
  /** « 1911 », « de 1904 à 1910 » */
  date: string
  /** source citée sur la fiche de la même personne ; introuvable = sans source */
  citation_id: string | null
}

/** Tout le contenu d'un arbre, chargé en une fois (les arbres familiaux restent petits). */
export interface TreeData {
  tree: Tree
  persons: Person[]
  parentLinks: ParentLink[]
  unions: Union[]
  documents: DocumentRow[]
  documentPersons: DocumentPerson[]
  /** choix faits à la main ; absents des sites familiaux déjà envoyés */
  highlights?: Highlight[]
  /** lieux de vie ; absents des sites familiaux déjà envoyés */
  residences?: Residence[]
}

// ---------- Espace de travail ----------
export type FindKind = 'note' | 'lien' | 'document'
export type Relation = 'pere' | 'mere' | 'conjoint' | 'enfant' | 'autre'
export type HypothesisStatus = 'ouverte' | 'validee' | 'abandonnee'

/** Trouvaille pas encore classée : une note, un lien ou un document. */
export interface Find {
  id: string
  tree_id: string
  kind: FindKind
  title: string
  content: string
  url: string
  source: string
  document_id: string | null
  hypothesis_id: string | null
  created_at: string
  updated_at: string
}

/** Une question ouverte : « qui est le père de Jean ? » */
export interface Hypothesis {
  id: string
  tree_id: string
  title: string
  notes: string
  person_id: string | null
  relation: Relation
  status: HypothesisStatus
  chosen_candidate_id: string | null
  created_at: string
  updated_at: string
}

/** Une piste pour une hypothèse : une personne de l'arbre, ou quelqu'un qui n'y est pas encore. */
export interface Candidate {
  id: string
  tree_id: string
  hypothesis_id: string
  person_id: string | null
  first_names: string
  last_name: string
  sex: Sex
  birth_date: string
  birth_place: string
  death_date: string
  death_place: string
  arguments: string
  created_at: string
}

/** Une piste écartée, et pourquoi : pour ne pas refaire la même recherche. */
export interface Dismissal {
  candidate_id: string
  tree_id: string
  reason: string
  created_at: string
}

export interface Workspace {
  finds: Find[]
  hypotheses: Hypothesis[]
  candidates: Candidate[]
  dismissals: Dismissal[]
}

// ---------- Sources structurées ----------
export type SourceKind = 'etat-civil' | 'paroisse' | 'recensement' | 'militaire' | 'notaire' | 'base' | 'livre' | 'temoignage' | 'autre'
export type CitationEvent = 'general' | 'naissance' | 'bapteme' | 'mariage' | 'deces' | 'inhumation' | 'recensement' | 'autre'
/** Qualité de la preuve, de la plus sûre à la plus fragile. */
export type EvidenceQuality = 'original' | 'copie' | 'indirect' | 'supposition'
/** Qui a lu l'acte : une personne (''), une IA pas encore relue, une IA relue sur l'image. */
export type AiReading = '' | 'a-verifier' | 'verifiee'

/** Une source décrite une fois : registre, recensement, base en ligne, témoignage… */
export interface Source {
  id: string
  tree_id: string
  title: string
  kind: SourceKind
  repository: string
  cote: string
  url: string
  notes: string
  created_at: string
  updated_at: string
}

/** Une source citée sur une fiche, avec la page et la qualité de la preuve. */
export interface Citation {
  id: string
  tree_id: string
  source_id: string
  person_id: string
  document_id: string | null
  event: CitationEvent
  page: string
  quality: EvidenceQuality
  extract: string
  created_at: string
  ai_reading: AiReading
}

export interface SourcesData {
  sources: Source[]
  citations: Citation[]
}

export interface PlannedSource {
  source: Source
  existing: boolean
  citations: Citation[]
}
