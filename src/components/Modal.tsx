import { useEffect, useRef, type ReactNode } from 'react'
import { isMobile } from '../lib/api'
import Icon from './Icon'

let opened = 0

/** Ajoute une étape à l'historique tant que la fenêtre est ouverte ; `onBack` est appelé quand on la quitte par « retour ». */
export function closeOnBack(onBack: () => void): () => void {
  const id = ++opened
  const isMine = () => (history.state as { modal?: number } | null)?.modal === id
  history.pushState({ ...history.state, modal: id }, '')
  const onPop = () => {
    // une fenêtre ouverte par-dessus celle-ci vient de se fermer : on reste ouvert
    if (!isMine()) onBack()
  }
  addEventListener('popstate', onPop)
  return () => {
    removeEventListener('popstate', onPop)
    // fermée autrement : on retire l'étape, sauf si un autre écran ou une autre fenêtre s'est déjà ajouté
    setTimeout(() => {
      if (isMine()) history.back()
    })
  }
}

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  /** occupe toute la fenêtre (image en grand) */
  full?: boolean
}

/**
 * Dialogue M3 « plein » (formulaires, visionneuse) : coins de 28 px, surface-container-high,
 * croix de fermeture. Échap le ferme ; pas l'appui sur le voile, pour ne pas perdre une saisie.
 */
export default function Modal({ title, onClose, children, wide, full }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  // bouton retour du téléphone : il ferme la fenêtre, sans quitter l'écran qui est dessous
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => (isMobile ? closeOnBack(() => close.current()) : undefined), [])
  return (
    <dialog
      ref={ref}
      className={full ? 'modal modal-full' : wide ? 'modal modal-wide' : 'modal'}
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
