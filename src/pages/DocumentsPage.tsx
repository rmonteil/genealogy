import { useMemo, useState } from 'react'
import { Filters } from '../components/Choices'
import DocumentTabs from '../components/DocumentTabs'
import { DocumentGrid, kindPlurals, UploadDialog } from '../components/documents'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import { useTree } from '../lib/TreeContext'
import { perTree } from '../lib/perTree'
import type { DocumentKind, DocumentRow } from '../lib/types'

/** ce qu'on cherche dans un document, transcription comprise : préparé une fois, pas à chaque lettre tapée */
const wordsOf = perTree((d: DocumentRow) => `${d.title} ${d.description} ${d.doc_date}`.toLowerCase())

export default function DocumentsPage() {
  const { data, canEdit } = useTree()
  const [kind, setKind] = useState<DocumentKind | 'tous'>('tous')
  const [q, setQ] = useState('')
  const [uploading, setUploading] = useState(false)

  const docs = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return data.documents.filter(
      (d) =>
        (kind === 'tous' || d.kind === kind) &&
        (!needle || wordsOf(d).includes(needle)),
    )
  }, [data.documents, kind, q])

  const filters = [
    { value: 'tous' as const, label: 'Tous', count: data.documents.length },
    ...(Object.keys(kindPlurals) as DocumentKind[])
      .map((k) => ({ value: k, label: kindPlurals[k], count: data.documents.filter((d) => d.kind === k).length }))
      .filter((f) => f.count > 0 || f.value === kind),
  ]

  return (
    <>
      <TopAppBar title="Documents">
        <label className="search-bar">
          <Icon name="search" />
          <input type="search" placeholder="Rechercher un document" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un document" enterKeyHint="search" />
        </label>
      </TopAppBar>
      <main className="page documents-page">
        <DocumentTabs value="documents" />
        {data.documents.length > 0 && <Filters label="Quels documents" options={filters} value={kind} onChange={setKind} />}
        <DocumentGrid documents={docs} emptyText={data.documents.length ? 'Aucun document ne correspond.' : 'Aucun document pour le moment.'} />
      </main>
      {canEdit && (
        <button className="fab" onClick={() => setUploading(true)}>
          <Icon name="add" />
          <span>Ajouter des documents</span>
        </button>
      )}
      {uploading && <UploadDialog personIds={[]} onClose={() => setUploading(false)} />}
    </>
  )
}
