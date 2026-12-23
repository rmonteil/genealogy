import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useOutsideClick } from '../lib/dialogs'

/**
 * Dialogues de confirmation M3 et snackbars, à la place de confirm()/alert()/prompt()
 * (comme dans Robliv).
 */

interface ConfirmOptions {
  title: string
  text?: string
  /** verbe précis : « Supprimer », « Retirer »… */
  confirmLabel: string
  /** « Annuler » par défaut */
  cancelLabel?: string
  danger?: boolean
  /** demande de recopier ce texte pour confirmer (suppression d'un arbre) */
  typeToConfirm?: string
}

export interface SnackAction {
  label: string
  run: () => void | Promise<void>
}

interface UiApi {
  confirm: (o: ConfirmOptions) => Promise<boolean>
  /** message en bas de l'écran, avec éventuellement un bouton (« Annuler ») */
  snackbar: (text: string, action?: SnackAction) => void
}

const UiContext = createContext<UiApi>({ confirm: async () => false, snackbar: () => {} })
export const useUi = () => useContext(UiContext)

export function UiProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null)
  const [snack, setSnack] = useState<{ text: string; id: number; action?: SnackAction } | null>(null)

  const confirm = useCallback(
    (o: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ ...o, resolve })),
    [],
  )
  const snackbar = useCallback((text: string, action?: SnackAction) => setSnack({ text, action, id: Date.now() }), [])

  useEffect(() => {
    if (!snack) return
    // plus long quand il y a un bouton : le temps de lire et de réagir
    const t = setTimeout(() => setSnack(null), snack.action ? 10000 : 6000)
    return () => clearTimeout(t)
  }, [snack])

  return (
    <UiContext.Provider value={{ confirm, snackbar }}>
      {children}
      {pending && (
        <ConfirmDialog
          {...pending}
          onDone={(v) => {
            pending.resolve(v)
            setPending(null)
          }}
        />
      )}
      {snack && (
        <div className="snackbar" role="status" key={snack.id}>
          <span>{snack.text}</span>
          {snack.action && (
            <button
              className="text"
              onClick={() => {
                const run = snack.action!.run
                setSnack(null)
                void run()
              }}
            >
              {snack.action.label}
            </button>
          )}
          <button className="text" onClick={() => setSnack(null)}>
            Fermer
          </button>
        </div>
      )}
    </UiContext.Provider>
  )
}

export function ConfirmDialog(props: ConfirmOptions & { onDone: (v: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [typed, setTyped] = useState('')
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const outside = useOutsideClick(() => props.onDone(false))
  const ok = !props.typeToConfirm || typed.trim() === props.typeToConfirm.trim()
  return (
    <dialog
      ref={ref}
      className="basic-dialog"
      onCancel={(e) => {
        e.preventDefault()
        props.onDone(false)
      }}
      {...outside}
    >
      <h2>{props.title}</h2>
      {props.text && <p className="dialog-text">{props.text}</p>}
      {props.typeToConfirm && (
        <label className="field">
          <span>Recopiez « {props.typeToConfirm} » pour confirmer</span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
        </label>
      )}
      <div className="dialog-actions">
        <button className="text" onClick={() => props.onDone(false)}>
          {props.cancelLabel ?? 'Annuler'}
        </button>
        <button className={props.danger ? 'text danger' : 'text'} disabled={!ok} onClick={() => props.onDone(true)}>
          {props.confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
