import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useChanged } from '../lib/dialogs'
import { applySourceOps, loadSources, previewSourceOps, type SourceOp } from '../lib/api'
import { newId } from '../lib/changes'
import { fullName } from '../lib/family'
import { FACT_LABELS, PROOF_LEVELS, personProof, probableIds } from '../lib/proof'
import { AI_READINGS, EVENTS, QUALITIES, SOURCE_KINDS } from '../lib/sources'
import { useTree } from '../lib/TreeContext'
import type { AiReading, Citation, CitationEvent, EvidenceQuality, Person, Source, SourceKind, SourcesData, TreeData } from '../lib/types'
import { useChangePreview } from './ChangePreview'
import Icon from './Icon'
import Modal from './Modal'

// ---------------------------------------------------------------------
// Données : chargées à part de l'arbre, rechargées après chaque modification
// ---------------------------------------------------------------------

const listeners = new Set<() => void>()
const NO_SOURCES: SourcesData = { sources: [], citations: [] }

/** dernière lecture, gardée d'un écran à l'autre tant que l'arbre (`data`) et ses sources n'ont pas changé */
let last: { data: TreeData; loading: Promise<SourcesData>; value?: SourcesData } | null = null

function readSources(data: TreeData): Promise<SourcesData> {
  if (last?.data === data) return last.loading
  const entry: NonNullable<typeof last> = {
    data,
    loading: loadSources(data.tree.id).then(
      (s) => (entry.value = s),
      () => {
        // lecture manquée : on réessaiera à la prochaine ouverture
        if (last === entry) last = null
        return NO_SOURCES
      },
    ),
  }
  last = entry
  return entry.loading
}

/** À appeler après une écriture sur les sources. */
export function refreshSources() {
  last = null
  listeners.forEach((f) => f())
}

export function useSources(): SourcesData | null {
  const { data } = useTree()
  const [sources, setSources] = useState<SourcesData | null>(() => (last?.data === data ? (last.value ?? null) : null))
  useEffect(() => {
    let alive = true
    let turn = 0
    const load = () => {
      const mine = ++turn
      void readSources(data).then((s) => {
        if (alive && mine === turn) setSources(s)
      })
    }
    load()
    listeners.add(load)
    return () => {
      alive = false
      listeners.delete(load)
    }
    // `data` change aussi après une annulation depuis l'historique : on relit les sources
  }, [data])
  return sources
}

const NOBODY = new Set<string>()
let lastProbable: { persons: Person[]; sources: SourcesData; ids: Set<string> } | null = null

/** Personnes probables de l'arbre (vide tant que les sources ne sont pas chargées). */
export function useProbable(): Set<string> {
  const { data } = useTree()
  const sources = useSources()
  return useMemo(() => {
    // même résultat pour tous les écrans, tant que rien n'a changé
    if (!sources) return NOBODY
    if (lastProbable?.persons !== data.persons || lastProbable.sources !== sources)
      lastProbable = { persons: data.persons, sources, ids: probableIds(data.persons, sources.citations) }
    return lastProbable.ids
  }, [data.persons, sources])
}

/** Aperçu puis enregistrement d'un lot d'opérations sur les sources. */
export function useSourceChange() {
  const { data } = useTree()
  const { confirmChange } = useChangePreview()
  return async (label: string, ops: SourceOp[], confirmLabel = 'Enregistrer') => {
    const res = await confirmChange({
      title: label,
      confirmLabel,
      preview: () => previewSourceOps(data.tree.id, ops),
      apply: () => applySourceOps(data.tree.id, label, ops),
    })
    if (res) refreshSources()
    return res
  }
}

export function QualityBadge({ quality }: { quality: EvidenceQuality }) {
  return (
    <span className={`quality-badge q-${quality}`} title={QUALITIES[quality].help}>
      {QUALITIES[quality].label}
    </span>
  )
}

/** Lecture faite par une IA : rien si une personne a lu l'acte. */
export function AiBadge({ reading }: { reading: AiReading | undefined }) {
  if (!reading) return null
  return (
    <span className={`quality-badge ai-${reading}`} title={AI_READINGS[reading].help}>
      {AI_READINGS[reading].label}
    </span>
  )
}

