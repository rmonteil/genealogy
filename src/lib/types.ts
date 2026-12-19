export type Sex = 'F' | 'M' | 'U'
export type Role = 'owner' | 'editor' | 'viewer'
export type DocumentKind = 'photo' | 'acte' | 'texte' | 'autre'
export type UnionKind = 'mariage' | 'pacs' | 'union' | 'autre'

export interface Tree {
  id: string
  name: string
  created_by: string
  root_person_id: string | null
  created_at: string
}

export interface TreeMember {
  tree_id: string
  user_id: string
  role: Role
  email: string | null
}

export interface TreeInvitation {
  id: string
  tree_id: string
  email: string
  role: Exclude<Role, 'owner'>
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
  role: Role
  persons: Person[]
  parentLinks: ParentLink[]
  unions: Union[]
  documents: DocumentRow[]
  documentPersons: DocumentPerson[]
}
