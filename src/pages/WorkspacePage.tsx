import LongText from '../components/LongText'
import { useChangePreview } from '../components/ChangePreview'
import { useChanged } from '../lib/dialogs'
import { previewValidateHypothesis } from '../lib/changes'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { DismissDialog, LeadDialog, refreshLeads } from '../components/leads'
import type { IconName } from '../components/icons'
import Modal from '../components/Modal'
import { personLabel } from '../components/PersonCard'
import PersonPicker from '../components/PersonPicker'
import PersonSearch from '../components/PersonSearch'
import ResearchTab from '../components/ResearchTab'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import {
  addCandidate,
  attachFind,
  createFind,
  createHypothesis,
  deleteCandidate,
  deleteDocument,
  deleteFind,
  deleteHypothesis,
  guessKind,
  loadWorkspace,
  MAX_FILE_MB,
  openDocument,
  openLink,
  restoreLead,
  thumbnailUrl,
  updateCandidate,
  updateFind,
  updateHypothesis,
  uploadDocument,
  validateHypothesis,
} from '../lib/api'
import { familyName, fullName, lifeSpan } from '../lib/family'
import { openLeads, relationPhrase, type Lead } from '../lib/leads'
import { personTarget } from '../lib/personShortcuts'
import { useResearch } from '../lib/ResearchContext'
import { useTree } from '../lib/TreeContext'
import type { Candidate, Find, FindKind, Hypothesis, HypothesisStatus, Person, Dismissal, Relation, Sex, Workspace } from '../lib/types'

// ---------------------------------------------------------------------
// Libellés
// ---------------------------------------------------------------------
const findKinds: Record<FindKind, { label: string; icon: IconName }> = {
  note: { label: 'Note', icon: 'note' },
  lien: { label: 'Lien', icon: 'link' },
  document: { label: 'Document', icon: 'attach' },
}

const relationLabels: Record<Relation, string> = {
  pere: 'Son père',
  mere: 'Sa mère',
  conjoint: 'Son conjoint ou sa conjointe',
  enfant: 'Un de ses enfants',
  autre: 'Autre chose',
}

const statusLabels: Record<HypothesisStatus, string> = {
  ouverte: 'En cours',
  validee: 'Résolue',
  abandonnee: 'Abandonnée',
}

const dateFr = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })

function candidateName(c: Candidate, byId: Map<string, Person>): string {
  const p = c.person_id ? byId.get(c.person_id) : undefined
  if (p) return fullName(p)
  return [c.first_names, c.last_name].filter(Boolean).join(' ').trim() || 'Sans nom'
}

function candidateDetails(c: Candidate): string {
  const birth = [c.birth_date, c.birth_place].filter(Boolean).join(', ')
  const death = [c.death_date, c.death_place].filter(Boolean).join(', ')
  return [birth && `naissance : ${birth}`, death && `décès : ${death}`].filter(Boolean).join(' · ')
}

// ---------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------
type Tab = 'trouvailles' | 'hypotheses' | 'ia'

