import { useState, type ReactNode } from 'react'
import Icon from './Icon'

/** Écran où le panneau se replie pour laisser la place au dessin : téléphone, ou petite fenêtre (même règle dans responsive.css). */
const SMALL = '(max-width: 599px), (max-width: 899px) and (max-height: 700px)'
export const isSmallScreen = () => matchMedia(SMALL).matches

/** Largeur laissée au dessin, estimée avant le premier affichage (onglets et panneau à gauche à partir de 900 px). */
export function drawingWidth(): number {
  const unit = parseFloat(getComputedStyle(document.documentElement).fontSize) / 18
  const rail = innerWidth >= 600 ? 90 * unit : 0
  const pane = innerWidth >= 900 ? Math.min(320 * unit, Math.max(320, innerWidth * 0.32)) : 0
  return innerWidth - rail - pane - 24
}

/**
 * Panneau à côté d'un dessin (Arbre, Lignées). Sur petit écran, seuls `head` (la personne et l'action principale)
 * et un bouton pour ouvrir le reste sont montrés : le dessin garde presque tout l'écran.
 */
export default function SidePane({ head, options, children }: { head: ReactNode; options: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <aside className={open ? 'side-pane' : 'side-pane is-folded'}>
      <div className="pane-head">
        {head}
        <button className="tonal pane-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={open ? 'expand-more' : 'settings'} />
          {open ? 'Fermer' : options}
        </button>
      </div>
      {children}
    </aside>
  )
}

/**
 * Partie du panneau repliée au départ : ce qui sert de temps en temps. Elle reste comme on l'a laissée.
 * `note` : sous le titre quand c'est replié, dit ce qu'on y trouve ou ce qui est allumé.
 */
export function PaneFold({ id, title, note, children }: { id: string; title: string; note?: string; children: ReactNode }) {
  const key = `pane.${id}`
  const [open, setOpen] = useState(() => localStorage.getItem(key) === '1')
  const toggle = () => {
    localStorage.setItem(key, open ? '0' : '1')
    setOpen(!open)
  }
  return (
    <section className="pane-fold">
      <button className="pane-fold-title" aria-expanded={open} onClick={toggle}>
        <span>
          {title}
          {note && !open && <small>{note}</small>}
        </span>
        <Icon name={open ? 'expand-less' : 'expand-more'} />
      </button>
      {open && <div className="pane-fold-body">{children}</div>}
    </section>
  )
}
