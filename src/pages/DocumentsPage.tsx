import { useMemo, useState } from 'react'
import { DocumentGrid, kindLabels, UploadDialog } from '../components/documents'
import { useTree } from '../lib/TreeContext'
import type { DocumentKind } from '../lib/types'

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
        (!needle || `${d.title} ${d.description} ${d.doc_date}`.toLowerCase().includes(needle)),
    )
  }, [data.documents, kind, q])

  return (
    <div className="page">
      <div className="section-head">
        <h1>Tous les documents</h1>
        {canEdit && <button className="btn btn-primary" onClick={() => setUploading(true)}>➕ Ajouter des documents</button>}
      </div>
      <div className="filters">
        <div className="segmented">
          <button className={kind === 'tous' ? 'on' : ''} onClick={() => setKind('tous')}>Tous ({data.documents.length})</button>
          {(Object.keys(kindLabels) as DocumentKind[]).map((k) => (
            <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
              {kindLabels[k].split(' (')[0]}
            </button>
          ))}
        </div>
        <input type="search" placeholder="🔍 Rechercher un document…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un document" />
      </div>
      <section className="card">
        <DocumentGrid documents={docs} emptyText="Aucun document ne correspond." />
      </section>
      {uploading && <UploadDialog personIds={[]} onClose={() => setUploading(false)} />}
    </div>
  )
}
