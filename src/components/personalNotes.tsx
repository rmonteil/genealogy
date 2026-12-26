import { useEffect, useId, useState } from 'react'
import { loadPersonalNote } from '../lib/api'
import { useChanged } from '../lib/dialogs'
import { fullName } from '../lib/family'
import { useTree } from '../lib/TreeContext'
import type { Person } from '../lib/types'
import { useChangePreview } from './ChangePreview'
import Icon from './Icon'
import LongText from './LongText'
import Modal from './Modal'

/**
 * Notes personnelles d'une fiche. Elles ne sont pas dans les données de l'arbre (useTree) : aucun autre écran,
 * rapport ou export ne doit les lire. Voir src-tauri/src/personal_notes.rs.
 */
export default function PersonalNotes({ person }: { person: Person }) {
  const { data, canEdit } = useTree()
  const [loaded, setLoaded] = useState<{ id: string; text: string } | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)

  // relues aussi quand l'arbre est rechargé : modification, retour en arrière, mise à jour
  useEffect(() => {
    if (!canEdit) return
    let gone = false
    loadPersonalNote(person.id)
      .then((text) => {
        if (gone) return
        setLoaded({ id: person.id, text })
        setError('')
      })
      .catch((e: Error) => {
        if (!gone) setError(e.message)
      })
    return () => {
      gone = true
    }
  }, [person.id, data, canEdit])

  // site familial : jamais montrées, elles n'y sont d'ailleurs pas
  if (!canEdit) return null
  // jamais celles de la fiche précédente
  const text = loaded?.id === person.id ? loaded.text : null

  return (
    <section className="personal-notes">
      <div className="section-head">
        <h3 className="section-title">Notes personnelles</h3>
        {text !== null && !error && (
          <button className="tonal" onClick={() => setEditing(true)} aria-label={text ? 'Modifier les notes personnelles' : 'Ajouter des notes personnelles'}>
            <Icon name={text ? 'edit' : 'add'} />
            {text ? 'Modifier' : 'Ajouter'}
          </button>
        )}
      </div>
      {error && <p className="error-text" role="alert">Impossible de lire vos notes : {error}</p>}
      {text && <LongText key={person.id} text={text} fold={600} />}
      <p className="supporting-text private-note">
        <Icon name="visibility-off" size={18} /> Pour vous seulement, jamais dans un export. La sauvegarde complète et la synchronisation par Google Drive les gardent.
      </p>
      {editing && text !== null && <NotesDialog person={person} initial={text} onClose={() => setEditing(false)} />}
    </section>
  )
}

function NotesDialog({ person, initial, onClose }: { person: Person; initial: string; onClose: () => void }) {
  const { change } = useChangePreview()
  const [text, setText] = useState(initial)
  const unsaved = useChanged(text)
  const helpId = useId()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (text.trim() === initial.trim()) return onClose()
    const done = await change(`Notes personnelles sur ${fullName(person)}`, [{ op: 'set_personal_note', person_id: person.id, text: text.trim() }], {
      doneText: text.trim() ? 'Notes personnelles enregistrées.' : 'Notes personnelles effacées.',
    })
    if (done) onClose()
  }

  return (
    <Modal title={`Notes personnelles sur ${fullName(person)}`} onClose={onClose} unsaved={unsaved}>
      <form onSubmit={submit}>
        <label className="field">
          <span>Vos notes</span>
          <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={helpId} autoFocus />
        </label>
        <p id={helpId} className="supporting-text">
          Elles ne partent ni dans le fichier GEDCOM (Geneanet…), ni dans le site familial, ni avec une branche envoyée, ni à l’impression, ni dans
          un dossier partagé. Seules la sauvegarde complète et la synchronisation par Google Drive les contiennent.
        </p>
        <div className="form-actions">
          <button type="button" className="text" onClick={onClose}>Annuler</button>
          <button className="primary">Continuer</button>
        </div>
      </form>
    </Modal>
  )
}
