import LongText from './LongText'
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  claudeStatus,
  isMobile,
  isSite,
  listDocumentReadings,
  guessKind,
  MAX_FILE_MB,
  openDocument,
  saveDocumentCopy,
  thumbnailUrl,
  uploadDocument,
  type DocumentReading,
} from '../lib/api'
import { parseDescription, parseReading } from '../lib/actText'
import { fullName } from '../lib/family'
import { personTarget } from '../lib/personShortcuts'
import { useDocumentUrls, useTree } from '../lib/TreeContext'
import type { DocumentKind, DocumentRow } from '../lib/types'
import ActReader from './ActReader'
import { pagesOf } from '../lib/docPages'
import Icon from './Icon'
import ImageZoom from './ImageZoom'
import type { IconName } from './icons'
import Modal from './Modal'
import ReadingDialog from './ReadingDialog'
import { useChangePreview } from './ChangePreview'
import PersonPicker from './PersonPicker'
import { useUi } from './ui'

export const kindLabels: Record<DocumentKind, string> = {
  photo: 'Photo',
  acte: 'Acte',
  texte: 'Texte ou lettre',
  autre: 'Autre',
}
/** noms des filtres : au pluriel, comme partout au-dessus d'une liste */
export const kindPlurals: Record<DocumentKind, string> = {
  photo: 'Photos',
  acte: 'Actes',
  texte: 'Textes et lettres',
  autre: 'Autres',
}
export const kindHelp: Record<DocumentKind, string> = {
  photo: 'Photo',
  acte: 'Acte (naissance, mariage, décès…)',
  texte: 'Texte, lettre, récit',
  autre: 'Autre document',
}
export const kindIcon: Record<DocumentKind, IconName> = { photo: 'image', acte: 'acte', texte: 'description', autre: 'attach' }

const isImage = (d: DocumentRow) => d.mime_type.startsWith('image/')
const isPdf = (d: DocumentRow) => d.mime_type === 'application/pdf'

