import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import DuplicateDocuments from '../components/DuplicateDocuments'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import { duplicateDocuments, type DuplicateDocument } from '../lib/api'
import { checkTree, type Issue } from '../lib/checks'
import { findDuplicates, type DuplicatePair } from '../lib/duplicates'
import { fullName, lifeSpan } from '../lib/family'
import { perTree } from '../lib/perTree'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import type { TreeData } from '../lib/types'

// gardés tant que l'arbre ne change pas : on revient souvent ici après avoir ouvert une fiche
const issuesOf = perTree((data: TreeData) => checkTree(data))
const duplicatesOf = perTree((data: TreeData) => findDuplicates(data))

type Tab = 'incoherences' | 'doublons'

/** Alertes que l'utilisateur a vérifiées et jugées correctes, gardées sur cet ordinateur. */
function useDismissed(treeId: string, kind: Tab) {
  const storageKey = `verifier.${kind}.${treeId}`
  const [set, setSet] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(storageKey) ?? '[]') as string[])
    } catch {
      return new Set()
    }
  })
  const save = (next: Set<string>) => {
    localStorage.setItem(storageKey, JSON.stringify([...next]))
    setSet(next)
  }
  return {
    has: (k: string) => set.has(k),
    hide: (k: string) => save(new Set(set).add(k)),
    show: (k: string) => {
      const next = new Set(set)
      next.delete(k)
      save(next)
    },
  }
}

/** Documents en double de l'arbre, cherchés de nouveau quand il change. */
function useDuplicateDocuments(data: TreeData): DuplicateDocument[] {
  const [found, setFound] = useState<DuplicateDocument[]>([])
  useEffect(() => {
    let current = true
    duplicateDocuments(data.tree.id).then(
      (list) => current && setFound(list),
      () => current && setFound([]),
    )
    return () => {
      current = false
    }
  }, [data])
  return found
}

