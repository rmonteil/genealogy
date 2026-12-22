import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import type { IconName } from '../components/icons'
import PersonSearch from '../components/PersonSearch'
import { EclairList, FamilyBook, PersonSheets } from '../components/print/Reports'
import PrintPortal from '../components/print/PrintPortal'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { familyName, fullName, lifeSpan } from '../lib/family'
import { descendantList, sosaList } from '../lib/sosa'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'

type Report = 'livre' | 'fiches' | 'eclairs'
type Who = 'personne' | 'ancetres' | 'descendants' | 'tous'

const REPORTS: Array<{ id: Report; label: string; icon: IconName; help: string }> = [
  { id: 'livre', label: 'Livre de famille', icon: 'book', help: 'Le récit de chaque génération : naissances, mariages, décès, enfants.' },
  { id: 'fiches', label: 'Fiches individuelles', icon: 'badge', help: 'Une page par personne avec tout ce qu’on sait d’elle.' },
  { id: 'eclairs', label: 'Liste des éclairs', icon: 'pin', help: 'Chaque nom de famille, les lieux où il apparaît et à quelles dates.' },
]

/** Écran « Rapports » : choisir un rapport, le voir comme sur papier, l'imprimer ou l'enregistrer en PDF. */
export default function ReportsPage() {
  const { data, index } = useTree()
  const { snackbar } = useUi()
  const [params, setParams] = useSearchParams()
  const report = (REPORTS.find((r) => r.id === params.get('r'))?.id ?? 'livre') as Report
  const [bookKind, setBookKind] = useState<'ascendance' | 'descendance'>('ascendance')
  const [generations, setGenerations] = useState(6)
  const [notes, setNotes] = useState(false)
  const [docs, setDocs] = useState(true)
  const [who, setWho] = useState<Who>('personne')
  const [eclairScope, setEclairScope] = useState<'ancetres' | 'tous'>('ancetres')

  const requested = params.get('p')
  const rootId =
    (requested && index.byId.has(requested) && requested) ||
    (data.tree.root_person_id && index.byId.has(data.tree.root_person_id) && data.tree.root_person_id) ||
    data.persons[0]?.id
  const root = rootId ? index.byId.get(rootId) : undefined
  const go = (next: { r?: Report; p?: string }) => {
    const p = next.p ?? rootId
    setParams({ r: next.r ?? report, ...(p ? { p } : {}) })
  }

  const sheetIds = useMemo(() => {
    if (!rootId) return []
    if (who === 'personne') return [rootId]
    if (who === 'ancetres') return [...new Set(sosaList(index, rootId).map((e) => e.personId))]
    if (who === 'descendants') return descendantList(index, rootId).map((e) => e.personId)
    return [...data.persons].sort((a, b) => familyName(a).localeCompare(familyName(b), 'fr') || a.first_names.localeCompare(b.first_names, 'fr')).map((p) => p.id)
  }, [who, rootId, index, data.persons])
  const eclairIds = useMemo(
    () => (!rootId ? [] : eclairScope === 'tous' ? data.persons.map((p) => p.id) : [...new Set(sosaList(index, rootId).map((e) => e.personId))]),
    [eclairScope, rootId, index, data.persons],
  )

  if (!root) {
    return (
      <>
        <TopAppBar title="Rapports à imprimer" backTo={`/arbre/${data.tree.id}/decouvrir`} />
        <main className="page narrow">
          <div className="empty-state">
            <Icon name="book" size={48} />
            <h2>Cet arbre est encore vide</h2>
          </div>
        </main>
      </>
    )
  }

  const doc =
    report === 'livre' ? (
      <FamilyBook rootId={root.id} kind={bookKind} generations={generations} notes={notes} />
    ) : report === 'fiches' ? (
      <PersonSheets personIds={sheetIds} notes={notes} documents={docs} />
    ) : (
      <EclairList personIds={eclairIds} title={eclairScope === 'tous' ? 'Tout l’arbre' : `Ascendance de ${fullName(root)}`} />
    )

  const print = async () => {
    try {
      await window.print()
    } catch (e) {
      snackbar(`Impossible d’ouvrir l’impression : ${(e as Error)?.message ?? e}`)
    }
  }
  const current = REPORTS.find((r) => r.id === report)!

  return (
    <main className="tree-screen">
      <TopAppBar
        title="Rapports à imprimer"
        backTo={`/arbre/${data.tree.id}/decouvrir`}
        actions={
          <button className="primary" onClick={print} title="Imprimer ou enregistrer en PDF">
            <Icon name="print" />
            <span className="wide-label">Imprimer</span>
          </button>
        }
      />
      <div className="tree-page">
        <aside className="side-pane">
          <div className="lineage-views" role="tablist" aria-label="Choix du rapport">
            {REPORTS.map((r) => (
              <button
                key={r.id}
                role="tab"
                aria-selected={r.id === report}
                className={r.id === report ? 'list-item on' : 'list-item'}
                onClick={() => go({ r: r.id })}
              >
                <Icon name={r.icon} />
                <span className="headline">{r.label}</span>
              </button>
            ))}
          </div>
          <p className="supporting-text hint">{current.help}</p>

          <div className="view-settings">
            <div className="field-static">
              <span className="supporting-text">Personne de départ</span>
              <strong {...personTarget(root.id)}>
                {fullName(root)}
                {lifeSpan(root) && <span className="supporting-text"> · {lifeSpan(root)}</span>}
              </strong>
            </div>
            <PersonSearch onPick={(id) => go({ p: id })} />

            {report === 'livre' && (
              <>
                <label className="field">
                  <span>Contenu</span>
                  <select value={bookKind} onChange={(e) => setBookKind(e.target.value as 'ascendance' | 'descendance')}>
                    <option value="ascendance">Ses ancêtres</option>
                    <option value="descendance">Ses descendants</option>
                  </select>
                </label>
                <label className="field">
                  <span>Générations</span>
                  <select value={generations} onChange={(e) => setGenerations(Number(e.target.value))}>
                    {[2, 3, 4, 5, 6, 8, 10, 15, 30].map((n) => (
                      <option key={n} value={n}>
                        {n === 30 ? 'Toutes' : n}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {report === 'fiches' && (
              <label className="field">
                <span>Fiches de</span>
                <select value={who} onChange={(e) => setWho(e.target.value as Who)}>
                  <option value="personne">Cette personne seulement</option>
                  <option value="ancetres">Cette personne et ses ancêtres</option>
                  <option value="descendants">Cette personne et ses descendants</option>
                  <option value="tous">Tout l’arbre ({data.persons.length} personnes)</option>
                </select>
              </label>
            )}
            {report === 'eclairs' && (
              <label className="field">
                <span>Personnes prises en compte</span>
                <select value={eclairScope} onChange={(e) => setEclairScope(e.target.value as 'ancetres' | 'tous')}>
                  <option value="ancetres">Ses ancêtres</option>
                  <option value="tous">Tout l’arbre</option>
                </select>
              </label>
            )}
            {report !== 'eclairs' && (
              <label className="switch-row">
                <span>Ajouter les notes</span>
                <input type="checkbox" role="switch" className="switch" checked={notes} onChange={(e) => setNotes(e.target.checked)} />
              </label>
            )}
            {report === 'fiches' && (
              <label className="switch-row">
                <span>Lister les documents</span>
                <input type="checkbox" role="switch" className="switch" checked={docs} onChange={(e) => setDocs(e.target.checked)} />
              </label>
            )}
          </div>
          <p className="supporting-text hint">
            « Imprimer » ouvre la fenêtre d’impression de l’ordinateur : choisissez votre imprimante, ou « Enregistrer en PDF » pour garder un fichier.
          </p>
        </aside>
        <div className="report-preview" tabIndex={0} role="region" aria-label="Aperçu du rapport">{doc}</div>
      </div>
      <PrintPortal>{doc}</PrintPortal>
    </main>
  )
}
