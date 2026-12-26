import { useState, type FormEvent } from 'react'
import { useChanged } from '../lib/dialogs'
import { useTree } from '../lib/TreeContext'
import { useChangePreview } from './ChangePreview'
import Modal from './Modal'

/** Changer le nom de l'arbre ouvert (Réglages). */
export default function RenameTreeDialog({ onClose }: { onClose: () => void }) {
  const { data } = useTree()
  const { change } = useChangePreview()
  const [name, setName] = useState(data.tree.name)
  const unsaved = useChanged(name)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (await change('Nouveau nom de l’arbre', [{ op: 'rename_tree', name: name.trim() }], { doneText: 'Arbre renommé.' })) onClose()
  }

  return (
    <Modal title="Renommer l’arbre" onClose={onClose} unsaved={unsaved}>
      <form onSubmit={submit}>
        <label className="field">
          <span>Nom de l’arbre</span>
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>
        <div className="form-actions">
          <button type="button" className="text" onClick={onClose}>Annuler</button>
          <button className="primary" disabled={!name.trim() || name.trim() === data.tree.name}>Continuer</button>
        </div>
      </form>
    </Modal>
  )
}