/** Écran « Vérifier » : incohérences de dates et de liens, fiches en double. */
export default function CheckPage() {
  const { data, index } = useTree()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('vue') === 'doublons' ? 'doublons' : 'incoherences'
  const [showHidden, setShowHidden] = useState(false)
  const treeUrl = `/arbre/${data.tree.id}`

  const issues = issuesOf(data)
  const pairs = duplicatesOf(data)
  const documents = useDuplicateDocuments(data)
  const hiddenIssues = useDismissed(data.tree.id, 'incoherences')
  const hiddenPairs = useDismissed(data.tree.id, 'doublons')

  const visibleIssues = issues.filter((i) => showHidden || !hiddenIssues.has(i.key))
  const visiblePairs = pairs.filter((p) => showHidden || !hiddenPairs.has(p.key))
  const issueCount = issues.filter((i) => !hiddenIssues.has(i.key)).length
  const pairCount = pairs.filter((p) => !hiddenPairs.has(p.key)).length
  const hiddenCount = tab === 'incoherences' ? issues.length - issueCount : pairs.length - pairCount

  const choose = (t: Tab) => setParams(t === 'doublons' ? { vue: t } : {}, { replace: true })
  const open = (id: string) => navigate(`${treeUrl}/personne/${id}`)

  const issueItem = (i: Issue) => {
    const hidden = hiddenIssues.has(i.key)
    return (
      <li key={i.key} className={`check-item ${i.severity}${hidden ? ' hidden' : ''}`}>
        <div className="check-head">
          <span className="check-icon" title={i.severity === 'erreur' ? 'Impossible' : 'À vérifier'}>
            <Icon name={i.severity === 'erreur' ? 'error' : 'warning'} />
          </span>
          <div className="text">
            <span className="headline">{i.title}</span>
            <span className="supporting">{i.detail}</span>
          </div>
        </div>
        <div className="check-actions">
          {i.personIds.slice(0, 3).map((id) => (
            <button key={id} className="tonal" {...personTarget(id)} onClick={() => open(id)}>
              <Icon name="person" />
              {fullName(index.byId.get(id))}
            </button>
          ))}
          {hidden ? (
            <button className="text" onClick={() => hiddenIssues.show(i.key)}>
              <Icon name="visibility" />
              Afficher de nouveau
            </button>
          ) : (
            <button className="text" onClick={() => hiddenIssues.hide(i.key)} title="Masquer cette alerte : la fiche est juste">
              <Icon name="visibility-off" />
              C’est correct
            </button>
          )}
        </div>
      </li>
    )
  }

  const pairItem = (d: DuplicatePair) => {
    const a = index.byId.get(d.a)!
    const b = index.byId.get(d.b)!
    const hidden = hiddenPairs.has(d.key)
    const person = (p: typeof a) => (
      <button className="list-item" {...personTarget(p.id)} onClick={() => open(p.id)} title="Ouvrir la fiche">
        <Avatar person={p} size={48} />
        <span className="text">
          <span className="headline">{fullName(p)}</span>
          <span className="supporting">{[lifeSpan(p), p.birth_place].filter(Boolean).join(' · ') || 'Aucune date'}</span>
        </span>
      </button>
    )
    return (
      <li key={d.key} className={`check-item duplicate${hidden ? ' hidden' : ''}`}>
        <div className="duplicate-people">
          {person(a)}
          {person(b)}
        </div>
        <p className="supporting-text duplicate-reasons">
          <strong>{d.score >= 80 ? 'Très probable' : 'Possible'}</strong> : {d.reasons.join(', ')}.
        </p>
        <div className="check-actions">
          <button className="tonal" onClick={() => navigate(`${treeUrl}/fusionner?a=${d.a}&b=${d.b}`)}>
            <Icon name="merge" />
            Comparer et fusionner
          </button>
          {hidden ? (
            <button className="text" onClick={() => hiddenPairs.show(d.key)}>
              <Icon name="visibility" />
              Afficher de nouveau
            </button>
          ) : (
            <button className="text" onClick={() => hiddenPairs.hide(d.key)}>
              <Icon name="visibility-off" />
              Ce sont deux personnes différentes
            </button>
          )}
        </div>
      </li>
    )
  }

  return (
    <>
      <TopAppBar title="Vérifier l’arbre" />
      <main className="page narrow check-page">
        <div className="segmented" role="tablist" aria-label="Vérifications">
          <button role="tab" aria-selected={tab === 'incoherences'} className={tab === 'incoherences' ? 'on' : ''} onClick={() => choose('incoherences')}>
            {tab === 'incoherences' && <Icon name="check" size={18} />}
            Incohérences ({issueCount})
          </button>
          <button role="tab" aria-selected={tab === 'doublons'} className={tab === 'doublons' ? 'on' : ''} onClick={() => choose('doublons')}>
            {tab === 'doublons' && <Icon name="check" size={18} />}
            Doublons possibles ({pairCount + documents.length})
          </button>
        </div>

        {tab === 'incoherences' ? (
          <>
            <p className="supporting-text">
              Dates impossibles ou surprenantes, liens de famille qui ne tiennent pas. Les dates approximatives (« vers 1850 »)
              sont prises avec une marge : seul ce qui est sûrement faux est signalé en rouge.
            </p>
            {visibleIssues.length ? (
              <ul className="check-list">{visibleIssues.map(issueItem)}</ul>
            ) : (
              <div className="empty-state">
                <Icon name="fact-check" size={48} />
                <h2>Rien à signaler</h2>
                <p>Aucune incohérence trouvée dans les dates et les liens de famille.</p>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="supporting-text">
              Fiches qui semblent décrire la même personne : même nom à l’orthographe près, mêmes prénoms, dates compatibles.
              Comparez-les côte à côte avant de les fusionner.
            </p>
            <DuplicateDocuments groups={documents} />
            {visiblePairs.length ? (
              <ul className="check-list">{visiblePairs.map(pairItem)}</ul>
            ) : (
              <div className="empty-state">
                <Icon name="group" size={48} />
                <h2>{documents.length ? 'Aucune personne en double' : 'Aucun doublon trouvé'}</h2>
                <p>Aucune paire de fiches ne se ressemble assez pour être la même personne.</p>
              </div>
            )}
          </>
        )}

        {hiddenCount > 0 && (
          <button className="text show-hidden" onClick={() => setShowHidden(!showHidden)}>
            <Icon name={showHidden ? 'visibility-off' : 'visibility'} />
            {showHidden ? 'Cacher' : 'Afficher'} {hiddenCount === 1 ? 'l’alerte masquée' : `les ${hiddenCount} alertes masquées`}
          </button>
        )}
      </main>
    </>
  )
}
