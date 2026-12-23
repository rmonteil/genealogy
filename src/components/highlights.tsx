import { useId, useMemo, useState } from 'react'
import { useChanged } from '../lib/dialogs'
import { fullName } from '../lib/family'
import { findRemarkables, REASONS, reasonLabel, type Finding, type ReasonKey, type Remarkables } from '../lib/highlights'
import { useTree } from '../lib/TreeContext'
import type { Highlight, Person } from '../lib/types'
import { useChangePreview } from './ChangePreview'
import Icon from './Icon'
import type { IconName } from './icons'
import Modal from './Modal'

export const REASON_ICONS: Record<ReasonKey, IconName> = {
  combat: 'medal',
  charge: 'institution',
  metier: 'work',
  connu: 'star',
  longevite: 'elderly',
  destin: 'route',
}

let last: { persons: Person[]; highlights?: Highlight[]; found: Remarkables } | null = null

/** Personnes remarquables de l'arbre (même résultat pour tous les écrans, tant que rien n'a changé). */
export function useRemarkables(): Remarkables {
  const { data } = useTree()
  return useMemo(() => {
    if (last?.persons !== data.persons || last.highlights !== data.highlights)
      last = { persons: data.persons, highlights: data.highlights, found: findRemarkables(data) }
    return last.found
  }, [data])
}

/**
 * Mettre quelqu'un en avant : une raison et une phrase. Avec `finding`, la raison est déjà connue (on change
 * la phrase, ou on accepte une proposition).
 */
export default function HighlightDialog({ person, finding, onClose }: { person: Person; finding?: Finding; onClose: () => void }) {
  const { shown, suggestions } = useRemarkables()
  const { change } = useChangePreview()
  const [reason, setReason] = useState(finding?.reason ?? '')
  const [text, setText] = useState(finding?.text ?? '')
  const unsaved = useChanged([reason, text])
  const [missing, setMissing] = useState('')
  const errorId = useId()
  const known = (key: string) => [...shown, ...suggestions].find((f) => f.person.id === person.id && f.reason === key)
  const detected = finding?.detected ?? known(reason)?.detected ?? ''

  function choose(key: string) {
    // la phrase déjà connue pour cette raison, sans effacer ce qui vient d'être tapé
    const untouched = !text.trim() || text === known(reason)?.text
    setReason(key)
    setMissing('')
    if (untouched) setText(known(key)?.text ?? '')
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!reason) return setMissing('Choisissez une raison.')
    if (!text.trim() && !detected) return setMissing('Écrivez pourquoi, en quelques mots.')
    const done = await change(`${fullName(person)}, dans « ${reasonLabel(reason)} »`, [{ op: 'set_highlight', person_id: person.id, reason, text: text.trim() }], {
      doneText: `${fullName(person)} est dans les personnes remarquables.`,
    })
    if (done) onClose()
  }

  return (
    <Modal title={`Mettre en avant ${fullName(person)}`} onClose={onClose} unsaved={unsaved}>
      <form className="highlight-form" onSubmit={submit} noValidate>
        {finding ? (
          <p className="supporting-text">{reasonLabel(finding.reason)}</p>
        ) : (
          <fieldset className="reason-choice">
            <legend>Pour quelle raison ?</legend>
            {REASONS.map((r) => (
              <label key={r.key} className={reason === r.key ? 'on' : ''}>
                <input type="radio" name="reason" checked={reason === r.key} onChange={() => choose(r.key)} />
                <Icon name={REASON_ICONS[r.key]} />
                <span className="text">
                  <span className="headline">{r.label}</span>
                  <span className="supporting">{r.help}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <label className="field">
          <span>Pourquoi, en une phrase</span>
          <textarea
            rows={3}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setMissing('')
            }}
            placeholder="ex. Maire du village de 1890 à 1904"
            aria-invalid={Boolean(missing)}
            aria-describedby={missing ? errorId : undefined}
          />
        </label>
        <p className="supporting-text">
          {detected ? 'Laissez vide pour reprendre ce qui est écrit sur sa fiche.' : 'Si c’est un souvenir de famille, dites-le : « selon la famille, … ».'}
        </p>
        {missing && <p id={errorId} className="error-text" role="alert">{missing}</p>}
        <div className="form-actions">
          <button type="button" className="text" onClick={onClose}>Annuler</button>
          <button className="primary">Continuer</button>
        </div>
      </form>
    </Modal>
  )
}
