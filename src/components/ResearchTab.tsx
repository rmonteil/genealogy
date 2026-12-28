import LongText from './LongText'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { claudeStatus, openLink } from '../lib/api'
import { formatWhen } from '../lib/changes'
import { fullName, lifeSpan } from '../lib/family'
import { relationPhrase } from '../lib/leads'
import { personTarget } from '../lib/personShortcuts'
import {
  CHECK_LABELS,
  currentSteps,
  deleteResearch,
  duration,
  FACT_LABELS,
  factOps,
  foundName,
  keepPerson,
  KIND_LABELS,
  markKept,
  newFacts,
  planText,
  previewKeepPerson,
  siteOf,
  STATUS_LABELS,
  stepText,
  stopResearch,
  suggestions,
  usageText,
  type FoundFact,
  type FoundPerson,
  type ResearchRun,
  type WebSource,
} from '../lib/research'
import { researchAvailable, useResearch } from '../lib/ResearchContext'
import { searchLinks } from '../lib/searchLinks'
import { useTree } from '../lib/TreeContext'
import type { Person } from '../lib/types'
import Avatar from './Avatar'
import { useChangePreview } from './ChangePreview'
import Icon from './Icon'
import PersonPicker from './PersonPicker'
import ResearchDialog, { InstallHelp } from './ResearchDialog'
import { useUi } from './ui'

