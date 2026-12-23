import { useState, type FormEvent } from 'react'
import { useChanged } from '../lib/dialogs'
import type { PersonInput, Sex } from '../lib/types'
import Icon from './Icon'
import { useUnsaved } from './Modal'

export const emptyPerson = (sex: Sex = 'U', last_name = ''): PersonInput => ({
  first_names: '',
  last_name,
  birth_name: '',
  sex,
  birth_date: '',
  birth_place: '',
  death_date: '',
  death_place: '',
  is_deceased: false,
  occupation: '',
  notes: '',
  photo_document_id: null,
  wikipedia_url: '',
})

/** Ne garde que les champs modifiables d'une personne. */
export function toInput(p: PersonInput): PersonInput {
  const e = emptyPerson()
  const out = { ...e }
  for (const k of Object.keys(e) as Array<keyof PersonInput>) (out as Record<string, unknown>)[k] = p[k]
  return out
}

interface Props {
  initial: PersonInput
  submitLabel: string
  onSubmit: (values: PersonInput) => Promise<void>
  onCancel: () => void
}

export default function PersonForm({ initial, submitLabel, onSubmit, onCancel }: Props) {
  const [v, setV] = useState<PersonInput>(initial)
  useUnsaved(useChanged(v))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [more, setMore] = useState(Boolean(initial.birth_name || initial.occupation || initial.notes || initial.wikipedia_url))
  const set = <K extends keyof PersonInput>(k: K, val: PersonInput[K]) => setV((s) => ({ ...s, [k]: val }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!v.first_names.trim() && !v.last_name.trim()) {
      setError('Indiquez au moins un prénom ou un nom.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit({ ...v, is_deceased: v.is_deceased || Boolean(v.death_date.trim()) })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      // aussi quand on revient de l'aperçu sans valider : on peut corriger et recommencer
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="person-form">
      <div className="field">
        <span>C’est…</span>
        <div className="segmented" role="radiogroup" aria-label="Sexe">
          {(
            [
              ['F', 'Une femme'],
              ['M', 'Un homme'],
              ['U', 'Je ne sais pas'],
            ] as Array<[Sex, string]>
          ).map(([sx, label]) => (
            <button type="button" key={sx} role="radio" aria-checked={v.sex === sx} className={v.sex === sx ? 'on' : ''} onClick={() => set('sex', sx)}>
              {v.sex === sx && <Icon name="check" size={18} />}
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid-2">
        <label className="field">
          <span>Prénom(s)</span>
          <input value={v.first_names} onChange={(e) => set('first_names', e.target.value)} autoFocus />
        </label>
        <label className="field">
          <span>Nom de famille</span>
          <input value={v.last_name} onChange={(e) => set('last_name', e.target.value)} />
        </label>
        <label className="field">
          <span>Date de naissance</span>
          <input value={v.birth_date} onChange={(e) => set('birth_date', e.target.value)} placeholder="ex. 12/03/1921 ou vers 1850" />
        </label>
        <label className="field">
          <span>Lieu de naissance</span>
          <input value={v.birth_place} onChange={(e) => set('birth_place', e.target.value)} placeholder="ex. Lyon" />
        </label>
      </div>

      <label className="switch-row">
        <span>Cette personne est décédée</span>
        <input type="checkbox" role="switch" className="switch" checked={v.is_deceased} onChange={(e) => set('is_deceased', e.target.checked)} />
      </label>

      {(v.is_deceased || v.death_date) && (
        <div className="grid-2">
          <label className="field">
            <span>Date du décès</span>
            <input value={v.death_date} onChange={(e) => set('death_date', e.target.value)} />
          </label>
          <label className="field">
            <span>Lieu du décès</span>
            <input value={v.death_place} onChange={(e) => set('death_place', e.target.value)} />
          </label>
        </div>
      )}

      {more ? (
        <>
          <div className="grid-2">
            <label className="field">
              <span>Nom de naissance (si différent)</span>
              <input value={v.birth_name} onChange={(e) => set('birth_name', e.target.value)} aria-describedby="birth-name-help" />
            </label>
            <label className="field">
              <span>Métier</span>
              <input value={v.occupation} onChange={(e) => set('occupation', e.target.value)} />
            </label>
          </div>
          <small id="birth-name-help" className="supporting-text">
            Le nom de naissance est celui que montre l’arbre. Le nom d’épouse reste écrit sur la fiche.
          </small>
          <label className="field">
            <span>Son histoire, des souvenirs…</span>
            <textarea rows={5} value={v.notes} onChange={(e) => set('notes', e.target.value)} />
          </label>
          <label className="field">
            <span>Page Wikipédia (si cette personne est connue)</span>
            <input
              inputMode="url"
              value={v.wikipedia_url}
              onChange={(e) => set('wikipedia_url', e.target.value)}
              placeholder="ex. https://fr.wikipedia.org/wiki/Victor_Hugo"
              spellCheck={false}
            />
          </label>
        </>
      ) : (
        <button type="button" className="text" onClick={() => setMore(true)}>
          <Icon name="add" />
          Ajouter un métier, un nom de jeune fille, des souvenirs, une page Wikipédia…
        </button>
      )}

      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="button" className="text" onClick={onCancel}>
          Annuler
        </button>
        <button className="primary" disabled={busy}>
          {busy ? 'Enregistrement…' : submitLabel}
        </button>
      </div>
    </form>
  )
}
