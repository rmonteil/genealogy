import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { fullName } from '../lib/family'
import type { Sheet } from '../lib/sheet'
import { useTree } from '../lib/TreeContext'
import Icon from './Icon'
import PersonDetails, { PersonBarActions } from './PersonDetails'

/** Ouvert par-dessus la fiche, ou saisie en cours : Échap les concerne, pas elle. */
const ON_TOP = 'dialog[open], .menu, .bar-panel'

/**
 * Fiche d'une personne à droite d'un dessin, qui reste utilisable. Se ferme avec sa croix, Échap ou « retour ».
 * `actions` : ce que l'écran propose en plus pour cette personne.
 */
export default function PersonSheet({ sheet, actions }: { sheet: Sheet; actions?: ReactNode }) {
  const { data, index } = useTree()
  const navigate = useNavigate()
  const person = sheet.id ? index.byId.get(sheet.id) : undefined
  const panel = useRef<HTMLElement>(null)
  /** défilée au-delà du nom : il passe dans la barre */
  const [passed, setPassed] = useState(false)

  const isOpen = !!person
  const latest = useRef(sheet)
  useEffect(() => {
    latest.current = sheet
  })
  useEffect(() => setPassed(false), [sheet.id])
  useEffect(() => {
    if (!isOpen) return
    panel.current?.focus({ preventScroll: true })
    // au début de la descente : la fenêtre ou le menu ouverts le sont encore
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector(ON_TOP) || (e.target as Element).closest?.('input, textarea, select')) return
      latest.current.close()
    }
    addEventListener('keydown', onKey, { capture: true })
    return () => {
      removeEventListener('keydown', onKey, { capture: true })
      // le clavier reprend sur la personne qu'on regardait (`latest` n'est mis à jour qu'après)
      const card = document.querySelector<HTMLElement | SVGElement>(`.tree-inner [data-person="${CSS.escape(latest.current.id ?? '')}"]`)
      card?.focus({ preventScroll: true })
    }
  }, [isOpen])

  if (!person) return null
  return (
    <aside className={sheet.room === 'none' ? 'sheet is-cover' : 'sheet'} aria-label={`Fiche de ${fullName(person)}`} ref={panel} tabIndex={-1}>
      <div className="sheet-head">
        <button className="icon-button" onClick={sheet.close} aria-label="Fermer la fiche" title="Fermer la fiche (Échap)">
          <Icon name="close" />
        </button>
        <h2>{passed ? fullName(person) : 'Fiche'}</h2>
        <PersonBarActions person={person} />
      </div>
      <div className="sheet-body" key={person.id} onScroll={(e) => setPassed(e.currentTarget.scrollTop > 120)}>
        <PersonDetails person={person}>
          {actions}
          <button className="tonal" onClick={() => navigate(`/arbre/${data.tree.id}/personne/${person.id}`)}>
            <Icon name="fit-screen" />
            Ouvrir en grand
          </button>
        </PersonDetails>
      </div>
    </aside>
  )
}

/** Classes de `.tree-page` : la place du dessin, du panneau et de la fiche. */
export const pageClass = (sheet: Sheet) =>
  !sheet.id || sheet.room === 'none' ? 'tree-page' : sheet.room === 'all' ? 'tree-page with-sheet keeps-pane' : 'tree-page with-sheet'
