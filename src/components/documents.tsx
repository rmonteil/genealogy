import { useMemo, useRef, useState, type DragEvent } from 'react'
import { deleteDocument, guessKind, linkDocument, unlinkDocument, updateDocument, updatePerson, uploadDocument } from '../lib/api'
import { fullName } from '../lib/family'
import { useSignedUrls, useTree } from '../lib/TreeContext'
import type { DocumentKind, DocumentRow } from '../lib/types'
import Modal from './Modal'
import { personLabel } from './PersonCard'

export const kindLabels: Record<DocumentKind, string> = {
  photo: '📷 Photo',
  acte: '📜 Acte (naissance, mariage, décès…)',
  texte: '✍️ Texte, lettre, récit',
  autre: '📎 Autre document',
}
const kindIcon: Record<DocumentKind, string> = { photo: '📷', acte: '📜', texte: '✍️', autre: '📎' }

const isImage = (d: DocumentRow) => d.mime_type.startsWith('image/')
const isPdf = (d: DocumentRow) => d.mime_type === 'application/pdf'

// ---------------------------------------------------------------------
// Grille de documents
// ---------------------------------------------------------------------
export function DocumentGrid({ documents, emptyText }: { documents: DocumentRow[]; emptyText?: string }) {
  const urls = useSignedUrls(documents.filter(isImage).map((d) => d.storage_path))
  const [open, setOpen] = useState<string | null>(null)
  const current = documents.find((d) => d.id === open)
  if (!documents.length) return <p className="muted">{emptyText ?? 'Aucun document pour le moment.'}</p>
  return (
    <>
      <ul className="doc-grid">
        {documents.map((d) => (
          <li key={d.id}>
            <button className="doc-tile" onClick={() => setOpen(d.id)}>
              <span className="doc-thumb">
                {isImage(d) && urls[d.storage_path] ? (
                  <img src={urls[d.storage_path]} alt="" loading="lazy" />
                ) : (
                  <span className="doc-icon">{kindIcon[d.kind]}</span>
                )}
              </span>
              <span className="doc-title">{d.title || 'Sans titre'}</span>
              {d.doc_date && <span className="doc-date">{d.doc_date}</span>}
            </button>
          </li>
        ))}
      </ul>
      {current && <DocumentViewer doc={current} onClose={() => setOpen(null)} />}
    </>
  )
}

