import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import Icon from './Icon'
import type { IconName } from './icons'

/**
 * Bouton de la barre d'app qui ouvre un panneau de réglages du dessin. Le dessin reste visible et change aussitôt.
 * Se ferme par un appui à côté ou Échap. `active` : ce qui est allumé, compté sur le bouton.
 */
export default function BarPanel({ label, icon, active, children }: { label: string; icon: IconName; active: string[]; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    addEventListener('pointerdown', outside)
    addEventListener('keydown', esc)
    return () => {
      removeEventListener('pointerdown', outside)
      removeEventListener('keydown', esc)
    }
  }, [open])
  const name = active.length ? `${label}, activé : ${active.join(', ')}` : label
  return (
    <div className="bar-panel-wrap" ref={wrap}>
      <button ref={button} className="icon-button" aria-label={name} title={name} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <Icon name={icon} />
        <span className="bar-label-wide">{label}</span>
        {active.length > 0 && <span className="bar-badge">{active.length}</span>}
      </button>
      {open && (
        <section className="bar-panel" id={id} aria-label={label}>
          {children}
        </section>
      )}
    </div>
  )
}
