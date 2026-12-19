import { useEffect, useRef, type ReactNode } from 'react'
import Icon from './Icon'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
}

/**
 * Dialogue M3 « plein » (formulaires, visionneuse) : coins de 28 px, surface-container-high,
 * croix de fermeture. Échap le ferme ; pas l'appui sur le voile, pour ne pas perdre une saisie.
 */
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
        <button className="icon-button" onClick={onClose} aria-label="Fermer" title="Fermer">
          <Icon name="close" />
        </button>
        <h2>{title}</h2>
      </header>
      <div className="modal-body">{children}</div>
    </dialog>
  )
}