/** Onglet « Avec l'IA » de l'écran Recherches. `onKept` : une piste vient de rejoindre les hypothèses. */
export default function ResearchTab({ onKept }: { onKept: () => Promise<void> }) {
  const { data, index } = useTree()
  const { runs } = useResearch()
  const [picking, setPicking] = useState(false)
  const [target, setTarget] = useState<string | null>(null)
  const [installed, setInstalled] = useState<boolean | null>(null)
  const next = useMemo(() => suggestions(data, index, runs), [data, index, runs])

  useEffect(() => {
    let live = true
    claudeStatus().then((c) => live && setInstalled(!!c))
    return () => {
      live = false
    }
  }, [])

  if (!researchAvailable) {
    return (
      <div className="empty-state">
        <Icon name="search" size={48} />
        <h2>Sur un ordinateur seulement</h2>
        <p>La recherche avec l’IA se sert d’un programme installé sur l’ordinateur. Les pistes que vous y gardez vous suivront ici par la synchronisation ou la sauvegarde.</p>
      </div>
    )
  }

  return (
    <div className="ws-list">
      {installed === false && <InstallHelp />}
      <p className="supporting-text">
        L’IA cherche sur les pages publiques d’Internet et donne ses sources. Elle peut se tromper : tout reste à vérifier, et rien
        n’entre dans l’arbre sans votre accord. Elle ne cherche jamais une personne vivante.
      </p>
      <button className="fab" onClick={() => setPicking(true)}>
        <Icon name="search" />
        <span>Chercher une personne</span>
      </button>

      {next.length > 0 && (
        // repliée dès qu'il y a des recherches : le résultat attendu doit se voir sans défiler
        <details className="ia-details" open={runs.length === 0}>
          <summary>Pour remonter plus loin ({next.length})</summary>
          <p className="supporting-text">Vos ancêtres les plus proches à qui il manque un parent.</p>
          <ul className="list">
            {next.map((p) => (
              <li key={p.id}>
                <button className="list-item" {...personTarget(p.id)} onClick={() => setTarget(p.id)}>
                  <Avatar person={p} size={48} />
                  <span className="text">
                    <span className="headline">{fullName(p)}</span>
                    <span className="supporting">{['Chercher ses parents', lifeSpan(p)].filter(Boolean).join(' · ')}</span>
                  </span>
                  <Icon name="chevron-right" />
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {runs.length > 0 && <h2 className="section-title flush">Vos recherches</h2>}
      {runs.map((r, i) => (
        <RunCard key={r.id} run={r} latest={i === 0} onAgain={() => setTarget(r.person_id)} onKept={onKept} />
      ))}

      {picking && (
        <PersonPicker
          title="Qui voulez-vous chercher ?"
          currentId={data.tree.root_person_id ?? undefined}
          onPick={(id) => {
            setPicking(false)
            setTarget(id)
          }}
          onClose={() => setPicking(false)}
        />
      )}
      {target && <ResearchDialog personId={target} onClose={() => setTarget(null)} />}
    </div>
  )
}

/** L'heure, pour faire avancer « depuis 3 min » entre deux étapes. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(t)
  }, [active])
  return now
}

function RunCard({ run, latest, onAgain, onKept }: { run: ResearchRun; latest: boolean; onAgain: () => void; onKept: () => Promise<void> }) {
  const { data, index } = useTree()
  const { reload } = useResearch()
  const { confirm, snackbar } = useUi()
  const [stopping, setStopping] = useState(false)
  const active = run.status === 'en-cours'
  const now = useNow(active)
  const person = index.byId.get(run.person_id)
  const f = run.findings
  const facts = f && person ? newFacts(f, person) : []
  const found = (f?.persons.length ?? 0) + facts.length

  async function stop() {
    setStopping(true)
    try {
      await stopResearch(run.id)
    } catch (e) {
      snackbar((e as Error).message)
      setStopping(false)
    }
  }

  async function remove() {
    const ok = await confirm({
      title: 'Supprimer cette recherche ?',
      text: `« ${run.title} » et son résultat seront effacés. Ce que vous avez déjà gardé reste dans l’arbre et dans vos pistes.`,
      confirmLabel: 'Supprimer',
      danger: true,
    })
    if (!ok) return
    try {
      await deleteResearch(run.id)
      await reload()
    } catch (e) {
      snackbar((e as Error).message)
    }
  }

  const when = active ? `depuis ${duration(run.created_at, now)}` : `${formatWhen(run.created_at)}${run.ended_at ? `, ${duration(run.created_at, run.ended_at)}` : ''}`
  const usage = usageText(run.usage)
  const plan = planText(run.usage)

  return (
    <article className="card ws-card ia-run" aria-busy={active}>
      <header className="ws-card-head">
        <span className="ws-icon">
          <Icon name={active ? 'sync' : run.status === 'terminee' ? 'check' : 'info'} />
        </span>
        <div>
          <h2>{run.title}</h2>
          <p className="supporting-text">
            {STATUS_LABELS[run.status]} {active ? '' : '· '}{when}
            {run.depth === 'approfondie' && ' · approfondie'}
          </p>
        </div>
      </header>

      {active && (
        <ul className="ia-now" aria-live="polite">
          {run.steps.length === 0 && <li>L’IA démarre…</li>}
          {currentSteps(run.steps).map(({ agent, step }) => (
            <li key={agent}>
              {agent && <strong>{agent}</strong>}
              <span>{step ? stepText(step) : 'Commence…'}</span>
            </li>
          ))}
        </ul>
      )}
      {run.error && <p className="error-text">{run.error}</p>}
      {f && (
        <>
          <LongText text={f.summary} />
          <details className="ia-details" open={latest}>
            <summary>{found ? `Ce qui a été trouvé (${found})` : 'Où chercher ensuite'}</summary>
            <div className="ws-list">
              {f.persons.map((p, i) => (
                <FoundPersonCard key={i} run={run} found={p} index={i} subject={person} onKept={onKept} />
              ))}
              {facts.map(({ fact, key }) => <FactCard key={key} run={run} fact={fact} factKey={key} person={person!} />)}
              {f.living_hidden > 0 && <p className="supporting-text">{f.living_hidden > 1 ? `${f.living_hidden} personnes peut-être vivantes ont été retirées` : 'Une personne peut-être vivante a été retirée'} de la réponse.</p>}
              <ToOpen run={run} person={person} />
            </div>
          </details>
        </>
      )}

      {!active && (
        <details className="ia-details">
          <summary>Ce qui a été cherché et envoyé</summary>
          {f && f.dead_ends.length > 0 && (
            <>
              <h3>Cherché sans succès</h3>
              <ul>{f.dead_ends.map((d, i) => <li key={i}>{d}</li>)}</ul>
            </>
          )}
          {run.steps.length > 0 && (
            <>
              <h3>Étapes</h3>
              <ul>
                {run.steps.map((s, i) => (
                  <li key={i}>
                    {s.agent && <strong>{s.agent} : </strong>}
                    {stepText(s)}
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3>Envoyé à l’IA</h3>
          <p className="ia-dossier">{run.sent}</p>
        </details>
      )}
      {(usage || plan) && (
        <p className="supporting-text">
          {[usage && `Travail de l’IA : ${usage}.`, plan && `Votre abonnement : ${plan}.`].filter(Boolean).join(' ')}
        </p>
      )}

      <div className="form-actions">
        {active ? (
          <button onClick={() => void stop()} disabled={stopping}>
            <Icon name="cancel" />
            {stopping ? 'Arrêt…' : 'Arrêter'}
          </button>
        ) : (
          <>
            <button className="text danger" onClick={() => void remove()}>
              <Icon name="delete" />
              Supprimer
            </button>
            {person && (
              <Link className="button" to={`/arbre/${data.tree.id}/personne/${person.id}`}>
                <Icon name="person" />
                Voir sa fiche
              </Link>
            )}
            {person && (
              <button onClick={onAgain}>
                <Icon name="search" />
                Chercher encore
              </button>
            )}
          </>
        )}
      </div>
    </article>
  )
}

function FoundPersonCard({ run, found: p, index, subject, onKept }: { run: ResearchRun; found: FoundPerson; index: number; subject?: Person; onKept: () => Promise<void> }) {
  const { confirmChange } = useChangePreview()
  const { reload } = useResearch()
  const kept = run.kept.includes(`p${index}`)
  const life = [
    p.birth_date || p.birth_place ? `naissance : ${[p.birth_date, p.birth_place].filter(Boolean).join(', ')}` : '',
    p.death_date || p.death_place ? `décès : ${[p.death_date, p.death_place].filter(Boolean).join(', ')}` : '',
  ].filter(Boolean)

  async function keep() {
    const done = await confirmChange({
      title: `Garder ${foundName(p)} comme piste`,
      intro: 'Une piste n’entre pas dans l’arbre : elle s’y affiche en pointillé si vous le demandez, jusqu’à ce que vous la confirmiez ou l’écartiez.',
      confirmLabel: 'Garder comme piste',
      preview: () => previewKeepPerson(run.id, index),
      apply: () => keepPerson(run.id, index).then(() => true),
      doneText: 'Piste gardée. Elle est dans l’onglet Hypothèses.',
    })
    if (done) await Promise.all([reload(), onKept()])
  }

  return (
    <section className="ia-found">
      <p className="ia-role">Peut-être {relationPhrase(p.relation, subject ? fullName(subject) : 'cette personne')} · à vérifier</p>
      <h3>{foundName(p)}</h3>
      {life.length > 0 && <p>{life.join(' · ')}</p>}
      {p.why && <p>{p.why}</p>}
      {p.doubts && <p><strong>Ce qui reste douteux :</strong> {p.doubts}</p>}
      <SourceList sources={p.sources} />
      {kept ? <Kept text="Gardée dans vos pistes" /> : subject && <button className="tonal" onClick={() => void keep()}><Icon name="lightbulb" />Garder comme piste</button>}
    </section>
  )
}

function FactCard({ run, fact, factKey, person }: { run: ResearchRun; fact: FoundFact; factKey: string; person: Person }) {
  const { change } = useChangePreview()
  const { put } = useResearch()
  const { snackbar } = useUi()
  const before = String(person[fact.field]).trim()

  async function save() {
    const done = await change(`Fiche de ${fullName(person)}`, factOps(person, fact), {
      intro: 'La source est ajoutée aux notes, avec la mention « à vérifier ».',
      confirmLabel: 'Mettre sur la fiche',
    })
    if (!done) return
    try {
      put(await markKept(run.id, factKey))
    } catch (e) {
      snackbar((e as Error).message)
    }
  }

  return (
    <section className="ia-found">
      <p className="ia-role">{FACT_LABELS[fact.field]} · à vérifier</p>
      <h3>{fact.value}</h3>
      {before && <p>La fiche dit : {before}</p>}
      {fact.why && <p>{fact.why}</p>}
      <SourceList sources={fact.sources} />
      <button className="tonal" onClick={() => void save()}><Icon name="edit" />{before ? 'Remplacer sur la fiche' : 'Mettre sur la fiche'}</button>
    </section>
  )
}

const Kept = ({ text }: { text: string }) => (
  <p className="ia-kept">
    <Icon name="check" size={20} />
    {text}
  </p>
)

function SourceList({ sources }: { sources: WebSource[] }) {
  return (
    <ul className="ia-sources">
      {sources.map((s, i) => (
        <li key={i}>
          <OpenPage title={s.title || siteOf(s.url)} url={s.url} />
          {s.extract && <blockquote>« {s.extract} »</blockquote>}
          <p className={s.check === 'inconnue' ? 'ia-check ia-unknown' : 'ia-check'}>
            <Icon name={s.check === 'ouverte' ? 'check' : 'warning'} size={18} />
            {KIND_LABELS[s.kind]} · {CHECK_LABELS[s.check]}
          </p>
        </li>
      ))}
    </ul>
  )
}

function OpenPage({ title, url }: { title: string; url: string }) {
  const { snackbar } = useUi()
  return (
    <button className="text ia-link" title={url} onClick={() => openLink(url).catch((e: Error) => snackbar(e.message))}>
      <Icon name="open" />
      <span>
        {title} <small>{siteOf(url)}</small>
      </span>
    </button>
  )
}

/** Là où l'IA ne va pas : la personne ouvre la page dans son navigateur, avec son compte s'il en faut un. */
function ToOpen({ run, person }: { run: ResearchRun; person?: Person }) {
  const { data } = useTree()
  const pages = run.findings?.to_open ?? []
  const links = person ? searchLinks(person) : []
  if (!pages.length && !links.length) return null
  return (
    <section className="ia-found ia-open">
      <h3>À ouvrir vous-même</h3>
      <p className="supporting-text">L’IA n’a pas accès à ces pages : il faut un compte, accepter des conditions ou regarder des images.</p>
      <ul className="ia-sources">
        {pages.map((p, i) => (
          <li key={i}>
            <OpenPage title={p.title || siteOf(p.url)} url={p.url} />
            {p.why && <p>{p.why}</p>}
          </li>
        ))}
        {links.map((l) => (
          <li key={l.site}>
            <OpenPage title={`Chercher ${fullName(person)} sur ${l.site}`} url={l.url} />
          </li>
        ))}
      </ul>
      {person && (
        <p>
          Vous avez trouvé l’acte ? Enregistrez son image, ajoutez-la dans les documents de{' '}
          <Link to={`/arbre/${data.tree.id}/personne/${person.id}`}>sa fiche</Link>, puis choisissez « Lire l’acte ».
        </p>
      )}
    </section>
  )
}
