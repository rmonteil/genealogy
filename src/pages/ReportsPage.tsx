import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ViewChoice } from '../components/Choices'
import EmptyState from '../components/EmptyState'
import Icon from '../components/Icon'
import type { IconName } from '../components/icons'
import PersonField from '../components/PersonField'
import { EclairList, FamilyBook, PersonSheets } from '../components/print/Reports'
import PrintPortal from '../components/print/PrintPortal'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { familyName, fullName } from '../lib/family'
import { descendantList, sosaList } from '../lib/sosa'
import { useTree } from '../lib/TreeContext'

type Report = 'livre' | 'fiches' | 'eclairs'
type Who = 'personne' | 'ancetres' | 'descendants' | 'tous'

const REPORTS: Array<{ value: Report; label: string; icon: IconName; help: string }> = [
  { value: 'livre', label: 'Livre de famille', icon: 'book', help: 'Le récit de chaque génération : naissances, mariages, décès, enfants.' },
  { value: 'fiches', label: 'Fiches individuelles', icon: 'badge', help: 'Une page par personne avec tout ce qu’on sait d’elle.' },
  { value: 'eclairs', label: 'Liste des éclairs', icon: 'pin', help: 'Chaque nom de famille, les lieux où il apparaît et à quelles dates.' },
]

/** Écran « Rapports » : choisir un rapport, le voir comme sur papier, l'imprimer ou l'enregistrer en PDF. */
export default function ReportsPage() {
  const { data, index } = useTree()
  const { snackbar } = useUi()
  const [params, setParams] = useSearchParams()
  const report = (REPORTS.find((r) => r.value === params.get('r'))?.value ?? 'livre') as Report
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
        <TopAppBar title="Livre de famille et fiches" backTo={`/arbre/${data.tree.id}/decouvrir`} />
        <main className="page narrow">
          <EmptyState icon="book" title="Cet arbre est encore vide">
            <p>Ajoutez des personnes depuis l’écran Arbre pour imprimer leur livre et leurs fiches.</p>
          </EmptyState>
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

  return (
    <main className="tree-screen">
      <TopAppBar
        title="Livre de famille et fiches"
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
          <PersonField label="À partir de" title="Un rapport à partir de qui ?" personId={root.id} onPick={(id) => go({ p: id })} />
          <ViewChoice
            label="Que faut-il imprimer ?"
            value={report}
            onChange={(r) => go({ r })}
            options={REPORTS.map((r) => ({ ...r, help: r.value === report && r.help }))}
          />

          <div className="view-settings">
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
                  <option value="tous">Tout l’arbre ({data.persons.length.toLocaleString('fr-FR')} personnes)</option>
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
