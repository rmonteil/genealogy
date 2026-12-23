import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { isMobile } from '../lib/api'
import { closeOnBack, useOutsideClick } from '../lib/dialogs'
import Icon from './Icon'
import { ConfirmDialog } from './ui'

const UnsavedContext = createContext<{ current: boolean } | null>(null)

/** Pour un formulaire placé dans une fenêtre qu'il ne dessine pas lui-même : signale une saisie non enregistrée. */
export function useUnsaved(unsaved: boolean) {
  const form = useContext(UnsavedContext)
  // à jour dès l'affichage : le clic à côté peut suivre aussitôt la frappe
  useLayoutEffect(() => {
    if (!form) return
    form.current = unsaved
    return () => {
      form.current = false
    }
  }, [form, unsaved])
}

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  /** occupe toute la fenêtre (image en grand) */
  full?: boolean
  /** saisie ou choix pas encore enregistré : un clic à côté demande avant de fermer (voir `useChanged`) */
  unsaved?: boolean
  /** envoi en cours : un clic à côté ne fait rien */
  busy?: boolean
}

/**
 * Dialogue M3 « plein » (formulaires, visionneuse) : coins de 28 px, surface-container-high,
 * croix de fermeture. Échap et un clic à côté le ferment ; le clic à côté demande d'abord
 * s'il y a une saisie à perdre.
 */
export default function Modal({ title, onClose, children, wide, full, unsaved, busy }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const formUnsaved = useRef(false)
  const [asking, setAsking] = useState(false)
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
  const outside = useOutsideClick(() => {
    if (busy) return
    if (unsaved || formUnsaved.current) setAsking(true)
    else onClose()
  })
  return (
    <dialog
      ref={ref}
      className={full ? 'modal modal-full' : wide ? 'modal modal-wide' : 'modal'}
      onCancel={(e) => {
        // aussi reçu quand on quitte une fenêtre du dessus ou le choix d'un fichier : celle-ci reste ouverte
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        onClose()
      }}
      {...outside}
      aria-label={title}
    >
      <header className="modal-head">
        <button className="icon-button" onClick={onClose} aria-label="Fermer" title="Fermer">
          <Icon name="close" />
        </button>
        <h2>{title}</h2>
      </header>
      <UnsavedContext.Provider value={formUnsaved}>
        <div className="modal-body">{children}</div>
      </UnsavedContext.Provider>
      {asking && (
        <AskBeforeClosing
          onDone={(leave) => {
            setAsking(false)
            if (!leave) return
            // sur téléphone, la question retire d'abord son étape de l'historique
            if (isMobile) addEventListener('popstate', () => setTimeout(() => close.current()), { once: true })
            else onClose()
          }}
        />
      )}
    </dialog>
  )
}

function AskBeforeClosing({ onDone }: { onDone: (leave: boolean) => void }) {
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  })
  useEffect(() => (isMobile ? closeOnBack(() => done.current(false)) : undefined), [])
  return (
    <ConfirmDialog
      title="Fermer sans enregistrer ?"
      text="Vos changements ne sont pas encore enregistrés."
      cancelLabel="Rester ici"
      confirmLabel="Fermer sans enregistrer"
      danger
      onDone={onDone}
    />
  )
}
