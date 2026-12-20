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

/** Tout le contenu d'un arbre, chargé en une fois (les arbres familiaux restent petits). */
export interface TreeData {
  tree: Tree
  persons: Person[]
  parentLinks: ParentLink[]
  unions: Union[]
  documents: DocumentRow[]
  documentPersons: DocumentPerson[]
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

export interface Workspace {
  finds: Find[]
  hypotheses: Hypothesis[]
  candidates: Candidate[]
}
