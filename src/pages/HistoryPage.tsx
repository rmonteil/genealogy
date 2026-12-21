import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChangeList, useChangePreview } from '../components/ChangePreview'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import { describeRows, formatWhen, historyChange, listHistory, previewUndo, revertTargets, undoChanges, type ChangeLine, type ChangeSummary } from '../lib/changes'
import { useTree } from '../lib/TreeContext'

const PAGE = 50

/** Écran « Historique » : toutes les modifications de l'arbre, annulables une à une ou en revenant à un état passé. */
export default function HistoryPage() {
  const { data } = useTree()
  const { confirmChange } = useChangePreview()
  const treeId = data.tree.id
  const navigate = useNavigate()
  const [items, setItems] = useState<ChangeSummary[] | null>(null)
  const [more, setMore] = useState(false)
  const [open, setOpen] = useState<Record<number, ChangeLine[]>>({})
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const list = await listHistory(treeId, PAGE, 0)
      setItems(list)
      setMore(list.length === PAGE)
      setOpen({})
    } catch (e) {
      setError((e as Error).message)
    }
  }, [treeId])

  // l'arbre rechargé (après une modification ailleurs) recharge aussi l'historique
  useEffect(() => {
    void load()
  }, [load, data])

  async function loadMore() {
    const next = await listHistory(treeId, PAGE, items?.length ?? 0)
    setItems([...(items ?? []), ...next])
    setMore(next.length === PAGE)
  }

  async function toggle(c: ChangeSummary) {
    if (open[c.id]) {
      const { [c.id]: _, ...rest } = open
      setOpen(rest)
      return
    }
    const d = await historyChange(c.id)
    setOpen({ ...open, [c.id]: describeRows(d.rows, data) })
  }

  const undo = (c: ChangeSummary) =>
    confirmChange({
      title: c.undoes.length ? `Défaire « ${c.label} »` : `Annuler « ${c.label} »`,
      intro: 'Voici ce qui va changer si vous annulez cette modification. Vous pourrez la rétablir ensuite.',
      confirmLabel: 'Annuler la modification',
      doneText: 'Modification annulée.',
      preview: () => previewUndo(treeId, [c.id]),
      apply: () => undoChanges(treeId, [c.id], `Annulation : ${c.label}`),
    })

  const redo = (c: ChangeSummary) =>
    confirmChange({
      title: `Rétablir « ${c.label} »`,
      confirmLabel: 'Rétablir',
      doneText: 'Modification rétablie.',
      preview: () => previewUndo(treeId, [c.undone_by!]),
      apply: () => undoChanges(treeId, [c.undone_by!], `Rétabli : ${c.label}`),
    })

  async function revert(c: ChangeSummary) {
    const ids = await revertTargets(treeId, c.id)
    const n = ids.length
    await confirmChange({
      title: 'Revenir en arrière',
      intro: `L’arbre va revenir à son état d’avant « ${c.label} » (${formatWhen(c.created_at)}). ${n > 1 ? `Les ${n} modifications faites depuis seront annulées.` : 'Cette modification sera annulée.'} Vous pourrez encore changer d’avis ensuite.`,
      confirmLabel: 'Revenir en arrière',
      doneText: 'L’arbre est revenu en arrière.',
      preview: () => previewUndo(treeId, ids),
      apply: () => undoChanges(treeId, ids, `Retour à l’état d’avant « ${c.label} »`),
    })
  }

  return (
    <>
      <TopAppBar title="Historique des modifications" onBack={() => navigate(`/arbre/${treeId}/reglages`)} />
      <main className="page narrow history-page">
        <p className="supporting-text padded">
          Chaque modification de l’arbre est gardée ici. Vous pouvez en annuler une, ou faire revenir l’arbre tel qu’il était avant.
        </p>
        {error && <p className="error-text">{error}</p>}
        {items && items.length === 0 && (
          <div className="empty-state">
            <Icon name="history" size={48} />
            <h2>Aucune modification pour le moment</h2>
            <p>Les prochaines modifications de l’arbre apparaîtront ici.</p>
          </div>
        )}
        <ul className="history-list">
          {items?.map((c) => {
            const undone = c.undone_by !== null
            return (
              <li key={c.id} className={undone ? 'history-item undone' : 'history-item'}>
                <div className="history-head">
                  <span className="list-icon">
                    <Icon name={c.undoes.length ? 'undo' : 'history'} />
                  </span>
                  <span className="text">
                    <span className="headline">{c.label}</span>
                    <span className="supporting">
                      {formatWhen(c.created_at).replace(/^./, (x) => x.toUpperCase())}
                      {c.source !== 'local' && ` · ${c.source}`}
                      {undone && ' · annulée'}
                    </span>
                  </span>
                </div>
                <div className="history-actions">
                  <button className="text" onClick={() => toggle(c)} aria-expanded={!!open[c.id]}>
                    {open[c.id] ? 'Masquer le détail' : 'Voir le détail'}
                  </button>
                  {undone ? (
                    <button className="tonal" onClick={() => redo(c)}>
                      <Icon name="redo" /> Rétablir
                    </button>
                  ) : (
                    <>
                      <button className="tonal" onClick={() => undo(c)}>
                        <Icon name="undo" /> Annuler
                      </button>
                      <button className="text" onClick={() => revert(c)}>
                        Revenir à avant
                      </button>
                    </>
                  )}
                </div>
                {open[c.id] && <ChangeList lines={open[c.id]} />}
              </li>
            )
          })}
        </ul>
        {more && (
          <div className="form-actions">
            <button className="text" onClick={loadMore}>
              Voir les modifications plus anciennes
            </button>
          </div>
        )}
      </main>
    </>
  )
}
