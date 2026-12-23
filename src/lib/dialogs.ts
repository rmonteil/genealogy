import { useRef, useState, type MouseEvent, type PointerEvent } from 'react'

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

/**
 * Clic à côté d'une `<dialog>`. Le bouton doit être enfoncé ET relâché sur le voile : sélectionner du texte
 * et lâcher la souris dehors ne ferme rien. Le deuxième clic d'un double-clic est ignoré : le premier a pu
 * ouvrir cette fenêtre, ou fermer celle du dessus.
 */
export function useOutsideClick(onOutside: () => void) {
  const pressed = useRef(false)
  const isOutside = (e: MouseEvent<HTMLDialogElement>) => {
    // le voile appartient à la `<dialog>` : on le distingue de ses marges par la position
    if (e.target !== e.currentTarget) return false
    const r = e.currentTarget.getBoundingClientRect()
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
  }
  return {
    onPointerDown: (e: PointerEvent<HTMLDialogElement>) => {
      pressed.current = isOutside(e)
    },
    onClick: (e: MouseEvent<HTMLDialogElement>) => {
      const close = pressed.current && isOutside(e) && e.detail < 2
      pressed.current = false
      if (close) onOutside()
    },
  }
}

/** Vrai quand la saisie n'est plus celle de l'ouverture (`values` : du texte, des nombres, des listes…). */
export function useChanged(values: unknown): boolean {
  const now = JSON.stringify(values)
  const [first] = useState(now)
  return now !== first
}
