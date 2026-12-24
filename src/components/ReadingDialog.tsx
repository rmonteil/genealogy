import { useEffect, useState } from 'react'
import { claudeStatus, isSite, listDocumentReadings, readDocumentWithClaude, setReadingStatus, type DocumentReading } from '../lib/api'
import { parseReading } from '../lib/actText'
import { formatWhen } from '../lib/changes'
import { useTree } from '../lib/TreeContext'
import type { DocumentRow } from '../lib/types'
import { useChangePreview } from './ChangePreview'
import Icon from './Icon'
import Modal from './Modal'
import { useUi } from './ui'

/** Ajoute la lecture à la description existante du document (convention de docs/RECHERCHE.md). */
export function withReading(description: string, reading: string, verified = false): string {
  const block = `${verified ? 'Lu par Claude, relu sur l’original' : 'Lu par Claude, à vérifier'} :\n${reading.trim()}`
  return description.trim() ? `${description.trimEnd()}\n\n${block}` : block
}

/**
 * « Aide à la lecture » : Claude Code, installé et connecté par la personne à son propre
 * abonnement, lit l'acte. Chaque lecture est gardée avec le document (historique,
 * sauvegardes, synchronisation) : on la retrouve sans redemander.
 */
export default function ReadingDialog({ doc, canEdit, onClose }: { doc: DocumentRow; canEdit: boolean; onClose: () => void }) {
  const { snackbar } = useUi()
  const { change } = useChangePreview()
  const { reload } = useTree()
  const [readings, setReadings] = useState<DocumentReading[] | null>(null)
  const [shown, setShown] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [claude, setClaude] = useState(false)

  async function read() {
    setBusy(true)
    setError(null)
    try {
      const r = await readDocumentWithClaude(doc.id)
      setReadings((old) => [r, ...(old ?? [])])
      setShown(0)
      await reload()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    let live = true
    claudeStatus().then((c) => live && setClaude(!!c))
    listDocumentReadings(doc.id)
      .then((l) => {
        if (!live) return
        setReadings(l)
        // pas encore lu : on lance la lecture tout de suite
        if (l.length === 0 && canEdit) void read()
      })
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [doc.id])

  const current = readings?.[shown] ?? null

  async function keep() {
    if (!current) return
    const done = await change(
      `Lecture de « ${doc.title || 'Sans titre'} »`,
      [{ op: 'update_document', id: doc.id, values: { description: withReading(doc.description, current.text, current.status === 'verifiee') } }],
      { intro: 'La lecture est ajoutée à la description du document.', doneText: 'Lecture ajoutée à la description.' },
    )
    if (done) onClose()
  }

  async function toggleVerified() {
    if (!current) return
    const status = current.status === 'verifiee' ? 'a-verifier' : 'verifiee'
    try {
      await setReadingStatus(current.id, status)
      setReadings((l) => l && l.map((r) => (r.id === current.id ? { ...r, status } : r)))
      snackbar(status === 'verifiee' ? 'Lecture marquée comme relue.' : 'Lecture remise à vérifier.')
      await reload()
    } catch (e) {
      snackbar((e as Error).message)
    }
  }

  return (
    <Modal title={isSite ? 'Lecture du document' : 'Aide à la lecture'} onClose={onClose} wide>
      {isSite ? (
        <p className="supporting-text">
          Ce document a été lu par une intelligence artificielle (Claude), pour aider à le déchiffrer. Tant qu’elle n’a pas été
          relue mot à mot sur l’original, une lecture peut contenir des erreurs, surtout dans les noms et les dates.
        </p>
      ) : (
      <p className="supporting-text">
        Claude Code, installé sur cet ordinateur avec votre abonnement Claude, transcrit le document et le traduit s’il n’est pas en français. Chaque lecture est gardée avec le
        document : vous la retrouvez ici sans la redemander. C’est une aide : relisez toujours avec l’original, surtout les noms et
        les dates.
      </p>
      )}
      {readings?.length === 0 && !canEdit && <p className="supporting-text">Pas de lecture pour ce document.</p>}
      {busy && (
        <p className="reading-wait" role="status">
          <span className="spinner" aria-hidden="true" />
          Lecture en cours… cela peut prendre une minute.
        </p>
      )}
      {error && <p className="error-text" role="alert">{error}</p>}
      {current && !busy && (
        <>
          <p className="reading-meta">
            <span className={current.status === 'verifiee' ? 'reading-badge ok' : 'reading-badge'}>
              {current.status === 'verifiee' ? 'Relu sur l’original' : 'À vérifier'}
            </span>
            Lu par {current.tool} {formatWhen(current.created_at)}
            {readings && readings.length > 1 && (
              <>
                {' · '}
                <label className="reading-pick">
                  <span className="visually-hidden">Lecture affichée</span>
                  <select value={shown} onChange={(e) => setShown(Number(e.target.value))}>
                    {readings.map((r, i) => (
                      <option key={r.id} value={i}>
                        {i === 0 ? 'Dernière lecture' : `Lecture ${formatWhen(r.created_at)}`}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </p>
          <pre className="reading-text">{parseReading(current.text).language ? current.text.replace(/^FRANÇAIS COURANT[ :]*$/m, 'TRADUCTION') : current.text}</pre>
        </>
      )}
      {!busy && (
        <div className="form-actions">
          {claude && (
            <button className="text" onClick={read}>
              <Icon name="undo" />
              {readings && readings.length > 0 ? 'Relire avec Claude' : 'Réessayer'}
            </button>
          )}
          {current && (
            <button
              className="text"
              onClick={() =>
                navigator.clipboard
                  .writeText(current.text)
                  .then(() => snackbar('Lecture copiée.'))
                  .catch(() => snackbar('Copie impossible.'))
              }
            >
              <Icon name="copy" />
              Copier
            </button>
          )}
          {current && canEdit && (
            <button className="tonal" onClick={toggleVerified}>
              <Icon name="check" />
              {current.status === 'verifiee' ? 'Remettre à vérifier' : 'Je l’ai relue sur l’original'}
            </button>
          )}
          {current && canEdit && (
            <button className="primary" onClick={keep}>
              <Icon name="save" />
              Ajouter à la description
            </button>
          )}
        </div>
      )}
    </Modal>
  )
}
