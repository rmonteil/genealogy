import { supabase } from './supabase'
import type {
  DocumentKind,
  DocumentRow,
  PersonInput,
  Person,
  Role,
  Tree,
  TreeData,
  TreeInvitation,
  TreeMember,
  UnionKind,
} from './types'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data
}

// ---------- Arbres ----------
export async function listTrees(): Promise<Array<Tree & { role: Role; person_count: number }>> {
  const { data: auth } = await supabase.auth.getUser()
  const uid = auth.user?.id
  const trees = check(await supabase.from('trees').select('*, tree_members(role, user_id), persons(count)').order('created_at'))
  return (trees as Array<Tree & { tree_members: Array<{ role: Role; user_id: string }>; persons: Array<{ count: number }> }>).map(
    ({ tree_members, persons, ...t }) => ({
      ...t,
      role: tree_members.find((m) => m.user_id === uid)?.role ?? 'viewer',
      person_count: persons[0]?.count ?? 0,
    }),
  )
}

export async function createTree(name: string): Promise<Tree> {
  return check(await supabase.rpc('create_tree', { p_name: name })) as Tree
}

export async function renameTree(id: string, name: string) {
  check(await supabase.from('trees').update({ name }).eq('id', id))
}

export async function setRootPerson(treeId: string, personId: string) {
  check(await supabase.from('trees').update({ root_person_id: personId }).eq('id', treeId))
}

export async function deleteTree(id: string) {
  // supprime d'abord les fichiers du stockage
  const docs = check(await supabase.from('documents').select('storage_path').eq('tree_id', id)) as Array<{ storage_path: string }>
  if (docs.length) await supabase.storage.from('documents').remove(docs.map((d) => d.storage_path))
  check(await supabase.from('trees').delete().eq('id', id))
}

export async function acceptInvitations(): Promise<number> {
  const res = await supabase.rpc('accept_my_invitations')
  return res.error ? 0 : (res.data as number)
}

export async function loadTree(treeId: string): Promise<TreeData> {
  const { data: auth } = await supabase.auth.getUser()
  const [tree, member, persons, parentLinks, unions, documents, documentPersons] = await Promise.all([
    supabase.from('trees').select('*').eq('id', treeId).single(),
    supabase.from('tree_members').select('role').eq('tree_id', treeId).eq('user_id', auth.user?.id ?? '').maybeSingle(),
    supabase.from('persons').select('*').eq('tree_id', treeId),
    supabase.from('parent_links').select('*').eq('tree_id', treeId),
    supabase.from('unions').select('*').eq('tree_id', treeId),
    supabase.from('documents').select('*').eq('tree_id', treeId).order('created_at', { ascending: false }),
    supabase.from('document_persons').select('*').eq('tree_id', treeId),
  ])
  return {
    tree: check(tree),
    role: (check(member) as { role: Role } | null)?.role ?? 'viewer',
    persons: check(persons) ?? [],
    parentLinks: check(parentLinks) ?? [],
    unions: check(unions) ?? [],
    documents: check(documents) ?? [],
    documentPersons: check(documentPersons) ?? [],
  }
}

// ---------- Membres et invitations ----------
export async function listMembers(treeId: string) {
  const members = check(await supabase.from('tree_members').select('*').eq('tree_id', treeId)) as TreeMember[]
  const invitations = check(await supabase.from('tree_invitations').select('*').eq('tree_id', treeId)) as TreeInvitation[]
  return { members, invitations }
}

export async function inviteMember(treeId: string, email: string, role: 'editor' | 'viewer') {
  check(await supabase.from('tree_invitations').insert({ tree_id: treeId, email: email.trim().toLowerCase(), role }))
}

export async function cancelInvitation(id: string) {
  check(await supabase.from('tree_invitations').delete().eq('id', id))
}

export async function updateMemberRole(treeId: string, userId: string, role: 'editor' | 'viewer') {
  check(await supabase.from('tree_members').update({ role }).eq('tree_id', treeId).eq('user_id', userId))
}

export async function removeMember(treeId: string, userId: string) {
  check(await supabase.from('tree_members').delete().eq('tree_id', treeId).eq('user_id', userId))
}