// ---------------------------------------------------------------------
// Visionneuse
// ---------------------------------------------------------------------
function DocumentViewer({ doc, onClose }: { doc: DocumentRow; onClose: () => void }) {
  const { data, index, canEdit, reload } = useTree()
  const urls = useSignedUrls([doc.storage_path])
  const url = urls[doc.storage_path]
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(doc.title)
  const [kind, setKind] = useState(doc.kind)
  const [docDate, setDocDate] = useState(doc.doc_date)
  const [description, setDescription] = useState(doc.description)
  const [addId, setAddId] = useState('')

  const linked = data.documentPersons.filter((dp) => dp.document_id === doc.id).map((dp) => dp.person_id)
  const others = data.persons
    .filter((p) => !linked.includes(p.id))
    .sort((a, b) => fullName(a).localeCompare(fullName(b), 'fr'))

  async function save() {
    await updateDocument(doc.id, { title, kind, doc_date: docDate, description })
    setEditing(false)
    await reload()
  }

  async function remove() {
    if (!confirm(`Supprimer définitivement « ${doc.title} » ?`)) return
    await deleteDocument(doc)
    onClose()
    await reload()
  }

  return (
    <Modal title={doc.title || 'Document'} onClose={onClose} wide>
      <div className="viewer">
        <div className="viewer-media">
          {!url && <p className="muted">Chargement…</p>}
          {url && isImage(doc) && <img src={url} alt={doc.title} />}
          {url && isPdf(doc) && <iframe src={url} title={doc.title} />}
          {url && !isImage(doc) && !isPdf(doc) && (
            <div className="doc-icon big">{kindIcon[doc.kind]}</div>
          )}
          {url && (
            <a className="btn" href={url} target="_blank" rel="noreferrer" download>
              ⬇️ Ouvrir / télécharger
            </a>
          )}
        </div>
        <div className="viewer-info">
          {editing ? (
            <div className="stack">
              <label className="field"><span>Titre</span><input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
              <label className="field">
                <span>Type</span>
                <select value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
                  {Object.entries(kindLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
              <label className="field"><span>Date</span><input value={docDate} onChange={(e) => setDocDate(e.target.value)} placeholder="ex. été 1952" /></label>
              <label className="field"><span>Description</span><textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
              <div className="actions">
                <button className="btn" onClick={() => setEditing(false)}>Annuler</button>
                <button className="btn btn-primary" onClick={save}>Enregistrer</button>
              </div>
            </div>
          ) : (
            <>
              <p className="muted">{kindLabels[doc.kind]}{doc.doc_date && ` · ${doc.doc_date}`}</p>
              {doc.description && <p className="prose">{doc.description}</p>}
            </>
          )}

          <h3>Personnes concernées</h3>
          <ul className="chips">
            {linked.map((id) => (
              <li key={id} className="chip">
                {fullName(index.byId.get(id))}
                {canEdit && (
                  <>
                    {isImage(doc) && index.byId.get(id)?.photo_document_id !== doc.id && (
                      <button className="chip-action" title="Utiliser comme photo de profil" onClick={async () => { await updatePerson(id, { photo_document_id: doc.id }); await reload() }}>
                        🖼️ photo de profil
                      </button>
                    )}
                    <button className="chip-action" aria-label="Retirer" title="Retirer" onClick={async () => { await unlinkDocument(doc.id, id); await reload() }}>✕</button>
                  </>
                )}
              </li>
            ))}
            {!linked.length && <li className="muted">Personne pour l’instant</li>}
          </ul>
          {canEdit && others.length > 0 && (
            <div className="inline-add">
              <select value={addId} onChange={(e) => setAddId(e.target.value)} aria-label="Ajouter une personne">
                <option value="">+ Ajouter une personne…</option>
                {others.map((p) => <option key={p.id} value={p.id}>{personLabel(p)}</option>)}
              </select>
              <button className="btn" disabled={!addId} onClick={async () => { await linkDocument(data.tree.id, doc.id, addId); setAddId(''); await reload() }}>
                Ajouter
              </button>
            </div>
          )}

          {canEdit && !editing && (
            <div className="actions">
              <button className="btn btn-danger" onClick={remove}>🗑️ Supprimer</button>
              <button className="btn" onClick={() => setEditing(true)}>✏️ Modifier</button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------
// Ajout de documents
// ---------------------------------------------------------------------
interface UploadProps {
  personIds: string[]
  onClose: () => void
}

interface Pending {
  file: File
  title: string
  kind: DocumentKind
}

export function UploadDialog({ personIds, onClose }: UploadProps) {
  const { data, reload } = useTree()
  const [pending, setPending] = useState<Pending[]>([])
  const [docDate, setDocDate] = useState('')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [hover, setHover] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const people = useMemo(() => personIds.map((id) => data.persons.find((p) => p.id === id)!).filter(Boolean), [personIds, data.persons])

  const addFiles = (files: FileList | null) => {
    if (!files) return
    const tooBig = [...files].filter((f) => f.size > 50 * 1024 * 1024)
    if (tooBig.length) setError(`Fichier trop lourd (50 Mo maximum) : ${tooBig.map((f) => f.name).join(', ')}`)
    setPending((p) => [
      ...p,
      ...[...files]
        .filter((f) => f.size <= 50 * 1024 * 1024)
        .map((file) => ({ file, title: file.name.replace(/\.[^.]+$/, ''), kind: guessKind(file) })),
    ])
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setHover(false)
    addFiles(e.dataTransfer.files)
  }

  async function send() {
    setBusy(true)
    setError(null)
    try {
      for (let i = 0; i < pending.length; i++) {
        const p = pending[i]
        await uploadDocument(data.tree.id, p.file, { title: p.title, kind: p.kind, doc_date: docDate, description }, personIds)
        setProgress(i + 1)
      }
      await reload()
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal title="Ajouter des documents" onClose={onClose} wide>
      {people.length > 0 && (
        <p className="lead">Pour : {people.map((p) => fullName(p)).join(', ')}</p>
      )}
      <div
        className={hover ? 'dropzone hover' : 'dropzone'}
        onDragOver={(e) => { e.preventDefault(); setHover(true) }}
        onDragLeave={() => setHover(false)}
        onDrop={onDrop}
      >
        <p>Glissez vos fichiers ici</p>
        <p className="muted">ou</p>
        <button type="button" className="btn btn-primary" onClick={() => input.current?.click()}>
          📂 Choisir des fichiers sur l’ordinateur
        </button>
        <input ref={input} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} accept="image/*,application/pdf,.txt,.doc,.docx,.odt,.rtf" />
        <p className="muted small">Photos, actes scannés (PDF), lettres… jusqu’à 50 Mo par fichier.</p>
      </div>

      {pending.length > 0 && (
        <>
          <ul className="pending-list">
            {pending.map((p, i) => (
              <li key={i}>
                <input
                  value={p.title}
                  aria-label="Titre"
                  onChange={(e) => setPending((all) => all.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
                />
                <select
                  value={p.kind}
                  aria-label="Type"
                  onChange={(e) => setPending((all) => all.map((x, j) => (j === i ? { ...x, kind: e.target.value as DocumentKind } : x)))}
                >
                  {Object.entries(kindLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
                <button className="btn btn-ghost" aria-label="Retirer" onClick={() => setPending((all) => all.filter((_, j) => j !== i))}>✕</button>
              </li>
            ))}
          </ul>
          <div className="grid-2">
            <label className="field"><span>Date (facultatif)</span><input value={docDate} onChange={(e) => setDocDate(e.target.value)} placeholder="ex. mariage de 1952" /></label>
            <label className="field"><span>Description (facultatif)</span><input value={description} onChange={(e) => setDescription(e.target.value)} /></label>
          </div>
        </>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" disabled={!pending.length || busy} onClick={send}>
          {busy ? `Envoi… ${progress}/${pending.length}` : `Enregistrer ${pending.length || ''} document${pending.length > 1 ? 's' : ''}`}
        </button>
      </div>
    </Modal>
  )
}
