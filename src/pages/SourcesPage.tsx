import LongText from '../components/LongText'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useChangePreview } from '../components/ChangePreview'
import { Filters } from '../components/Choices'
import DocumentTabs from '../components/DocumentTabs'
import Icon from '../components/Icon'
import Modal from '../components/Modal'
import Packs from '../components/Packs'
import { AiBadge, QualityBadge, refreshSources, SourceFields, sourceWhere, useSourceChange, useSources } from '../components/sources'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { useChanged } from '../lib/dialogs'
import { applySourceImport, openLink, planSourceImport, previewSourceImport } from '../lib/api'
import { fullName } from '../lib/family'
import { EVENTS, SOURCE_KINDS } from '../lib/sources'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import type { Citation, PlannedSource, Source, SourceKind, SourcesData } from '../lib/types'

/** relecture de toutes les notes et de tous les actes : gardée tant que l'arbre et ses sources n'ont pas changé */
let lastPlan: { sources: SourcesData; loading: Promise<PlannedSource[]> } | null = null
function planOf(sources: SourcesData, treeId: string): Promise<PlannedSource[]> {
  if (lastPlan?.sources !== sources) lastPlan = { sources, loading: planSourceImport(treeId).then((p) => p.sources, () => []) }
  return lastPlan.loading
}

