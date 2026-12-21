import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { DocumentGrid, kindLabels, UploadDialog } from '../components/documents'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import { useTree } from '../lib/TreeContext'
import type { DocumentKind } from '../lib/types'

export default function DocumentsPage() {
  const { data, canEdit } = useTree()
  const [kind, setKind] = useState<DocumentKind | 'tous'>('tous')
  const [q, setQ] = useState('')
  const [uploading, setUploading] = useState(false)
  const navigate = useNavigate()

  const docs = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return data.documents.filter(
      (d) =>
        (kind === 'tous' || d.kind === kind) &&
        (!needle || `${d.title} ${d.description} ${d.doc_date}`.toLowerCase().includes(needle)),
    )
  }, [data.documents, kind, q])

  const filters: Array<[DocumentKind | 'tous', string]> = [['tous', 'Tous'], ...(Object.entries(kindLabels) as Array<[DocumentKind, string]>)]

  return (
    <>
      <TopAppBar
        title="Documents"
        actions={
          <button className="tonal" onClick={() => navigate(`/arbre/${data.tree.id}/sources`)} title="Registres, recensements, arbres en ligne… cités sur les fiches">
            <Icon name="acte" />
            Sources
          </button>
        }
      >
        <label className="search-bar">
          <Icon name="search" />
          <input type="search" placeholder="Rechercher un document" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un document" enterKeyHint="search" />
        </label>
      </TopAppBar>
      <main className="page">
        <div className="chip-row filters">
          {filters.map(([k, label]) => (
            <button key={k} className={kind === k ? 'chip on' : 'chip'} onClick={() => setKind(k)}>
              {kind === k && <Icon name="check" size={18} />}
              {label}
              {k === 'tous' && ` (${data.documents.length})`}
            </button>
          ))}
        </div>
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
