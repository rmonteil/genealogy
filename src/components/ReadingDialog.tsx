import { useEffect, useState } from 'react'
import { readDocumentWithClaude } from '../lib/api'
import type { DocumentRow } from '../lib/types'
import { useChangePreview } from './ChangePreview'
import Icon from './Icon'
import Modal from './Modal'
import { useUi } from './ui'

/** Ajoute la lecture à la description existante du document. */
export function withReading(description: string, reading: string): string {
  const block = `Lecture proposée par Claude :\n${reading.trim()}`
  return description.trim() ? `${description.trimEnd()}\n\n${block}` : block
}

/**
 * « Aide à la lecture » : Claude Code, installé et connecté par la personne à son propre
 * abonnement, lit l'acte. La lecture n'est gardée que si on le demande (aperçu, historique).
 */
export default function ReadingDialog({ doc, canEdit, onClose }: { doc: DocumentRow; canEdit: boolean; onClose: () => void }) {
  const { snackbar } = useUi()
  const { change } = useChangePreview()
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    setText(null)
    setError(null)
    readDocumentWithClaude(doc.id)
      .then((t) => live && setText(t))
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [doc.id, attempt])

  async function keep() {
    if (!text) return
    const done = await change(`Lecture de « ${doc.title || 'Sans titre'} »`, [{ op: 'update_document', id: doc.id, values: { description: withReading(doc.description, text) } }], {
      intro: 'La lecture est ajoutée à la description du document.',
      doneText: 'Lecture gardée dans la description.',
    })
    if (done) onClose()
  }

  return (
    <Modal title="Aide à la lecture" onClose={onClose} wide>
      <p className="supporting-text">
        Claude Code, installé sur cet ordinateur avec votre abonnement Claude, lit le document. C’est une aide : relisez toujours avec
        l’original, surtout les noms et les dates.
      </p>
      {!text && !error && (
        <p className="reading-wait" role="status">
          <span className="spinner" aria-hidden="true" />
          Lecture en cours… cela peut prendre une minute.
        </p>
      )}
      {error && (
        <>
          <p className="error-text" role="alert">{error}</p>
          <div className="form-actions">
            <button className="tonal" onClick={() => setAttempt(attempt + 1)}>Réessayer</button>
          </div>
        </>
      )}
      {text && (
        <>
          <pre className="reading-text">{text}</pre>
          <div className="form-actions">
            <button
              className="text"
              onClick={() =>
                navigator.clipboard
                  .writeText(text)
                  .then(() => snackbar('Lecture copiée.'))
                  .catch(() => snackbar('Copie impossible.'))
              }
            >
              <Icon name="copy" />
              Copier
            </button>
            {canEdit && (
              <button className="primary" onClick={keep}>
                <Icon name="save" />
                Garder dans la description
              </button>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