// ---------------------------------------------------------------------
// Grille de documents
// ---------------------------------------------------------------------
export function DocumentGrid({ documents, emptyText }: { documents: DocumentRow[]; emptyText?: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const current = documents.find((d) => d.id === open)
  if (!documents.length) return <p className="supporting-text">{emptyText ?? 'Aucun document pour le moment.'}</p>
  return (
    <>
      <ul className="doc-grid">
        {documents.map((d) => (
          <li key={d.id}>
            <button className="doc-tile" onClick={() => setOpen(d.id)} title={d.title || undefined}>
              <span className="doc-thumb">
                {isImage(d) ? (
                  <img src={thumbnailUrl(d.storage_path, 640)} alt="" loading="lazy" decoding="async" />
                ) : (
                  <Icon name={isPdf(d) && d.kind === 'autre' ? 'pdf' : kindIcon[d.kind]} size={48} />
                )}
              </span>
              <span className="doc-title">{d.title || 'Sans titre'}</span>
              <span className="doc-date">{[kindLabels[d.kind], d.doc_date].filter(Boolean).join(' · ')}</span>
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
  const { data, index, canEdit } = useTree()
  const { snackbar } = useUi()
  const { change } = useChangePreview()
  const pages = useMemo(() => pagesOf(doc, data.documents).filter(isImage), [doc, data.documents])
  /** page montrée par « Lire l'acte », quand un acte en a plusieurs */
  const [pageId, setPageId] = useState(doc.id)
  const page = pages.find((d) => d.id === pageId) ?? doc
  const urls = useDocumentUrls([doc.storage_path, page.storage_path])
  const url = urls[doc.storage_path]
  const pageUrl = urls[page.storage_path]
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(doc.title)
  const [kind, setKind] = useState(doc.kind)
  const [docDate, setDocDate] = useState(doc.doc_date)
  const [description, setDescription] = useState(doc.description)
  const unsaved = editing && (title !== doc.title || kind !== doc.kind || docDate !== doc.doc_date || description !== doc.description)
  const [zooming, setZooming] = useState(false)
  const [acting, setActing] = useState<'acte' | 'francais' | null>(null)
  const [picking, setPicking] = useState(false)
  const [reading, setReading] = useState(false)
  const [claude, setClaude] = useState(false)
  const [readings, setReadings] = useState<DocumentReading[]>([])
  const saved = readings.length
  useEffect(() => {
    if (!isImage(doc) && !isPdf(doc)) return
    claudeStatus().then((c) => setClaude(!!c))
    listDocumentReadings(doc.id).then(setReadings).catch(() => setReadings([]))
  }, [doc, reading, acting])

  /** un acte, ou une image avec un texte : on la lit avec sa transcription à côté */
  const card = useMemo(() => parseDescription(doc.description), [doc.description])
  const hasText = card.passages.length > 0
  /** langue de l'acte s'il n'est pas en français : on propose alors la transcription et la traduction */
  const act = useMemo(() => (readings[0] ? parseReading(readings[0].text) : card), [readings, card])
  const foreign = act.language
  const translation = !!foreign && (!!act.modern || (claude && canEdit))
  const toRead = isImage(doc) && (saved > 0 || hasText || (doc.kind !== 'photo' && claude && canEdit))
  const bigLabel = toRead ? 'Lire l’acte en grand' : 'Voir l’image en grand'

  const linked = data.documentPersons.filter((dp) => dp.document_id === doc.id).map((dp) => dp.person_id)

  async function save() {
    if (await change(`Document « ${doc.title || 'Sans titre'} »`, [{ op: 'update_document', id: doc.id, values: { title, kind, doc_date: docDate, description } }])) setEditing(false)
  }

  async function remove() {
    const done = await change(`Suppression du document « ${doc.title || 'Sans titre'} »`, [{ op: 'delete_document', id: doc.id }], {
      intro: 'Le document sera retiré de l’arbre. Vous pourrez le faire revenir depuis l’historique.',
      confirmLabel: 'Supprimer',
      doneText: 'Document supprimé.',
    })
    if (done) onClose()
  }

  return (
    <Modal title={editing ? 'Modifier le document' : doc.title || 'Document'} onClose={onClose} wide unsaved={unsaved}>
      <div className="viewer">
        <div className="viewer-media">
          {!url && <p className="supporting-text">Chargement…</p>}
          {url && isImage(doc) && (
            <button className="viewer-image" onClick={() => (toRead ? setActing('acte') : setZooming(true))} aria-label={bigLabel} title={bigLabel}>
              <img src={url} alt={doc.title} />
            </button>
          )}
          {url && isPdf(doc) && <iframe src={url} title={doc.title} />}
          {url && !isImage(doc) && !isPdf(doc) && (
            <div className="doc-placeholder">
              <Icon name={kindIcon[doc.kind]} size={96} />
            </div>
          )}
          <div className="form-actions">
            {url && isImage(doc) && (
              <button className="primary" onClick={() => (toRead ? setActing('acte') : setZooming(true))}>
                <Icon name={toRead ? 'book' : 'zoom-in'} />
                {toRead ? (foreign ? 'Transcription' : 'Lire l’acte') : 'Voir en grand'}
              </button>
            )}
            {url && toRead && translation && (
              <button className="tonal" onClick={() => setActing('francais')}>
                <Icon name="translate" />
                Traduction
              </button>
            )}
            {!toRead && (claude || saved > 0) && (
              <button className="tonal" onClick={() => (isImage(doc) ? setActing('acte') : setReading(true))}>
                <Icon name="description" />
                {foreign ? 'Transcription et traduction' : saved > 0 ? 'Voir la lecture' : 'Aide à la lecture'}
              </button>
            )}
            <button onClick={() => openDocument(doc).catch((e: Error) => snackbar(e.message))}>
              <Icon name="open" />
              {isSite ? 'Ouvrir dans un onglet' : isMobile ? 'Ouvrir avec une application' : 'Ouvrir avec l’ordinateur'}
            </button>
            <button
              onClick={async () => {
                try {
                  if (await saveDocumentCopy(doc)) snackbar('Copie enregistrée.')
                } catch (e) {
                  snackbar((e as Error).message)
                }
              }}
            >
              <Icon name="download" />
              {isSite ? 'Télécharger' : 'Enregistrer une copie'}
            </button>
          </div>
        </div>
        <div className="viewer-info">
          {editing ? (
            <div className="stack">
              <label className="field"><span>Titre</span><input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
              <label className="field">
                <span>Type</span>
                <select value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
                  {Object.entries(kindHelp).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
              <label className="field"><span>Date</span><input value={docDate} onChange={(e) => setDocDate(e.target.value)} placeholder="ex. été 1952" /></label>
              <label className="field"><span>Description</span><textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
              <div className="form-actions">
                <button className="text" onClick={() => setEditing(false)}>Annuler</button>
                <button className="primary" onClick={save}>Enregistrer</button>
              </div>
            </div>
          ) : (
            <>
              <dl className="facts">
                <dt>Type</dt>
                <dd>{kindHelp[doc.kind]}</dd>
                {foreign && (
                  <>
                    <dt>Langue</dt>
                    <dd>{foreign === 'autre' ? 'Autre que le français' : foreign[0].toUpperCase() + foreign.slice(1)}</dd>
                  </>
                )}
                {doc.doc_date && (
                  <>
                    <dt>Date</dt>
                    <dd>{doc.doc_date}</dd>
                  </>
                )}
              </dl>
              {doc.description && <LongText key={doc.id} text={doc.description} fold={1200} />}
            </>
          )}

          <h3 className="section-title flush">Personnes concernées</h3>
          <div className="chip-row">
            {linked.map((id) => (
              <span key={id} className="input-chip" {...(!editing && personTarget(id))}>
                {fullName(index.byId.get(id))}
                {canEdit && isImage(doc) && index.byId.get(id)?.photo_document_id !== doc.id && (
                  <button
                    className="icon-button small"
                    title="Utiliser comme photo de profil"
                    aria-label={`Utiliser comme photo de profil de ${fullName(index.byId.get(id))}`}
                    onClick={() =>
                      change(`Photo de profil de ${fullName(index.byId.get(id))}`, [{ op: 'update_person', id, values: { photo_document_id: doc.id } }], {
                        doneText: `Photo de profil de ${fullName(index.byId.get(id))} mise à jour.`,
                      })
                    }
                  >
                    <Icon name="camera" size={18} />
                  </button>
                )}
                {canEdit && (
                  <button
                    className="icon-button small"
                    aria-label={`Retirer ${fullName(index.byId.get(id))}`}
                    title="Retirer"
                    onClick={() =>
                      change(`Document « ${doc.title || 'Sans titre'} » détaché de ${fullName(index.byId.get(id))}`, [{ op: 'unlink_document', document_id: doc.id, person_id: id }])
                    }
                  >
                    <Icon name="close" size={18} />
                  </button>
                )}
              </span>
            ))}
            {!linked.length && <span className="supporting-text">Personne pour l’instant</span>}
          </div>
          {canEdit && (
            <button className="tonal" onClick={() => setPicking(true)}>
              <Icon name="person-add" />
              Ajouter une personne
            </button>
          )}

          {canEdit && !editing && (
            <div className="form-actions">
              <button className="text danger" onClick={remove}>
                <Icon name="delete" />
                Supprimer
              </button>
              <button onClick={() => setEditing(true)}>
                <Icon name="edit" />
                Modifier
              </button>
            </div>
          )}
        </div>
      </div>
      {acting && pageUrl && (
        <ActReader
          doc={page}
          src={pageUrl}
          canEdit={canEdit}
          translated={acting === 'francais'}
          pages={pages}
          onPage={setPageId}
          onClose={() => {
            setActing(null)
            setPageId(doc.id)
          }}
        />
      )}
      {zooming && url && <ImageZoom src={url} title={doc.title || 'Document'} onClose={() => setZooming(false)} />}
      {picking && (
        <PersonPicker
          title="Qui est concerné ?"
          currentId={linked[0]}
          onClose={() => setPicking(false)}
          onPick={(id) => {
            setPicking(false)
            if (linked.includes(id)) snackbar(`${fullName(index.byId.get(id))} est déjà dans la liste.`)
            else void change(`Document « ${doc.title || 'Sans titre'} » rattaché à ${fullName(index.byId.get(id))}`, [{ op: 'link_document', document_id: doc.id, person_id: id }])
          }}
        />
      )}
      {reading && <ReadingDialog doc={doc} canEdit={canEdit} onClose={() => setReading(false)} />}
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
  const { snackbar } = useUi()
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
    const tooBig = [...files].filter((f) => f.size > MAX_FILE_MB * 1024 * 1024)
    if (tooBig.length) setError(`Fichier trop lourd (${MAX_FILE_MB} Mo maximum) : ${tooBig.map((f) => f.name).join(', ')}`)
    setPending((p) => [
      ...p,
      ...[...files]
        .filter((f) => f.size <= MAX_FILE_MB * 1024 * 1024)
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
      snackbar(pending.length > 1 ? `${pending.length} documents ajoutés.` : 'Document ajouté.')
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal title="Ajouter des documents" onClose={onClose} wide unsaved={pending.length > 0} busy={busy}>
      {people.length > 0 && <p className="supporting-text">Pour : {people.map((p) => fullName(p)).join(', ')}</p>}
      <div
        className={hover ? 'dropzone hover' : 'dropzone'}
        onDragOver={(e) => { e.preventDefault(); setHover(true) }}
        onDragLeave={() => setHover(false)}
        onDrop={onDrop}
      >
        <Icon name="upload" size={48} />
        <p>Glissez vos fichiers ici, ou</p>
        <button type="button" className="primary" onClick={() => input.current?.click()}>
          Choisir des fichiers
        </button>
        <input ref={input} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} accept="image/*,application/pdf,.txt,.doc,.docx,.odt,.rtf" />
        <p className="supporting-text">Photos, actes scannés (PDF), lettres… jusqu’à {MAX_FILE_MB} Mo par fichier.</p>
      </div>

      {pending.length > 0 && (
        <>
          <ul className="pending-list">
            {pending.map((p, i) => (
              <li key={i}>
                <label className="field">
                  <span>Titre</span>
                  <input value={p.title} onChange={(e) => setPending((all) => all.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                </label>
                <label className="field">
                  <span>Type</span>
                  <select value={p.kind} onChange={(e) => setPending((all) => all.map((x, j) => (j === i ? { ...x, kind: e.target.value as DocumentKind } : x)))}>
                    {Object.entries(kindHelp).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </label>
                <button className="icon-button" aria-label={`Retirer ${p.file.name}`} title="Retirer" onClick={() => setPending((all) => all.filter((_, j) => j !== i))}>
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
          <div className="grid-2">
            <label className="field"><span>Date (facultatif)</span><input value={docDate} onChange={(e) => setDocDate(e.target.value)} placeholder="ex. mariage de 1952" /></label>
            <label className="field"><span>Description (facultatif)</span><input value={description} onChange={(e) => setDescription(e.target.value)} /></label>
          </div>
        </>
      )}

      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="form-actions">
        <button className="text" onClick={onClose}>Annuler</button>
        <button className="primary" disabled={!pending.length || busy} onClick={send}>
          {busy ? `Enregistrement… ${progress}/${pending.length}` : pending.length > 1 ? `Enregistrer ${pending.length} documents` : 'Enregistrer'}
        </button>
      </div>
    </Modal>
  )
}