/** Écran « Sources » : chaque source décrite une fois, et les fiches qui la citent. */
export default function SourcesPage() {
  const { data, index, canEdit } = useTree()
  const all = useSources()
  const change = useSourceChange()
  const { snackbar } = useUi()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<SourceKind | 'toutes' | 'ia'>(params.get('vue') === 'ia' ? 'ia' : 'toutes')
  const [open, setOpen] = useState<string | null>(params.get('s'))
  const [editing, setEditing] = useState<Source | 'new' | null>(null)
  const [plan, setPlan] = useState<PlannedSource[] | null>(null)
  const [showPlan, setShowPlan] = useState(false)

  // sources écrites dans les notes et les actes, pas encore reprises
  useEffect(() => {
    if (!canEdit || !all) return
    let alive = true
    planOf(all, data.tree.id).then((p) => alive && setPlan(p))
    return () => {
      alive = false
    }
  }, [all, data.tree.id, canEdit])

  useEffect(() => {
    const id = params.get('s')
    if (id) document.getElementById(`source-${id}`)?.scrollIntoView({ block: 'center' })
  }, [params, all])

  const citesOf = useMemo(() => {
    const m = new Map<string, Citation[]>()
    for (const c of all?.citations ?? []) {
      const list = m.get(c.source_id)
      if (list) list.push(c)
      else m.set(c.source_id, [c])
    }
    return m
  }, [all])

  // sources lues par une IA dont la lecture n'a pas encore été relue sur l'image
  const toCheck = useMemo(() => new Set((all?.citations ?? []).filter((c) => c.ai_reading === 'a-verifier').map((c) => c.source_id)), [all])

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (s: Source) =>
      (kind === 'toutes' || s.kind === kind || (kind === 'ia' && toCheck.has(s.id))) && (!needle || `${s.title} ${s.repository} ${s.cote} ${s.notes}`.toLowerCase().includes(needle))
  }, [q, kind, toCheck])

  // toujours dans le même ordre, « Autre » à la fin
  const kinds = useMemo(() => (Object.keys(SOURCE_KINDS) as SourceKind[]).filter((k) => all?.sources.some((s) => s.kind === k)), [all])
  const planCitations = (plan ?? []).reduce((n, p) => n + p.citations.length, 0)

  const remove = (s: Source) => {
    const n = citesOf.get(s.id)?.length ?? 0
    void change(`Supprimer la source « ${s.title} »${n ? ` et ses ${n} citations` : ''}`, [{ op: 'delete_source', id: s.id }], 'Supprimer')
  }

  const showUrl = async (url: string) => {
    try {
      await openLink(url)
    } catch (e) {
      snackbar((e as Error).message)
    }
  }

  return (
    <>
      {/* ouvert depuis une fiche sur une source précise : la flèche y ramène */}
      <TopAppBar title="Sources" backTo={params.get('s') ? `/arbre/${data.tree.id}/documents` : undefined}>
        <label className="search-bar">
          <Icon name="search" />
          <input type="search" placeholder="Rechercher une source" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher une source" />
        </label>
      </TopAppBar>
      <main className="page narrow sources-page">
        <DocumentTabs value="sources" />
        {plan && plan.length > 0 && (
          <div className="card import-banner">
            <Icon name="lightbulb" size={32} />
            <div>
              <strong>
                {plan.length} source{plan.length > 1 ? 's' : ''} écrite{plan.length > 1 ? 's' : ''} dans vos notes et vos actes
              </strong>
              <p className="supporting-text">
                L’application peut les ranger ici, citées sur {planCitations} fiche{planCitations > 1 ? 's' : ''}, avec leur cote et leur page.
                Vos notes ne sont pas modifiées.
              </p>
            </div>
            <button className="primary" onClick={() => setShowPlan(true)}>
              Voir et reprendre
            </button>
          </div>
        )}

        {(kinds.length > 1 || toCheck.size > 0) && (
          <Filters
            label="Quelles sources"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'toutes', label: 'Toutes', count: all?.sources.length ?? 0 },
              ...kinds.map((k) => ({ value: k, label: SOURCE_KINDS[k], count: (all?.sources ?? []).filter((s) => s.kind === k).length })),
              ...(toCheck.size > 0 ? [{ value: 'ia' as const, label: 'Lu par l’IA, à vérifier', count: toCheck.size, title: 'Lectures faites par une IA, pas encore relues sur l’image' }] : []),
            ]}
          />
        )}

        {all && all.sources.length === 0 && (
          <div className="empty-state">
            <Icon name="acte" size={48} />
            <h2>Aucune source pour le moment</h2>
            <p>Une source dit d’où vient une information : un acte, un recensement, un arbre en ligne, un souvenir de famille. On la décrit une fois ici, puis on la cite sur chaque fiche concernée.</p>
          </div>
        )}

        <Packs items={all?.sources ?? []} shown={shown} className="source-list" height={5}>
          {(s) => {
            const cites = citesOf.get(s.id) ?? []
            const isOpen = open === s.id
            return (
              <li key={s.id} id={`source-${s.id}`} className={isOpen ? 'source-item open' : 'source-item'}>
                <button className="source-head" onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen}>
                  <span className="text">
                    <span className="headline">{s.title}</span>
                    <span className="supporting">{[SOURCE_KINDS[s.kind], sourceWhere(s)].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="source-count">
                    {cites.length} fiche{cites.length > 1 ? 's' : ''}
                  </span>
                </button>
                {isOpen && (
                  <div className="source-body">
                    {s.notes && <LongText text={s.notes} fold={600} />}
                    <ul className="source-citations">
                      {cites.map((c) => (
                        <li key={c.id}>
                          <button className="text" {...personTarget(c.person_id)} onClick={() => navigate(`/arbre/${data.tree.id}/personne/${c.person_id}`)}>
                            {fullName(index.byId.get(c.person_id))}
                          </button>
                          <QualityBadge quality={c.quality} />
                          <AiBadge reading={c.ai_reading} />
                          <span className="supporting-text">{[c.event !== 'general' && EVENTS[c.event], c.page && !c.page.startsWith('http') && c.page].filter(Boolean).join(' · ')}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="source-actions">
                      {s.url && (
                        <button className="tonal" onClick={() => showUrl(s.url)}>
                          <Icon name="public" />
                          Ouvrir le site
                        </button>
                      )}
                      {canEdit && (
                        <>
                          <button className="text" onClick={() => setEditing(s)}>
                            <Icon name="edit" />
                            Modifier
                          </button>
                          <button className="text" onClick={() => remove(s)}>
                            <Icon name="delete" />
                            Supprimer
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </li>
            )
          }}
        </Packs>
      </main>
      {canEdit && (
        <button className="fab" onClick={() => setEditing('new')}>
          <Icon name="add" />
          <span>Ajouter une source</span>
        </button>
      )}
      {editing && <SourceDialog source={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {showPlan && plan && <ImportDialog plan={plan} onClose={() => setShowPlan(false)} />}
    </>
  )
}

function SourceDialog({ source, onClose }: { source: Source | null; onClose: () => void }) {
  const change = useSourceChange()
  const [value, setValue] = useState({
    title: source?.title ?? '',
    kind: source?.kind ?? ('etat-civil' as SourceKind),
    repository: source?.repository ?? '',
    cote: source?.cote ?? '',
    url: source?.url ?? '',
  })
  const [notes, setNotes] = useState(source?.notes ?? '')
  const unsaved = useChanged([value, notes])
  const [error, setError] = useState('')

  async function save() {
    if (!value.title.trim()) return setError('Donnez un titre à la source.')
    const fields = { ...value, title: value.title.trim(), notes }
    const res = source
      ? await change(`Source « ${fields.title} »`, [{ op: 'update_source', id: source.id, values: fields }])
      : await change(`Nouvelle source « ${fields.title} »`, [{ op: 'create_source', source: fields }])
    if (res) onClose()
  }

  return (
    <Modal title={source ? 'Modifier la source' : 'Nouvelle source'} onClose={onClose} unsaved={unsaved}>
      <div className="stack">
        <SourceFields value={value} onChange={setValue} />
        <label className="field">
          <span>Notes</span>
          <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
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

/** Reprise des sources écrites en texte libre : la liste d'abord, puis l'aperçu détaillé. */
function ImportDialog({ plan, onClose }: { plan: PlannedSource[]; onClose: () => void }) {
  const { confirmChange } = useChangePreview()
  const total = plan.reduce((n, p) => n + p.citations.length, 0)

  async function go() {
    const res = await confirmChange({
      title: 'Reprendre les sources des notes et des actes',
      intro: `${plan.filter((p) => !p.existing).length} sources et ${total} citations vont être créées. Les notes et les documents ne changent pas. Vous pourrez tout annuler d’un coup depuis l’historique.`,
      confirmLabel: 'Reprendre les sources',
      doneText: 'Sources reprises.',
      preview: () => previewSourceImport({ sources: plan }),
      apply: () => applySourceImport({ sources: plan }).then(() => true),
    })
    if (res) {
      refreshSources()
      onClose()
    }
  }

  return (
    <Modal title="Sources trouvées dans vos notes et vos actes" onClose={onClose} wide>
      <div className="stack">
        <p className="supporting-text">
          Chaque ligne « Source : … » des notes et chaque acte rattaché à une fiche devient une source rangée, citée sur les
          fiches concernées. Une même source (un registre, un arbre en ligne) n’est créée qu’une fois.
        </p>
        <ul className="plan-list">
          {plan.map((p) => (
            <li key={p.source.id}>
              <span className="text">
                <span className="headline">
                  {p.source.title}
                  {p.existing && <span className="supporting-text"> (déjà là)</span>}
                </span>
                <span className="supporting">{[SOURCE_KINDS[p.source.kind], sourceWhere(p.source)].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="source-count">
                {p.citations.length} fiche{p.citations.length > 1 ? 's' : ''}
              </span>
            </li>
          ))}
        </ul>
        <div className="form-actions">
          <button className="text" onClick={onClose}>
            Pas maintenant
          </button>
          <button className="primary" onClick={go}>
            Voir l’aperçu détaillé
          </button>
        </div>
      </div>
    </Modal>
  )
}