/** Naissance, mariage, décès : ce qui est vu sur l'acte, ce qui reste à vérifier. */
export function ProofSummary({ person, citations }: { person: Person; citations: Citation[] }) {
  const { data } = useTree()
  const facts = personProof(person, citations, data.unions)
  if (facts.length === 0) return null
  return (
    <ul className="proof-summary" aria-label="Niveau de preuve">
      {facts.map(({ fact, level }) => (
        <li key={fact} className={`proof proof-${level}`} title={PROOF_LEVELS[level].help}>
          <span className="fact">{FACT_LABELS[fact]}</span>
          <span className="level">{PROOF_LEVELS[level].label}</span>
        </li>
      ))}
    </ul>
  )
}

/** « Archives départementales du Lot · 4 E 870 » */
export function sourceWhere(s: Source): string {
  return [s.repository, s.cote && `cote ${s.cote}`].filter(Boolean).join(' · ')
}

// ---------------------------------------------------------------------
// Sur la fiche d'une personne
// ---------------------------------------------------------------------

const QUALITY_ORDER: EvidenceQuality[] = ['original', 'copie', 'indirect', 'supposition']

export function PersonSources({ person }: { person: Person }) {
  const { data, canEdit } = useTree()
  const all = useSources()
  const change = useSourceChange()
  const navigate = useNavigate()
  const [editing, setEditing] = useState<Citation | 'new' | null>(null)
  const byId = useMemo(() => new Map((all?.sources ?? []).map((s) => [s.id, s])), [all])
  const mine = (all?.citations ?? [])
    .filter((c) => c.person_id === person.id && byId.has(c.source_id))
    .sort((a, b) => QUALITY_ORDER.indexOf(a.quality) - QUALITY_ORDER.indexOf(b.quality))

  const remove = (c: Citation) =>
    change(`Retirer la source « ${byId.get(c.source_id)?.title} » de ${fullName(person)}`, [{ op: 'delete_citation', id: c.id }], 'Retirer')

  return (
    <section>
      <div className="section-head">
        <h3 className="section-title">Sources</h3>
        {canEdit && (
          <button className="tonal" onClick={() => setEditing('new')}>
            <Icon name="add" />
            Citer une source
          </button>
        )}
      </div>
      {all && <ProofSummary person={person} citations={mine} />}
      {all && mine.length === 0 && (
        <p className="supporting-text">
          {canEdit ? 'Aucune source pour le moment. D’où viennent ces informations ? Un acte, un recensement, un témoignage…' : 'Aucune source citée.'}
        </p>
      )}
      {mine.length > 0 && (
        <ul className="citation-list">
          {mine.map((c) => {
            const s = byId.get(c.source_id)!
            return (
              <li key={c.id} className="citation">
                <div className="citation-main">
                  <div className="citation-title">
                    <QualityBadge quality={c.quality} />
                    <AiBadge reading={c.ai_reading} />
                    <span className="headline">{s.title}</span>
                  </div>
                  <span className="supporting">
                    {[c.event !== 'general' && EVENTS[c.event], c.page && !c.page.startsWith('http') && c.page, sourceWhere(s)].filter(Boolean).join(' · ')}
                  </span>
                  {c.extract && <span className="supporting extract">« {c.extract} »</span>}
                </div>
                <div className="citation-actions">
                  <button className="icon-button" title="Voir la source" aria-label="Voir la source" onClick={() => navigate(`/arbre/${data.tree.id}/sources?s=${s.id}`)}>
                    <Icon name="open" />
                  </button>
                  {canEdit && (
                    <>
                      <button className="icon-button" title="Modifier" aria-label="Modifier" onClick={() => setEditing(c)}>
                        <Icon name="edit" />
                      </button>
                      <button className="icon-button" title="Retirer" aria-label="Retirer" onClick={() => remove(c)}>
                        <Icon name="delete" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {editing && all && <CitationDialog person={person} citation={editing === 'new' ? null : editing} sources={all.sources} onClose={() => setEditing(null)} />}
    </section>
  )
}

// ---------------------------------------------------------------------
// Citer une source (existante ou nouvelle)
// ---------------------------------------------------------------------

const emptySource = (): Pick<Source, 'title' | 'kind' | 'repository' | 'cote' | 'url'> => ({ title: '', kind: 'etat-civil', repository: '', cote: '', url: '' })

export function SourceFields({ value, onChange }: { value: ReturnType<typeof emptySource>; onChange: (v: ReturnType<typeof emptySource>) => void }) {
  const set = <K extends keyof typeof value>(k: K, v: (typeof value)[K]) => onChange({ ...value, [k]: v })
  return (
    <>
      <label className="field">
        <span>Titre de la source</span>
        <input value={value.title} onChange={(e) => set('title', e.target.value)} placeholder="ex. État civil de Cardaillac, naissances 1888" autoFocus />
      </label>
      <div className="grid-2">
        <label className="field">
          <span>Type</span>
          <select value={value.kind} onChange={(e) => set('kind', e.target.value as SourceKind)}>
            {Object.entries(SOURCE_KINDS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Cote (si archives)</span>
          <input value={value.cote} onChange={(e) => set('cote', e.target.value)} placeholder="ex. 4 E 870" />
        </label>
      </div>
      <label className="field">
        <span>Où elle est conservée</span>
        <input value={value.repository} onChange={(e) => set('repository', e.target.value)} placeholder="ex. Archives départementales du Lot" />
      </label>
      <label className="field">
        <span>Adresse internet (facultatif)</span>
        <input value={value.url} onChange={(e) => set('url', e.target.value)} placeholder="https://…" />
      </label>
    </>
  )
}

export function QualityPicker({ value, onChange }: { value: EvidenceQuality; onChange: (q: EvidenceQuality) => void }) {
  return (
    <fieldset className="quality-picker">
      <legend>Qualité de la preuve</legend>
      {QUALITY_ORDER.map((q) => (
        <label key={q} className={value === q ? 'merge-choice on' : 'merge-choice'}>
          <input type="radio" name="quality" checked={value === q} onChange={() => onChange(q)} />
          <span>
            <strong>{QUALITIES[q].label}</strong> : {QUALITIES[q].help}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

const AI_ORDER: AiReading[] = ['', 'a-verifier', 'verifiee']

export function AiReadingPicker({ value, onChange }: { value: AiReading; onChange: (v: AiReading) => void }) {
  return (
    <fieldset className="quality-picker">
      <legend>Qui a lu l’acte ?</legend>
      {AI_ORDER.map((r) => (
        <label key={r || 'personne'} className={value === r ? 'merge-choice on' : 'merge-choice'}>
          <input type="radio" name="ai_reading" checked={value === r} onChange={() => onChange(r)} />
          <span>
            <strong>{AI_READINGS[r].label}</strong> : {AI_READINGS[r].help}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

function CitationDialog({ person, citation, sources, onClose }: { person: Person; citation: Citation | null; sources: Source[]; onClose: () => void }) {
  const { documentsOf } = useTree()
  const change = useSourceChange()
  const docs = documentsOf(person.id)
  const [sourceId, setSourceId] = useState<string>(citation?.source_id ?? (sources.length ? '' : 'nouvelle'))
  const [filter, setFilter] = useState('')
  const [fresh, setFresh] = useState(emptySource)
  const [event, setEvent] = useState<CitationEvent>(citation?.event ?? 'general')
  const [page, setPage] = useState(citation?.page ?? '')
  const [quality, setQuality] = useState<EvidenceQuality>(citation?.quality ?? 'original')
  const [extract, setExtract] = useState(citation?.extract ?? '')
  const [aiReading, setAiReading] = useState<AiReading>(citation?.ai_reading ?? '')
  const [documentId, setDocumentId] = useState(citation?.document_id ?? '')
  const unsaved = useChanged([sourceId, fresh, event, page, quality, extract, aiReading, documentId])
  const [error, setError] = useState('')

  const matches = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return sources.filter((s) => !q || `${s.title} ${s.cote} ${s.repository}`.toLowerCase().includes(q)).slice(0, 50)
  }, [sources, filter])

  async function save() {
    const isNew = sourceId === 'nouvelle'
    if (isNew && !fresh.title.trim()) return setError('Donnez un titre à la nouvelle source.')
    if (!isNew && !sourceId) return setError('Choisissez une source, ou créez-en une nouvelle.')
    const sid = isNew ? newId() : sourceId
    const fields = { event, page: page.trim(), quality, extract: extract.trim(), ai_reading: aiReading, document_id: documentId || null }
    const ops: SourceOp[] = []
    if (isNew) ops.push({ op: 'create_source', source: { id: sid, ...fresh, title: fresh.title.trim() } })
    if (citation) ops.push({ op: 'update_citation', id: citation.id, values: { source_id: sid, ...fields } })
    else ops.push({ op: 'create_citation', citation: { source_id: sid, person_id: person.id, ...fields } })
    const title = isNew ? fresh.title.trim() : sources.find((s) => s.id === sid)?.title
    const res = await change(citation ? `Source « ${title} » de ${fullName(person)}` : `Citer « ${title} » pour ${fullName(person)}`, ops)
    if (res) onClose()
  }

  return (
    <Modal title={citation ? 'Modifier la source citée' : `Citer une source pour ${fullName(person)}`} onClose={onClose} wide unsaved={unsaved}>
      <div className="stack citation-form">
        <label className="field">
          <span>Source</span>
          <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Chercher parmi les sources déjà saisies" />
        </label>
        <div className="source-choices" role="radiogroup" aria-label="Source">
          <label className={sourceId === 'nouvelle' ? 'merge-choice on' : 'merge-choice'}>
            <input type="radio" name="source" checked={sourceId === 'nouvelle'} onChange={() => setSourceId('nouvelle')} />
            <span>
              <Icon name="add" size={18} /> <strong>Nouvelle source</strong>
            </span>
          </label>
          {matches.map((s) => (
            <label key={s.id} className={sourceId === s.id ? 'merge-choice on' : 'merge-choice'}>
              <input type="radio" name="source" checked={sourceId === s.id} onChange={() => setSourceId(s.id)} />
              <span>
                {s.title}
                {sourceWhere(s) && <span className="supporting-text"> · {sourceWhere(s)}</span>}
              </span>
            </label>
          ))}
        </div>
        {sourceId === 'nouvelle' && (
          <div className="stack new-source">
            <SourceFields value={fresh} onChange={setFresh} />
          </div>
        )}
        <div className="grid-2">
          <label className="field">
            <span>Ce qu’elle prouve</span>
            <select value={event} onChange={(e) => setEvent(e.target.value as CitationEvent)}>
              {Object.entries(EVENTS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Page, vue ou numéro d’acte</span>
            <input value={page} onChange={(e) => setPage(e.target.value)} placeholder="ex. acte n° 13, vue 2" />
          </label>
        </div>
        <QualityPicker value={quality} onChange={setQuality} />
        <AiReadingPicker value={aiReading} onChange={setAiReading} />
        <label className="field">
          <span>Ce que dit la source (facultatif)</span>
          <textarea rows={3} value={extract} onChange={(e) => setExtract(e.target.value)} placeholder="ex. Né la veille à 10 h, fils de Pierre, cultivateur…" />
        </label>
        {docs.length > 0 && (
          <label className="field">
            <span>Image de l’acte (facultatif)</span>
            <select value={documentId} onChange={(e) => setDocumentId(e.target.value)}>
              <option value="">Aucune</option>
              {docs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title || 'Sans titre'}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && <p className="error-text">{error}</p>}
        <div className="form-actions">
          <button className="text" onClick={onClose}>
            Annuler
          </button>
          <button className="primary" onClick={save}>
            Voir l’aperçu
          </button>
        </div>
      </div>
    </Modal>
  )
}