// ---------- Personnes et liens ----------
export async function createPerson(treeId: string, input: PersonInput): Promise<Person> {
  return check(await supabase.from('persons').insert({ ...input, tree_id: treeId }).select().single()) as Person
}

export async function updatePerson(id: string, input: Partial<PersonInput>) {
  check(await supabase.from('persons').update(input).eq('id', id))
}

export async function deletePerson(id: string) {
  check(await supabase.from('persons').delete().eq('id', id))
}

export async function addParentLink(treeId: string, parentId: string, childId: string) {
  check(
    await supabase
      .from('parent_links')
      .upsert({ tree_id: treeId, parent_id: parentId, child_id: childId }, { onConflict: 'parent_id,child_id', ignoreDuplicates: true }),
  )
}

export async function removeParentLink(parentId: string, childId: string) {
  check(await supabase.from('parent_links').delete().eq('parent_id', parentId).eq('child_id', childId))
}

export async function addUnion(treeId: string, a: string, b: string, kind: UnionKind = 'mariage', date = '', place = '') {
  check(await supabase.from('unions').insert({ tree_id: treeId, person1_id: a, person2_id: b, kind, date, place }))
}

export async function updateUnion(id: string, values: { kind?: UnionKind; date?: string; place?: string; ended?: boolean }) {
  check(await supabase.from('unions').update(values).eq('id', id))
}

export async function removeUnion(id: string) {
  check(await supabase.from('unions').delete().eq('id', id))
}

// ---------- Documents ----------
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
  const ext = (file.name.match(/\.([a-z0-9]{1,8})$/i)?.[1] ?? 'bin').toLowerCase()
  const path = `${treeId}/${crypto.randomUUID()}.${ext}`
  const up = await supabase.storage.from('documents').upload(path, file, { contentType: file.type || undefined })
  if (up.error) throw new Error(up.error.message)
  try {
    const doc = check(
      await supabase
        .from('documents')
        .insert({
          tree_id: treeId,
          title: meta.title || file.name.replace(/\.[^.]+$/, ''),
          kind: meta.kind,
          description: meta.description ?? '',
          doc_date: meta.doc_date ?? '',
          storage_path: path,
          mime_type: file.type,
          size_bytes: file.size,
        })
        .select()
        .single(),
    ) as DocumentRow
    if (personIds.length) {
      check(
        await supabase
          .from('document_persons')
          .insert(personIds.map((person_id) => ({ tree_id: treeId, document_id: doc.id, person_id }))),
      )
    }
    return doc
  } catch (e) {
    await supabase.storage.from('documents').remove([path])
    throw e
  }
}

export async function updateDocument(id: string, values: Partial<Pick<DocumentRow, 'title' | 'kind' | 'description' | 'doc_date'>>) {
  check(await supabase.from('documents').update(values).eq('id', id))
}

export async function deleteDocument(doc: DocumentRow) {
  check(await supabase.from('documents').delete().eq('id', doc.id))
  await supabase.storage.from('documents').remove([doc.storage_path])
}

export async function linkDocument(treeId: string, documentId: string, personId: string) {
  check(
    await supabase
      .from('document_persons')
      .upsert({ tree_id: treeId, document_id: documentId, person_id: personId }, { ignoreDuplicates: true }),
  )
}

export async function unlinkDocument(documentId: string, personId: string) {
  check(await supabase.from('document_persons').delete().eq('document_id', documentId).eq('person_id', personId))
}

// URLs signées, mises en cache (valables 1 h, renouvelées après 50 min)
const urlCache = new Map<string, { url: string; expires: number }>()
export async function signedUrls(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now()
  const out: Record<string, string> = {}
  const missing: string[] = []
  for (const p of paths) {
    const c = urlCache.get(p)
    if (c && c.expires > now) out[p] = c.url
    else missing.push(p)
  }
  if (missing.length) {
    const res = await supabase.storage.from('documents').createSignedUrls(missing, 3600)
    if (res.error) throw new Error(res.error.message)
    for (const r of res.data) {
      if (r.signedUrl && r.path) {
        out[r.path] = r.signedUrl
        urlCache.set(r.path, { url: r.signedUrl, expires: now + 50 * 60 * 1000 })
      }
    }
  }
  return out
}
