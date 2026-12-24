import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { claudeStatus, openLink } from '../lib/api'
import { useChanged } from '../lib/dialogs'
import { fullName } from '../lib/family'
import { MAX_RUNNING, planText, previewResearch, startResearch, type Dossier, type ResearchDepth, type ResearchGoal } from '../lib/research'
import { useResearch } from '../lib/ResearchContext'
import { useTree } from '../lib/TreeContext'
import Icon from './Icon'
import Modal from './Modal'
import { useUi } from './ui'

const GOALS: Array<{ value: ResearchGoal; label: string }> = [
  { value: 'parents', label: 'Ses parents' },
  { value: 'conjoint', label: 'Son mariage' },
  { value: 'vie', label: 'Sa vie' },
]

const DEPTHS: Array<{ value: ResearchDepth; label: string; help: string }> = [
  { value: 'rapide', label: 'Rapide', help: 'Une seule recherche, une minute ou deux.' },
  { value: 'approfondie', label: 'Approfondie', help: 'Jusqu’à trois enquêteurs en parallèle, chacun sur sa piste. Consomme deux à trois fois plus.' },
]

/** Claude Code manque sur cet ordinateur : ce qu'il faut faire. */
export function InstallHelp() {
  const { snackbar } = useUi()
  return (
    <div className="notice">
      <Icon name="info" />
      <div>
        <strong>Il manque Claude Code sur cet ordinateur</strong>
        <p>
          L’application s’en sert pour chercher, avec votre abonnement Claude. Installez-le, connectez-vous une fois avec votre
          compte, puis relancez l’application.
        </p>
        <button className="text" onClick={() => openLink('https://code.claude.com/docs/fr/quickstart').catch((e: Error) => snackbar(e.message))}>
          <Icon name="open" />
          Comment l’installer
        </button>
      </div>
    </div>
  )
}

/** Avant de lancer : la question, et le texte exact qui part vers l'IA. */
export default function ResearchDialog({ personId, onClose }: { personId: string; onClose: () => void }) {
  const { data, index } = useTree()
  const { runs, running, put } = useResearch()
  const navigate = useNavigate()
  const treeUrl = `/arbre/${data.tree.id}`
  const person = index.byId.get(personId)
  const [goal, setGoal] = useState<ResearchGoal>('parents')
  const [depth, setDepth] = useState<ResearchDepth>('rapide')
  const [extra, setExtra] = useState('')
  const unsaved = useChanged(extra)
  const [dossier, setDossier] = useState<Dossier | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [installed, setInstalled] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    claudeStatus().then((c) => live && setInstalled(!!c))
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    let live = true
    previewResearch(data.tree.id, personId, goal)
      .then((d) => live && (setDossier(d), setRefused(null)))
      .catch((e: Error) => live && (setDossier(null), setRefused(e.message)))
    return () => {
      live = false
    }
  }, [data, personId, goal])

  if (!person) return null

  // la dernière consommation connue, si la limite n'est pas repartie de zéro depuis
  const plan = runs.map((r) => planText(r.usage)).find(Boolean)

  async function launch() {
    if (!dossier) return
    setBusy(true)
    setError(null)
    try {
      put(await startResearch(data.tree.id, personId, goal, depth, dossier.text, extra))
      onClose()
      navigate(`${treeUrl}/recherches?onglet=ia`)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal title={`Chercher avec l’IA : ${fullName(person)}`} onClose={onClose} wide unsaved={unsaved} busy={busy}>
      {refused ? (
        <>
          <p>{refused}</p>
          <div className="form-actions">
            <button className="text" onClick={onClose}>Fermer</button>
            <button className="primary" onClick={() => (onClose(), navigate(`${treeUrl}/personne/${personId}`))}>
              <Icon name="person" />
              Voir sa fiche
            </button>
          </div>
        </>
      ) : (
        <div className="stack">
          {installed === false && <InstallHelp />}
          <div className="field">
            <span id="ia-goal">Que cherchez-vous ?</span>
            <div className="segmented" role="radiogroup" aria-labelledby="ia-goal">
              {GOALS.map((g) => (
                <button key={g.value} role="radio" aria-checked={goal === g.value} className={goal === g.value ? 'on' : ''} onClick={() => setGoal(g.value)}>
                  {goal === g.value && <Icon name="check" size={18} />}
                  {g.label}
                </button>
              ))}
            </div>
            {goal === 'vie' && <p className="supporting-text">Naissance, décès et métier.</p>}
          </div>

          <div className="field">
            <span id="ia-depth">Quelle recherche ?</span>
            <div className="view-choice" role="radiogroup" aria-labelledby="ia-depth">
              {DEPTHS.map((d) => (
                <button key={d.value} role="radio" aria-checked={depth === d.value} className={depth === d.value ? 'on' : ''} onClick={() => setDepth(d.value)}>
                  <span className="view-choice-mark">{depth === d.value && <Icon name="check" size={20} />}</span>
                  <span>
                    {d.label}
                    <small>{d.help}</small>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <label className="field">
            <span>Ce que vous savez d’autre (facultatif)</span>
            <textarea rows={2} value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="ex. Il était meunier, la famille venait peut-être d’Auvergne" />
            <small className="supporting-text">Ce texte part aussi. N’y écrivez rien sur une personne vivante.</small>
          </label>

          <section className="ia-sent" aria-label="Ce qui part vers l’IA">
            <h3>Ce qui part vers l’IA</h3>
            <p className="ia-dossier">{dossier?.text ?? 'Lecture de la fiche…'}</p>
            <p className="supporting-text">
              {dossier && dossier.living_hidden > 0 && (
                <>
                  {dossier.living_hidden > 1 ? `${dossier.living_hidden} proches peut-être vivants restent` : 'Un proche peut-être vivant reste'} sur cet ordinateur.{' '}
                </>
              )}
              Les notes, les photos et les documents ne partent pas.
              {dossier?.insee && ' Le fichier public des décès de l’INSEE sera aussi consulté avec son nom.'}
            </p>
          </section>

          <p className="supporting-text">La recherche utilise votre abonnement Claude, sans frais en plus.{plan && ` ${plan}.`}</p>
          {running >= MAX_RUNNING && <p className="error-text">{MAX_RUNNING} recherches sont déjà en cours. Attendez la fin de l’une d’elles, ou arrêtez-la.</p>}
          {error && <p className="error-text" role="alert">{error}</p>}
          <div className="form-actions">
            <button className="text" onClick={onClose}>Annuler</button>
            <button className="primary" disabled={busy || !dossier || !installed || running >= MAX_RUNNING} onClick={() => void launch()}>
              <Icon name="search" />
              {busy ? 'Lancement…' : 'Lancer la recherche'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
