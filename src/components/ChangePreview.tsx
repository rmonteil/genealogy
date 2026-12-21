import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { applyOps, describeRows, previewOps, undoChanges, type Applied, type ChangeLine, type Op, type RowChange, type UndoPreview } from '../lib/history'
import { useTree } from '../lib/TreeContext'
import Icon from './Icon'
import Modal from './Modal'
import { useUi } from './ui'

/**
 * Aperçu « avant / après » de toute modification, à valider avant qu'elle soit enregistrée.
 * Voir docs/HISTORIQUE.md.
 *
 *   const { confirmChange, change } = useChangePreview()
 *   await change('Fiche de Jean', [{ op: 'update_person', id, values }])
 *   await confirmChange({ title: 'Fusionner…', preview: () => …, apply: () => … })
 */

export interface ConfirmChangeOptions<T> {
  /** titre de la fenêtre, et libellé dans l'historique */
  title: string
  /** phrase d'explication au-dessus de la liste */
  intro?: string
  /** calcule l'aperçu sans rien changer */
  preview: () => Promise<RowChange[] | UndoPreview>
  /** enregistre pour de vrai (appelé seulement si l'utilisateur valide) */
  apply: () => Promise<T>
  /** texte du bouton (« Enregistrer » par défaut) */
  confirmLabel?: string
  /** message affiché une fois enregistré (« Modification enregistrée. » par défaut) */
  doneText?: string
}

interface Api {
  /** Montre l'aperçu, puis applique si l'utilisateur valide. Renvoie null s'il renonce. */
  confirmChange: <T>(o: ConfirmChangeOptions<T>) => Promise<T | null>
  /** Raccourci pour un lot d'opérations simples sur l'arbre courant. */
  change: (label: string, ops: Op[], o?: Partial<Pick<ConfirmChangeOptions<Applied>, 'intro' | 'confirmLabel' | 'doneText'>>) => Promise<Applied | null>
}

const Ctx = createContext<Api | null>(null)

export function useChangePreview(): Api {
  const v = useContext(Ctx)
  if (!v) throw new Error('useChangePreview hors de ChangePreviewProvider')
  return v
}

interface Pending {
  title: string
  intro?: string
  confirmLabel: string
  lines: ChangeLine[]
  conflicts: ChangeLine[]
  resolve: (ok: boolean) => void
}

export function ChangePreviewProvider({ children }: { children: ReactNode }) {
  const { data, reload } = useTree()
  const { snackbar } = useUi()
  const [pending, setPending] = useState<Pending | null>(null)

  const confirmChange = useCallback(
    async <T,>(o: ConfirmChangeOptions<T>): Promise<T | null> => {
      let p: RowChange[] | UndoPreview
      try {
        p = await o.preview()
      } catch (e) {
        snackbar((e as Error).message)
        return null
      }
      const rows = Array.isArray(p) ? p : p.rows
      const conflicts = Array.isArray(p) ? [] : p.conflicts
      if (rows.length === 0 && conflicts.length === 0) {
        snackbar('Rien n’a changé.')
        return null
      }
      const ok = await new Promise<boolean>((resolve) =>
        setPending({
          title: o.title,
          intro: o.intro,
          confirmLabel: o.confirmLabel ?? 'Enregistrer',
          lines: describeRows(rows, data),
          conflicts: describeRows(conflicts, data),
          resolve,
        }),
      )
      setPending(null)
      if (!ok) return null
      try {
        const out = await o.apply()
        await reload()
        const applied = out as Partial<Applied> | null
        const changeId = applied && typeof applied === 'object' && applied.change ? applied.change.id : null
        snackbar(o.doneText ?? 'Modification enregistrée.', changeId
          ? {
              label: 'Annuler',
              run: async () => {
                try {
                  await undoChanges(data.tree.id, [changeId], `Annulation : ${o.title}`)
                  await reload()
                  snackbar('Modification annulée.')
                } catch (e) {
                  snackbar((e as Error).message)
                }
              },
            }
          : undefined)
        return out
      } catch (e) {
        snackbar((e as Error).message)
        return null
      }
    },
    [data, reload, snackbar],
  )

  const change = useCallback<Api['change']>(
    (label, ops, o) =>
      confirmChange({
        title: label,
        ...o,
        preview: () => previewOps(data.tree.id, ops),
        apply: () => applyOps(data.tree.id, label, ops),
      }),
    [confirmChange, data.tree.id],
  )

  return (
    <Ctx.Provider value={{ confirmChange, change }}>
      {children}
      {pending && (
        <Modal title={pending.title} onClose={() => pending.resolve(false)} wide>
          {pending.conflicts.length > 0 ? (
            <p className="error-text">
              Ces fiches ont été modifiées depuis. Pour revenir en arrière, il faut aussi annuler les modifications plus récentes : utilisez « Revenir à cet état » dans l’historique.
            </p>
          ) : (
            <p className="dialog-text">{pending.intro ?? 'Vérifiez les changements ci-dessous avant de les enregistrer. Vous pourrez toujours revenir en arrière depuis l’historique.'}</p>
          )}
          <ChangeList lines={pending.conflicts.length ? pending.conflicts : pending.lines} />
          <div className="form-actions">
            <button className="text" onClick={() => pending.resolve(false)}>
              {pending.conflicts.length ? 'Fermer' : 'Ne rien changer'}
            </button>
            {pending.conflicts.length === 0 && (
              <button className="primary" onClick={() => pending.resolve(true)} autoFocus>
                <Icon name="check" />
                {pending.confirmLabel}
              </button>
            )}
          </div>
        </Modal>
      )}
    </Ctx.Provider>
  )
}

const KIND_ICON = { add: 'add', edit: 'edit', remove: 'delete' } as const
const KIND_TEXT = { add: 'Ajout', edit: 'Modification', remove: 'Suppression' } as const

/** Liste des changements, avec pour chaque champ l'ancienne et la nouvelle valeur. */
export function ChangeList({ lines }: { lines: ChangeLine[] }) {
  return (
    <ul className="change-list">
      {lines.map((l, i) => (
        <li key={i} className={`change-item ${l.kind}`}>
          <div className="change-title">
            <span className="change-badge" title={KIND_TEXT[l.kind]}>
              <Icon name={KIND_ICON[l.kind]} size={20} />
            </span>
            <span>{l.title}</span>
          </div>
          {l.fields.length > 0 && (
            <table className="change-fields">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">Champ</span>
                  </th>
                  {l.kind !== 'add' && <th scope="col">Avant</th>}
                  <th scope="col">{l.kind === 'add' ? 'Valeur' : 'Après'}</th>
                </tr>
              </thead>
              <tbody>
                {l.fields.map((f) => (
                  <tr key={f.label}>
                    <th scope="row">{f.label}</th>
                    {l.kind !== 'add' && <td className={f.before ? 'before' : 'before empty'}>{f.before || <em>(vide)</em>}</td>}
                    <td className="after">{f.after || <em>(vide)</em>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </li>
      ))}
    </ul>
  )
}
