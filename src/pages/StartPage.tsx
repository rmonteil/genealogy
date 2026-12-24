import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useChangePreview } from '../components/ChangePreview'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import { researchAvailable } from '../lib/ResearchContext'
import { blank, entryName, filled, isDead, loadDraft, problem, saveDraft, startOps, STEPS, type Alive, type Draft, type Entry, type SlotKey } from '../lib/start'
import { useTree } from '../lib/TreeContext'
import type { Sex } from '../lib/types'

const SLOT_TITLES: Record<SlotKey, string> = {
  moi: 'Vous',
  pere: 'Votre père',
  mere: 'Votre mère',
  pp: 'Le père de votre père',
  pm: 'La mère de votre père',
  mp: 'Le père de votre mère',
  mm: 'La mère de votre mère',
  conjoint: 'Votre conjoint ou conjointe',
}

/** Départ guidé : la famille connue, étape par étape, puis un seul aperçu à valider. */
export default function StartPage() {
  const { data } = useTree()
  const { change } = useChangePreview()
  const navigate = useNavigate()
  const treeId = data.tree.id
  const treeUrl = `/arbre/${treeId}`
  const [draft, setDraft] = useState<Draft>(() => loadDraft(treeId))
  const [at, setAt] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const saved = useRef(false)
  const step = STEPS[at]

  // la saisie survit à une fermeture ; elle ne quitte pas l'ordinateur
  useEffect(() => {
    if (!saved.current) saveDraft(treeId, draft)
  }, [treeId, draft])

  function go(to: number) {
    setError(null)
    setAt(to)
    scrollTo({ top: 0 })
    // le clavier et le lecteur d'écran repartent du haut de la nouvelle étape
    requestAnimationFrame(() => heading.current?.focus())
  }

  /** corriger la saisie efface le message d'erreur */
  const edit = (f: (d: Draft) => Draft) => {
    setError(null)
    setDraft(f)
  }
  const setSlot = (k: SlotKey, e: Entry) => edit((d) => ({ ...d, people: { ...d.people, [k]: e } }))
  const setList = (key: 'children' | 'siblings', list: Entry[]) => edit((d) => ({ ...d, [key]: list }))

  async function next(e: FormEvent) {
    e.preventDefault()
    const missing = problem(draft, step.id)
    if (missing) return setError(missing)
    if (step.id !== 'fin') return go(at + 1)
    // une étape précédente a pu être vidée depuis
    const broken = STEPS.findIndex((s) => problem(draft, s.id))
    if (broken >= 0) {
      const why = problem(draft, STEPS[broken].id)
      go(broken)
      return setError(why)
    }
    setBusy(true)
    const done = await change('Départ de l’arbre', startOps(draft), { confirmLabel: 'Enregistrer' })
    setBusy(false)
    if (!done) return
    saved.current = true
    saveDraft(treeId, null)
    navigate(researchAvailable && filled(draft).some((x) => isDead(x.entry)) ? `${treeUrl}/recherches?onglet=ia` : treeUrl, { replace: true })
  }

  if (data.persons.length > 0 && !saved.current) {
    return (
      <>
        <TopAppBar title="Commencer pas à pas" backTo={treeUrl} />
        <main className="page narrow">
          <div className="empty-state">
            <Icon name="tree" size={48} />
            <h2>Cet arbre a déjà des personnes</h2>
            <p>Le départ guidé sert à un arbre vide. Ici, ajoutez les proches depuis l’arbre.</p>
            <button className="primary" onClick={() => navigate(treeUrl)}>Voir l’arbre</button>
          </div>
        </main>
      </>
    )
  }

  const people = filled(draft)
  const p = draft.people
  return (
    <>
      <TopAppBar title="Commencer pas à pas" backTo={treeUrl} />
      <main className="page narrow">
        <form className="stack start-form" onSubmit={next}>
          <div>
            <p className="supporting-text">Étape {at + 1} sur {STEPS.length}</p>
            <progress className="start-progress" value={at + 1} max={STEPS.length} aria-hidden="true" />
            <h2 className="start-title" ref={heading} tabIndex={-1}>{step.title}</h2>
            <p className="supporting-text">
              {step.id === 'moi'
                ? 'L’arbre partira de vous, ou de la personne dont vous faites l’arbre. Tout reste sur cet ordinateur, et votre saisie est gardée si vous vous arrêtez en route.'
                : step.id === 'fin'
                  ? 'Relisez, puis enregistrez. Vous pourrez tout corriger et compléter ensuite.'
                  : 'Laissez vide ce que vous ne savez pas. Une année ou « vers 1930 » suffit.'}
            </p>
          </div>

          {step.slots.map((k) => (
            <EntryFields key={k} title={SLOT_TITLES[k]} entry={p[k]} onChange={(e) => setSlot(k, e)} askSex={k === 'moi' || k === 'conjoint'} askAlive={k !== 'moi'} single={k === 'moi'} />
          ))}

          {step.id === 'proches' && (
            <>
              <EntryList title="Vos enfants" one="Enfant" add="Ajouter un enfant" list={draft.children} onChange={(l) => setList('children', l)} lastName={p.moi.last_name} />
              {draft.children.length > 0 && entryName(p.conjoint) !== 'Sans nom' && (
                <label className="switch-row">
                  <span>{entryName(p.conjoint)} est aussi leur parent</span>
                  <input type="checkbox" role="switch" className="switch" checked={draft.sharedChildren} onChange={(e) => setDraft((d) => ({ ...d, sharedChildren: e.target.checked }))} />
                </label>
              )}
              <EntryList title="Vos frères et sœurs" one="Frère ou sœur" add="Ajouter un frère ou une sœur" list={draft.siblings} onChange={(l) => setList('siblings', l)} lastName={p.moi.last_name} />
            </>
          )}

          {step.id === 'fin' && (
            <ul className="list">
              {people.map(({ role, entry }, i) => (
                <li key={i} className="list-item">
                  <span className="text">
                    <span className="headline">{entryName(entry)}</span>
                    <span className="supporting">
                      {[role, [entry.birth_date, entry.birth_place].filter(Boolean).join(', '), isDead(entry) && 'décédé(e)'].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {step.id === 'fin' && researchAvailable && (
            <p className="supporting-text">
              Ensuite, l’application vous proposera de chercher avec l’IA les parents des personnes décédées. Rien ne part sans que vous
              l’ayez lancé, et jamais rien sur les vivants.
            </p>
          )}

          {error && <p className="error-text" role="alert">{error}</p>}
          <div className="form-actions">
            {at > 0 && (
              <button type="button" className="text" onClick={() => go(at - 1)}>
                <Icon name="back" />
                Précédent
              </button>
            )}
            <button className="primary" disabled={busy}>{step.id === 'fin' ? 'Enregistrer mon arbre' : 'Continuer'}</button>
          </div>
        </form>
      </main>
    </>
  )
}

const ALIVE: Array<{ value: Alive; label: string }> = [
  { value: 'vivant', label: 'En vie' },
  { value: 'decede', label: 'Décédé(e)' },
  { value: 'inconnu', label: 'Je ne sais pas' },
]

const SEXES: Array<{ value: Sex; label: string }> = [
  { value: 'F', label: 'Une femme' },
  { value: 'M', label: 'Un homme' },
  { value: 'U', label: 'Non précisé' },
]

function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: Array<{ value: T; label: string }>; value: T; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={o.value} role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {value === o.value && <Icon name="check" size={18} />}
          {o.label}
        </button>
      ))}
    </div>
  )
}

function EntryFields({ title, entry: e, onChange, askSex, askAlive = true, single, onRemove }: { title: string; entry: Entry; onChange: (e: Entry) => void; askSex?: boolean; askAlive?: boolean; single?: boolean; onRemove?: () => void }) {
  const set = (values: Partial<Entry>) => onChange({ ...e, ...values })
  return (
    <fieldset className={single ? 'start-person single' : 'card start-person'}>
      <legend className={single ? 'visually-hidden' : undefined}>{title}</legend>
      {askSex && <Choice label={`${title} : femme ou homme`} options={SEXES} value={e.sex} onChange={(sex) => set({ sex })} />}
      <div className="grid-2">
        <label className="field">
          <span>Prénom(s)</span>
          <input value={e.first_names} onChange={(x) => set({ first_names: x.target.value })} autoComplete="off" />
        </label>
        <label className="field">
          <span>Nom de naissance</span>
          <input value={e.last_name} onChange={(x) => set({ last_name: x.target.value })} autoComplete="off" />
        </label>
        <label className="field">
          <span>Date de naissance</span>
          <input value={e.birth_date} onChange={(x) => set({ birth_date: x.target.value })} placeholder="ex. 12/03/1931 ou vers 1930" autoComplete="off" />
        </label>
        <label className="field">
          <span>Lieu de naissance</span>
          <input value={e.birth_place} onChange={(x) => set({ birth_place: x.target.value })} placeholder="ex. Figeac, Lot" autoComplete="off" />
        </label>
      </div>
      {askAlive && <Choice label={`${title} : en vie ou non`} options={ALIVE} value={e.alive} onChange={(alive) => set({ alive })} />}
      {askAlive && e.alive === 'decede' && (
        <div className="grid-2">
          <label className="field">
            <span>Date du décès</span>
            <input value={e.death_date} onChange={(x) => set({ death_date: x.target.value })} autoComplete="off" />
          </label>
          <label className="field">
            <span>Lieu du décès</span>
            <input value={e.death_place} onChange={(x) => set({ death_place: x.target.value })} autoComplete="off" />
          </label>
        </div>
      )}
      {onRemove && (
        <button type="button" className="text danger start-remove" onClick={onRemove}>
          <Icon name="delete" />
          Retirer
        </button>
      )}
    </fieldset>
  )
}

function EntryList({ title, one, add, list, onChange, lastName }: { title: string; one: string; add: string; list: Entry[]; onChange: (l: Entry[]) => void; lastName: string }) {
  return (
    <section className="stack">
      <h3 className="section-title flush">{title}</h3>
      {list.map((e, i) => (
        <EntryFields key={i} title={`${one} ${i + 1}`} entry={e} askSex onChange={(x) => onChange(list.map((y, j) => (j === i ? x : y)))} onRemove={() => onChange(list.filter((_, j) => j !== i))} />
      ))}
      <button type="button" className="tonal start-remove" onClick={() => onChange([...list, { ...blank(), last_name: lastName }])}>
        <Icon name="add" />
        {add}
      </button>
    </section>
  )
}