export default function WorkspacePage() {
  const { data, reload: reloadTree } = useTree()
  const [ws, setWs] = useState<Workspace | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { running } = useResearch()
  const [params, setParams] = useSearchParams()
  const [chosen, setChosen] = useState<Tab>(() => (sessionStorage.getItem('workspace.tab') as Tab) || 'trouvailles')
  // « ?onglet=ia » : on arrive d'une recherche lancée ou terminée
  const tab: Tab = params.get('onglet') === 'ia' ? 'ia' : chosen
  const [dialog, setDialog] = useState<
    | null
    | { type: 'find'; find?: Find }
    | { type: 'attach'; find: Find }
    | { type: 'hypothesis'; hypothesis?: Hypothesis }
    | { type: 'candidate'; hypothesis: Hypothesis; candidate?: Candidate }
  >(null)

  const reload = useCallback(async () => {
    try {
      setWs(await loadWorkspace(data.tree.id))
      // l'arbre et le clic droit montrent aussi les pistes
      refreshLeads()
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [data.tree.id])

  useEffect(() => {
    void reload()
  }, [reload])

  const choose = (t: Tab) => {
    setChosen(t)
    sessionStorage.setItem('workspace.tab', t)
    if (params.has('onglet')) setParams({}, { replace: true })
  }

  const reloadAll = async () => {
    await Promise.all([reload(), reloadTree()])
  }

  if (error) return <main className="page"><p className="error-text">Impossible de charger l’espace de travail : {error}</p></main>
  if (!ws) {
    return (
      <>
        <TopAppBar title="Recherches" />
        <main className="page loading">Chargement…</main>
      </>
    )
  }

  const openCount = ws.hypotheses.filter((h) => h.status === 'ouverte').length

  return (
    <>
      <TopAppBar title="Recherches" />
      <main className="page narrow workspace">
        {tab !== 'ia' && <p className="supporting-text">
          Déposez ici ce que vous trouvez avant de savoir où le ranger, et notez vos hésitations. Quand c’est clair, rangez
          la trouvaille sur la fiche d’une personne, ou choisissez la bonne piste pour la faire entrer dans l’arbre.
        </p>}
        <div className="segmented" role="tablist" aria-label="Contenu de l’espace de travail">
          <button role="tab" aria-selected={tab === 'trouvailles'} className={tab === 'trouvailles' ? 'on' : ''} onClick={() => choose('trouvailles')}>
            {tab === 'trouvailles' && <Icon name="check" size={18} />}
            Trouvailles ({ws.finds.length})
          </button>
          <button role="tab" aria-selected={tab === 'hypotheses'} className={tab === 'hypotheses' ? 'on' : ''} onClick={() => choose('hypotheses')}>
            {tab === 'hypotheses' && <Icon name="check" size={18} />}
            Hypothèses ({openCount})
          </button>
          <button role="tab" aria-selected={tab === 'ia'} className={tab === 'ia' ? 'on' : ''} onClick={() => choose('ia')}>
            {tab === 'ia' && <Icon name="check" size={18} />}
            Avec l’IA{running > 0 && ` (${running} en cours)`}
          </button>
        </div>

        {tab === 'ia' ? (
          <ResearchTab onKept={reload} />
        ) : tab === 'trouvailles' ? (
          <FindList
            ws={ws}
            onEdit={(f) => setDialog({ type: 'find', find: f })}
            onAttach={(f) => setDialog({ type: 'attach', find: f })}
            onChanged={reloadAll}
          />
        ) : (
          <HypothesisList
            ws={ws}
            onEdit={(h) => setDialog({ type: 'hypothesis', hypothesis: h })}
            onAddCandidate={(h) => setDialog({ type: 'candidate', hypothesis: h })}
            onEditCandidate={(h, c) => setDialog({ type: 'candidate', hypothesis: h, candidate: c })}
            onChanged={reloadAll}
          />
        )}
      </main>

      {tab !== 'ia' && <button className="fab" onClick={() => setDialog(tab === 'trouvailles' ? { type: 'find' } : { type: 'hypothesis' })}>
        <Icon name="add" />
        <span>{tab === 'trouvailles' ? 'Ajouter une trouvaille' : 'Nouvelle hypothèse'}</span>
      </button>}

      {dialog?.type === 'find' && (
        <FindDialog find={dialog.find} hypotheses={ws.hypotheses} onClose={() => setDialog(null)} onSaved={reloadAll} />
      )}
      {dialog?.type === 'attach' && <AttachDialog find={dialog.find} onClose={() => setDialog(null)} onDone={reloadAll} />}
      {dialog?.type === 'hypothesis' && (
        <HypothesisDialog
          hypothesis={dialog.hypothesis}
          onClose={() => setDialog(null)}
          onSaved={async (h, isNew) => {
            await reload()
            choose('hypotheses')
            // une nouvelle hypothèse appelle tout de suite sa première piste
            setDialog(isNew ? { type: 'candidate', hypothesis: h } : null)
          }}
        />
      )}
      {dialog?.type === 'candidate' && (
        <CandidateDialog
          hypothesis={dialog.hypothesis}
          candidate={dialog.candidate}
          onClose={() => setDialog(null)}
          onSaved={async () => {
            setDialog(null)
            await reload()
          }}
        />
      )}
    </>
  )
}

// ---------------------------------------------------------------------
// Trouvailles
// ---------------------------------------------------------------------
function FindList({ ws, onEdit, onAttach, onChanged }: { ws: Workspace; onEdit: (f: Find) => void; onAttach: (f: Find) => void; onChanged: () => Promise<void> }) {
  if (!ws.finds.length) {
    return (
      <div className="empty-state">
        <Icon name="note" size={48} />
        <h2>Aucune trouvaille pour le moment</h2>
        <p>Une note prise aux archives, l’adresse d’une page internet, la photo d’un registre… Ajoutez-la ici, vous la rangerez plus tard.</p>
      </div>
    )
  }
  return (
    <ul className="ws-list">
      {ws.finds.map((f) => (
        <li key={f.id}>
          <FindCard find={f} hypothesis={ws.hypotheses.find((h) => h.id === f.hypothesis_id)} onEdit={() => onEdit(f)} onAttach={() => onAttach(f)} onChanged={onChanged} />
        </li>
      ))}
    </ul>
  )
}

function FindCard({ find, hypothesis, onEdit, onAttach, onChanged }: { find: Find; hypothesis?: Hypothesis; onEdit: () => void; onAttach: () => void; onChanged: () => Promise<void> }) {
  const { data } = useTree()
  const { confirm, snackbar } = useUi()
  const doc = find.document_id ? data.documents.find((d) => d.id === find.document_id) : undefined
  const isImage = doc?.mime_type.startsWith('image/')
  const title = find.title || doc?.title || 'Sans titre'

  async function remove() {
    const ok = await confirm({
      title: 'Supprimer cette trouvaille ?',
      text: doc
        ? `« ${title} » sera supprimée, ainsi que son document s’il n’est rangé sur aucune fiche.`
        : `« ${title} » sera définitivement supprimée.`,
      confirmLabel: 'Supprimer',
      danger: true,
    })
    if (!ok) return
    try {
      await deleteFind(find.id)
      await onChanged()
      snackbar('Trouvaille supprimée.')
    } catch (e) {
      snackbar((e as Error).message)
    }
  }

  return (
    <article className="card ws-card">
      <header className="ws-card-head">
        <span className="ws-icon">
          <Icon name={findKinds[find.kind].icon} />
        </span>
        <div>
          <h2>{title}</h2>
          <p className="supporting-text">
            {findKinds[find.kind].label} · ajoutée le {dateFr(find.created_at)}
          </p>
        </div>
      </header>
      {doc && (
        <button className="ws-doc" onClick={() => openDocument(doc).catch((e: Error) => snackbar(e.message))} title="Ouvrir avec l’ordinateur">
          {isImage ? <img src={thumbnailUrl(doc.storage_path, 640)} alt="" loading="lazy" decoding="async" /> : <Icon name={doc.mime_type === 'application/pdf' ? 'pdf' : 'attach'} size={40} />}
          <span>Ouvrir le document</span>
        </button>
      )}
      {find.content && <LongText text={find.content} fold={600} />}
      {find.url && (
        <button className="text ws-url" onClick={() => openLink(find.url).catch((e: Error) => snackbar(e.message))}>
          <Icon name="open" />
          <span>{find.url}</span>
        </button>
      )}
      {(find.source || hypothesis) && (
        <dl className="facts">
          {find.source && (
            <>
              <dt>Trouvé où</dt>
              <dd>{find.source}</dd>
            </>
          )}
          {hypothesis && (
            <>
              <dt>Hypothèse</dt>
              <dd>{hypothesis.title}</dd>
            </>
          )}
        </dl>
      )}
      <div className="form-actions">
        <button className="text danger" onClick={remove}>
          <Icon name="delete" />
          Supprimer
        </button>
        <button onClick={onEdit}>
          <Icon name="edit" />
          Modifier
        </button>
        <button className="primary" onClick={onAttach}>
          <Icon name="person" />
          Ranger sur une fiche
        </button>
      </div>
    </article>
  )
}

function FindDialog({ find, hypotheses, onClose, onSaved }: { find?: Find; hypotheses: Hypothesis[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const { data } = useTree()
  const { snackbar } = useUi()
  const [kind, setKind] = useState<FindKind>(find?.kind ?? 'note')
  const [title, setTitle] = useState(find?.title ?? '')
  const [content, setContent] = useState(find?.content ?? '')
  const [url, setUrl] = useState(find?.url ?? '')
  const [source, setSource] = useState(find?.source ?? '')
  const [hypothesisId, setHypothesisId] = useState(find?.hypothesis_id ?? '')
  const [file, setFile] = useState<File | null>(null)
  const unsaved = useChanged([title, content, url, source, hypothesisId, file?.name])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const open = hypotheses.filter((h) => h.status === 'ouverte' || h.id === find?.hypothesis_id)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const cleanUrl = url.trim() && !/^https?:\/\//i.test(url.trim()) ? `https://${url.trim()}` : url.trim()
    if (!find) {
      if (kind === 'lien' && !cleanUrl) return setError('Collez l’adresse de la page.')
      if (kind === 'document' && !file) return setError('Choisissez un fichier.')
      if (kind === 'note' && !title.trim() && !content.trim()) return setError('Écrivez au moins un titre ou un texte.')
    }
    setBusy(true)
    try {
      const values = { title: title.trim(), content, url: cleanUrl, source: source.trim(), hypothesis_id: hypothesisId || null }
      if (find) {
        await updateFind(find.id, values)
      } else if (kind === 'document' && file) {
        const docTitle = title.trim() || file.name.replace(/\.[^.]+$/, '')
        const doc = await uploadDocument(data.tree.id, file, { title: docTitle, kind: guessKind(file), description: content }, [])
        try {
          await createFind(data.tree.id, { ...values, title: docTitle, kind, document_id: doc.id })
        } catch (err) {
          await deleteDocument(doc).catch(() => {})
          throw err
        }
      } else {
        await createFind(data.tree.id, { ...values, kind })
      }
      await onSaved()
      snackbar(find ? 'Trouvaille modifiée.' : 'Trouvaille ajoutée.')
      onClose()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal title={find ? 'Modifier la trouvaille' : 'Ajouter une trouvaille'} onClose={onClose} wide unsaved={unsaved} busy={busy}>
      <form className="stack" onSubmit={submit}>
        {!find && (
          <div className="segmented" role="radiogroup" aria-label="Type de trouvaille">
            {(Object.keys(findKinds) as FindKind[]).map((k) => (
              <button type="button" key={k} role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
                {kind === k && <Icon name="check" size={18} />}
                {findKinds[k].label}
              </button>
            ))}
          </div>
        )}
        {kind === 'document' && !find && (
          <div className="ws-file">
            <button type="button" className="tonal" onClick={() => input.current?.click()}>
              <Icon name="upload" />
              {file ? 'Choisir un autre fichier' : 'Choisir un fichier'}
            </button>
            <span className="supporting-text">{file ? file.name : `Photo, acte scanné (PDF), lettre… jusqu’à ${MAX_FILE_MB} Mo.`}</span>
            <input
              ref={input}
              type="file"
              hidden
              accept="image/*,application/pdf,.txt,.doc,.docx,.odt,.rtf"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null
                e.target.value = ''
                if (f && f.size > MAX_FILE_MB * 1024 * 1024) return setError(`Fichier trop lourd (${MAX_FILE_MB} Mo maximum).`)
                setFile(f)
                if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ''))
              }}
            />
          </div>
        )}
        <label className="field">
          <span>Titre</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="ex. Recensement de 1906 à Aurillac" autoFocus={kind !== 'document'} />
        </label>
        {kind === 'lien' && (
          <label className="field">
            <span>Adresse de la page</span>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" inputMode="url" />
          </label>
        )}
        <label className="field">
          <span>{kind === 'note' ? 'Votre note' : 'Ce que vous en retenez (facultatif)'}</span>
          <textarea rows={kind === 'note' ? 6 : 3} value={content} onChange={(e) => setContent(e.target.value)} />
        </label>
        <div className="grid-2">
          <label className="field">
            <span>Trouvé où ? (facultatif)</span>
            <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="ex. Archives du Cantal, cousine Hélène…" />
          </label>
          {open.length > 0 && (
            <label className="field">
              <span>Pour une hypothèse ? (facultatif)</span>
              <select value={hypothesisId} onChange={(e) => setHypothesisId(e.target.value)}>
                <option value="">Aucune</option>
                {open.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {error && <p className="error-text" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" className="text" onClick={onClose}>
            Annuler
          </button>
          <button className="primary" disabled={busy}>
            {busy ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function AttachDialog({ find, onClose, onDone }: { find: Find; onClose: () => void; onDone: () => Promise<void> }) {
  const { index } = useTree()
  const { snackbar } = useUi()
  const [personId, setPersonId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const person = index.byId.get(personId)

  async function attach() {
    if (!person) return
    setBusy(true)
    try {
      await attachFind(find.id, person.id)
      await onDone()
      snackbar(`Rangé sur la fiche de ${fullName(person)}.`)
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal title="Ranger sur la fiche d’une personne" onClose={onClose} unsaved={personId !== ''} busy={busy}>
      <div className="stack">
        <p className="supporting-text">
          {find.kind === 'document'
            ? 'Le document rejoindra les documents de la personne. La trouvaille quittera l’espace de travail.'
            : 'Le texte sera ajouté aux notes de la personne. La trouvaille quittera l’espace de travail.'}
        </p>
        {person ? (
          <div className="ws-picked">
            <Icon name="person" />
            <span className="text">
              <strong>{fullName(person)}</strong>
              <span className="supporting-text"> {lifeSpan(person)}</span>
            </span>
            <button className="text" onClick={() => setPersonId('')}>
              Changer
            </button>
          </div>
        ) : (
          <PersonSearch onPick={setPersonId} />
        )}
        {error && <p className="error-text" role="alert">{error}</p>}
        <div className="form-actions">
          <button className="text" onClick={onClose}>
            Annuler
          </button>
          <button className="primary" disabled={!person || busy} onClick={attach}>
            {person ? `Ranger sur la fiche de ${fullName(person)}` : 'Choisissez une personne'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------
// Hypothèses
// ---------------------------------------------------------------------
interface HypothesisListProps {
  ws: Workspace
  onEdit: (h: Hypothesis) => void
  onAddCandidate: (h: Hypothesis) => void
  onEditCandidate: (h: Hypothesis, c: Candidate) => void
  onChanged: () => Promise<void>
}

function HypothesisList({ ws, ...rest }: HypothesisListProps) {
  const [showClosed, setShowClosed] = useState(false)
  const open = ws.hypotheses.filter((h) => h.status === 'ouverte')
  const closed = ws.hypotheses.filter((h) => h.status !== 'ouverte')
  const { index } = useTree()
  const leads = useMemo(() => new Map(openLeads(ws, index).map((l) => [l.id, l])), [ws, index])
  const dismissals = useMemo(() => new Map(ws.dismissals.map((d) => [d.candidate_id, d])), [ws])
  const card = (h: Hypothesis) => (
    <li key={h.id}>
      <HypothesisCard
        hypothesis={h}
        candidates={ws.candidates.filter((c) => c.hypothesis_id === h.id)}
        finds={ws.finds.filter((f) => f.hypothesis_id === h.id)}
        leads={leads}
        dismissals={dismissals}
        {...rest}
      />
    </li>
  )
  return (
    <>
      {open.length ? (
        <ul className="ws-list">{open.map(card)}</ul>
      ) : (
        <div className="empty-state">
          <Icon name="lightbulb" size={48} />
          <h2>Aucune hypothèse en cours</h2>
          <p>
            Vous hésitez entre deux personnes pour une place dans l’arbre ? Notez la question et chaque piste, avec ce qui
            plaide pour ou contre. Le jour où vous êtes sûr, un clic la fait entrer dans l’arbre.
          </p>
        </div>
      )}
      {closed.length > 0 && (
        <>
          <button className="text ws-toggle" onClick={() => setShowClosed((v) => !v)}>
            {showClosed ? 'Masquer' : 'Afficher'} les hypothèses résolues ou abandonnées ({closed.length})
          </button>
          {showClosed && <ul className="ws-list">{closed.map(card)}</ul>}
        </>
      )}
    </>
  )
}

function HypothesisCard({
  hypothesis: h,
  candidates,
  finds,
  leads,
  dismissals,
  onEdit,
  onAddCandidate,
  onEditCandidate,
  onChanged,
}: Omit<HypothesisListProps, 'ws'> & { hypothesis: Hypothesis; candidates: Candidate[]; finds: Find[]; leads: Map<string, Lead>; dismissals: Map<string, Dismissal> }) {
  const { index } = useTree()
  const { confirm, snackbar } = useUi()
  const { confirmChange } = useChangePreview()
  const navigate = useNavigate()
  const subject = h.person_id ? index.byId.get(h.person_id) : undefined
  const isOpen = h.status === 'ouverte'
  const phrase = subject ? relationPhrase(h.relation, fullName(subject)) : ''

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn()
      await onChanged()
      if (done) snackbar(done)
    } catch (e) {
      snackbar((e as Error).message)
    }
  }

  /** fiche d'une piste, ou fenêtre pour l'écarter */
  const [opened, setOpened] = useState<{ lead: Lead } | { dismiss: Candidate } | null>(null)
  const closeAndReload = () => {
    setOpened(null)
    void onChanged()
  }

  async function choose(c: Candidate) {
    // sa fiche dit ce qu'il manque pour la prouver, et demande l'autre parent d'un enfant
    const lead = leads.get(c.id)
    if (lead) return setOpened({ lead })
    const name = candidateName(c, index.byId)
    const added = !c.person_id
    let text = added ? `${name} sera ajouté(e) à l’arbre` : `${name} est déjà dans l’arbre`
    text += phrase ? (added ? ` comme ${phrase}.` : ` et deviendra ${phrase}.`) : '.'
    if (finds.some((f) => f.document_id)) text += ' Les documents liés à cette hypothèse rejoindront sa fiche.'
    const r = await confirmChange({
      title: `Retenir ${name}`,
      intro: text,
      confirmLabel: 'Valider',
      doneText: 'Hypothèse validée : l’arbre est à jour.',
      preview: () => previewValidateHypothesis(h.id, c.id),
      apply: () => validateHypothesis(h.id, c.id),
    })
    if (r !== null) await onChanged()
  }

  async function removeCandidate(c: Candidate) {
    const ok = await confirm({
      title: 'Supprimer cette piste ?',
      text: `« ${candidateName(c, index.byId)} » et ses indices seront supprimés. Si vous l’écartez, au lieu de la supprimer, la raison reste écrite.`,
      confirmLabel: 'Supprimer',
      danger: true,
    })
    if (ok) await act(() => deleteCandidate(c.id), 'Piste supprimée.')
  }

  async function remove() {
    const ok = await confirm({
      title: 'Supprimer cette hypothèse ?',
      text: 'Ses pistes seront supprimées. Les trouvailles liées restent dans l’espace de travail, et l’arbre ne change pas.',
      confirmLabel: 'Supprimer',
      danger: true,
    })
    if (ok) await act(() => deleteHypothesis(h.id), 'Hypothèse supprimée.')
  }

  return (
    <article className={`card ws-card${isOpen ? '' : ' closed'}`}>
      <header className="ws-card-head" {...(subject && personTarget(subject.id))}>
        <span className="ws-icon">
          <Icon name={h.status === 'validee' ? 'validate' : h.status === 'abandonnee' ? 'cancel' : 'lightbulb'} />
        </span>
        <div>
          <h2>{h.title}</h2>
          <p className="supporting-text">
            {statusLabels[h.status]}
            {phrase && (isOpen ? ` · on cherche ${phrase}` : ` · ${phrase}`)}
          </p>
        </div>
      </header>
      {h.notes && (
        <>
          <h3 className="ws-subtitle">Ce qu’il manque pour trancher</h3>
          <LongText text={h.notes} fold={600} />
        </>
      )}

      <h3 className="ws-subtitle">Pistes ({candidates.length})</h3>
      {candidates.length === 0 && <p className="supporting-text">Aucune piste pour l’instant.</p>}
      <ul className="ws-candidates">
        {candidates.map((c) => {
          const chosen = h.chosen_candidate_id === c.id
          const inTree = c.person_id ? index.byId.get(c.person_id) : undefined
          const dismissed = dismissals.get(c.id)
          const details = inTree ? lifeSpan(inTree) : candidateDetails(c)
          return (
            <li key={c.id} className={chosen ? 'chosen' : dismissed ? 'dismissed' : ''}>
              <div className="ws-candidate-text" {...(inTree && personTarget(inTree.id))}>
                <strong>{candidateName(c, index.byId)}</strong>
                {chosen && <span className="ws-badge">Retenue</span>}
                {dismissed && <span className="ws-badge muted">Écartée</span>}
                {inTree && !chosen && <span className="ws-badge muted">Déjà dans l’arbre</span>}
                {details && <span className="supporting-text">{details}</span>}
                {dismissed?.reason && (
                  <p>
                    <strong>Écartée parce que : </strong>
                    {dismissed.reason}
                  </p>
                )}
                {c.arguments && <LongText text={c.arguments} fold={600} />}
              </div>
              <div className="ws-candidate-actions">
                {dismissed ? (
                  <>
                    <button className="icon-button" title="Supprimer cette piste" aria-label={`Supprimer la piste ${candidateName(c, index.byId)}`} onClick={() => removeCandidate(c)}>
                      <Icon name="delete" />
                    </button>
                    <button onClick={() => act(() => restoreLead(c.id), 'Piste reprise.')}>
                      <Icon name="undo" />
                      Reprendre
                    </button>
                  </>
                ) : (
                  isOpen && (
                    <>
                      <button className="icon-button" title="Supprimer cette piste" aria-label={`Supprimer la piste ${candidateName(c, index.byId)}`} onClick={() => removeCandidate(c)}>
                        <Icon name="delete" />
                      </button>
                      <button className="icon-button" title="Modifier" aria-label={`Modifier la piste ${candidateName(c, index.byId)}`} onClick={() => onEditCandidate(h, c)}>
                        <Icon name="edit" />
                      </button>
                      <button onClick={() => setOpened({ dismiss: c })}>
                        <Icon name="cancel" />
                        Écarter
                      </button>
                      <button className="tonal" onClick={() => choose(c)}>
                        <Icon name="validate" />
                        C’est la bonne
                      </button>
                    </>
                  )
                )}
                {chosen && inTree && (
                  <button className="tonal" onClick={() => navigate(`/arbre/${h.tree_id}/personne/${inTree.id}`)}>
                    <Icon name="person" />
                    Voir la fiche
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      {finds.length > 0 && (
        <>
          <h3 className="ws-subtitle">Trouvailles liées</h3>
          <ul className="ws-linked">
            {finds.map((f) => (
              <li key={f.id}>
                <Icon name={findKinds[f.kind].icon} size={20} />
                {f.title || 'Sans titre'}
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="form-actions">
        <button className="text danger" onClick={remove}>
          <Icon name="delete" />
          Supprimer
        </button>
        {isOpen ? (
          <>
            <button className="text" onClick={() => act(() => updateHypothesis(h.id, { status: 'abandonnee' }), 'Hypothèse abandonnée.')}>
              <Icon name="cancel" />
              Abandonner
            </button>
            <button onClick={() => onEdit(h)}>
              <Icon name="edit" />
              Modifier
            </button>
            <button className="primary" onClick={() => onAddCandidate(h)}>
              <Icon name="add" />
              Ajouter une piste
            </button>
          </>
        ) : (
          <button onClick={() => act(() => updateHypothesis(h.id, { status: 'ouverte' }), 'Hypothèse rouverte.')}>
            <Icon name="undo" />
            Rouvrir
          </button>
        )}
      </div>
      {!isOpen && h.status === 'validee' && (
        <p className="supporting-text">Rouvrir l’hypothèse ne retire pas la personne de l’arbre : faites-le depuis sa fiche si besoin.</p>
      )}
      {opened && 'lead' in opened && <LeadDialog lead={opened.lead} onClose={closeAndReload} />}
      {opened && 'dismiss' in opened && (
        <DismissDialog candidateId={opened.dismiss.id} name={candidateName(opened.dismiss, index.byId)} onClose={() => setOpened(null)} onDone={closeAndReload} />
      )}
    </article>
  )
}

function HypothesisDialog({ hypothesis, onClose, onSaved }: { hypothesis?: Hypothesis; onClose: () => void; onSaved: (h: Hypothesis, isNew: boolean) => Promise<void> }) {
  const { data, index } = useTree()
  const { snackbar } = useUi()
  const [personId, setPersonId] = useState(hypothesis?.person_id ?? '')
  const [relation, setRelation] = useState<Relation>(hypothesis?.relation ?? 'pere')
  const [title, setTitle] = useState(hypothesis?.title ?? '')
  const [notes, setNotes] = useState(hypothesis?.notes ?? '')
  const unsaved = useChanged([personId, relation, title, notes])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const subject = index.byId.get(personId)
  const suggested = subject && relation !== 'autre' ? `Qui est ${relationPhrase(relation, fullName(subject))} ?` : ''

  async function submit(e: FormEvent) {
    e.preventDefault()
    const t = title.trim() || suggested
    if (!t) return setError('Écrivez la question que vous vous posez.')
    setBusy(true)
    setError(null)
    try {
      const values = { title: t, notes, person_id: personId || null, relation: personId ? relation : 'autre' as Relation }
      if (hypothesis) {
        await updateHypothesis(hypothesis.id, values)
        await onSaved({ ...hypothesis, ...values }, false)
        snackbar('Hypothèse modifiée.')
      } else {
        const h = await createHypothesis(data.tree.id, values)
        await onSaved(h, true)
      }
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal title={hypothesis ? 'Modifier l’hypothèse' : 'Nouvelle hypothèse'} onClose={onClose} wide unsaved={unsaved} busy={busy}>
      <form className="stack" onSubmit={submit}>
        <div className="grid-2">
          <div className="field">
            <span>Qui cherchez-vous à compléter ?</span>
            <span className="picked-person">
              <strong>{subject ? personLabel(subject) : 'Aucune personne choisie'}</strong>
              <button type="button" className="tonal" onClick={() => setPicking(true)}>
                {subject ? 'Changer' : 'Choisir…'}
              </button>
              {subject && (
                <button type="button" className="icon-button" aria-label="Ne viser personne en particulier" title="Ne viser personne en particulier" onClick={() => setPersonId('')}>
                  <Icon name="close" />
                </button>
              )}
            </span>
          </div>
          {personId && (
            <label className="field">
              <span>Ce que vous cherchez</span>
              <select value={relation} onChange={(e) => setRelation(e.target.value as Relation)}>
                {(Object.keys(relationLabels) as Relation[]).map((r) => (
                  <option key={r} value={r}>
                    {relationLabels[r]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <label className="field">
          <span>La question</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={suggested || 'ex. D’où vient la famille Martin ?'} />
        </label>
        <label className="field">
          <span>Ce qu’il manque pour trancher (facultatif)</span>
          <textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ex. Son acte de mariage, qui nommerait ses parents." />
        </label>
        {error && <p className="error-text" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" className="text" onClick={onClose}>
            Annuler
          </button>
          <button className="primary" disabled={busy}>
            {hypothesis ? 'Enregistrer' : 'Créer et ajouter une piste'}
          </button>
        </div>
      </form>
      {picking && (
        <PersonPicker
          title="Qui cherchez-vous à compléter ?"
          currentId={personId || undefined}
          onClose={() => setPicking(false)}
          onPick={(id) => {
            setPersonId(id)
            setPicking(false)
          }}
        />
      )}
    </Modal>
  )
}

function CandidateDialog({ hypothesis, candidate, onClose, onSaved }: { hypothesis: Hypothesis; candidate?: Candidate; onClose: () => void; onSaved: () => Promise<void> }) {
  const { index } = useTree()
  const subject = hypothesis.person_id ? index.byId.get(hypothesis.person_id) : undefined
  const defaultSex: Sex = hypothesis.relation === 'pere' ? 'M' : hypothesis.relation === 'mere' ? 'F' : 'U'
  const [mode, setMode] = useState<'new' | 'existing'>(candidate?.person_id ? 'existing' : 'new')
  const [personId, setPersonId] = useState(candidate?.person_id ?? '')
  const [v, setV] = useState({
    first_names: candidate?.first_names ?? '',
    last_name: candidate?.last_name ?? (hypothesis.relation === 'pere' && subject ? familyName(subject) : ''),
    sex: candidate?.sex ?? defaultSex,
    birth_date: candidate?.birth_date ?? '',
    birth_place: candidate?.birth_place ?? '',
    death_date: candidate?.death_date ?? '',
    death_place: candidate?.death_place ?? '',
  })
  const [args, setArgs] = useState(candidate?.arguments ?? '')
  const unsaved = useChanged([personId, v, args])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }))
  const picked = index.byId.get(personId)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (mode === 'existing' && !picked) return setError('Choisissez une personne.')
    if (mode === 'new' && !v.first_names.trim() && !v.last_name.trim()) return setError('Indiquez au moins un prénom ou un nom.')
    setBusy(true)
    setError(null)
    try {
      if (candidate) {
        await updateCandidate(candidate.id, candidate.person_id ? { arguments: args } : { ...v, arguments: args })
      } else {
        await addCandidate(hypothesis.id, mode === 'existing' ? { person_id: personId, arguments: args } : { ...v, arguments: args })
      }
      await onSaved()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal title={candidate ? 'Modifier la piste' : 'Ajouter une piste'} onClose={onClose} wide unsaved={unsaved} busy={busy}>
      <form className="stack" onSubmit={submit}>
        <p className="supporting-text">{hypothesis.title}</p>
        {!candidate && (
          <div className="segmented" role="radiogroup" aria-label="Qui est cette piste">
            <button type="button" role="radio" aria-checked={mode === 'new'} className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>
              {mode === 'new' && <Icon name="check" size={18} />}
              Pas encore dans l’arbre
            </button>
            <button type="button" role="radio" aria-checked={mode === 'existing'} className={mode === 'existing' ? 'on' : ''} onClick={() => setMode('existing')}>
              {mode === 'existing' && <Icon name="check" size={18} />}
              Déjà dans l’arbre
            </button>
          </div>
        )}
        {mode === 'existing' ? (
          picked ? (
            <div className="ws-picked">
              <Icon name="person" />
              <span className="text">
                <strong>{fullName(picked)}</strong>
                <span className="supporting-text"> {lifeSpan(picked)}</span>
              </span>
              {!candidate && (
                <button type="button" className="text" onClick={() => setPersonId('')}>
                  Changer
                </button>
              )}
            </div>
          ) : (
            <PersonSearch onPick={setPersonId} />
          )
        ) : (
          <>
            <div className="grid-2">
              <label className="field">
                <span>Prénoms</span>
                <input value={v.first_names} onChange={set('first_names')} autoFocus />
              </label>
              <label className="field">
                <span>Nom</span>
                <input value={v.last_name} onChange={set('last_name')} />
              </label>
            </div>
            <label className="field">
              <span>Sexe</span>
              <select value={v.sex} onChange={set('sex')}>
                <option value="M">Homme</option>
                <option value="F">Femme</option>
                <option value="U">Je ne sais pas</option>
              </select>
            </label>
            <div className="grid-2">
              <label className="field">
                <span>Naissance : date</span>
                <input value={v.birth_date} onChange={set('birth_date')} placeholder="ex. vers 1850" />
              </label>
              <label className="field">
                <span>Naissance : lieu</span>
                <input value={v.birth_place} onChange={set('birth_place')} />
              </label>
              <label className="field">
                <span>Décès : date</span>
                <input value={v.death_date} onChange={set('death_date')} />
              </label>
              <label className="field">
                <span>Décès : lieu</span>
                <input value={v.death_place} onChange={set('death_place')} />
              </label>
            </div>
          </>
        )}
        <label className="field">
          <span>Pourquoi cette piste ? Indices pour ou contre</span>
          <textarea rows={4} value={args} onChange={(e) => setArgs(e.target.value)} placeholder="ex. Témoin au mariage de 1902, même village, mais âge un peu juste…" />
        </label>
        {error && <p className="error-text" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" className="text" onClick={onClose}>
            Annuler
          </button>
          <button className="primary" disabled={busy}>
            Enregistrer
          </button>
        </div>
      </form>
    </Modal>
  )
}
