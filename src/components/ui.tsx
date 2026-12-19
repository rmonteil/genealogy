import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * Dialogues de confirmation M3 et snackbars, à la place de confirm()/alert()/prompt()
 * (comme dans Robliv).
 */

interface ConfirmOptions {
  title: string
  text?: string
  /** verbe précis : « Supprimer », « Retirer »… */
  confirmLabel: string
  danger?: boolean
  /** demande de recopier ce texte pour confirmer (suppression d'un arbre) */
  typeToConfirm?: string
}

interface UiApi {
  confirm: (o: ConfirmOptions) => Promise<boolean>
  snackbar: (text: string) => void
}

const UiContext = createContext<UiApi>({ confirm: async () => false, snackbar: () => {} })
export const useUi = () => useContext(UiContext)

export function UiProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null)
  const [snack, setSnack] = useState<{ text: string; id: number } | null>(null)

  const confirm = useCallback(
    (o: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ ...o, resolve })),
    [],
  )
  const snackbar = useCallback((text: string) => setSnack({ text, id: Date.now() }), [])

  useEffect(() => {
    if (!snack) return
    const t = setTimeout(() => setSnack(null), 6000)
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
          <button className="text" onClick={() => setSnack(null)}>
            Fermer
          </button>
        </div>
      )}
    </UiContext.Provider>
  )
}

function ConfirmDialog(props: ConfirmOptions & { onDone: (v: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [typed, setTyped] = useState('')
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const ok = !props.typeToConfirm || typed.trim() === props.typeToConfirm.trim()
  return (
    <dialog
      ref={ref}
      className="basic-dialog"
      onCancel={(e) => {
        e.preventDefault()
        props.onDone(false)
      }}
      onClick={(e) => e.target === ref.current && props.onDone(false)}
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
          Annuler
        </button>
        <button className={props.danger ? 'text danger' : 'text'} disabled={!ok} onClick={() => props.onDone(true)}>
          {props.confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
