import { useEffect, useRef, type ReactNode } from 'react'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
}

/** Fenêtre modale basée sur <dialog> (focus et Échap gérés par le navigateur). */
export default function Modal({ title, onClose, children, wide }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'modal modal-wide' : 'modal'}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      aria-label={title}
    >
      <header className="modal-head">
        <h2>{title}</h2>
        <button className="btn btn-ghost" onClick={onClose} aria-label="Fermer">
          ✕ Fermer
        </button>
      </header>
      <div className="modal-body">{children}</div>
    </dialog>
  )
}
