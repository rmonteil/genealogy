import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon'
import type { IconName } from './icons'

export interface MenuItem {
  label: string
  icon?: IconName
  danger?: boolean
  onSelect?: () => void
  /** sous-menu : remplace la liste, avec « Retour » en tête */
  items?: MenuItem[]
}

/** Entrées d'un menu : flèches, Début et Fin pour se déplacer, Entrée pour choisir. */
export function MenuList({ items, label, onDone }: { items: MenuItem[]; label: string; onDone: (item: MenuItem) => void }) {
  const [sub, setSub] = useState<MenuItem | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const entries = () => [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
  useLayoutEffect(() => {
    // dans un sous-menu, la première vraie entrée plutôt que « Retour »
    entries()[sub ? 1 : 0]?.focus({ preventScroll: true })
  }, [sub])

  const onKeyDown = (e: React.KeyboardEvent) => {
    const all = entries()
    const at = all.indexOf(document.activeElement as HTMLElement)
    const to =
      e.key === 'ArrowDown' ? (at + 1) % all.length
      : e.key === 'ArrowUp' ? (at <= 0 ? all.length : at) - 1
      : e.key === 'Home' ? 0
      : e.key === 'End' ? all.length - 1
      : null
    if (to === null) return
    e.preventDefault()
    all[to]?.focus()
  }

  return (
    <div className="menu-list" role="menu" aria-label={sub?.label ?? label} tabIndex={-1} ref={list} onKeyDown={onKeyDown}>
      {sub && (
        <button role="menuitem" className="menu-item menu-back" aria-label="Retour" onClick={() => setSub(null)}>
          <Icon name="back" />
          <span>{sub.label}</span>
        </button>
      )}
      {(sub?.items ?? items).map((it) => (
        <button
          key={it.label}
          role="menuitem"
          aria-haspopup={it.items ? 'menu' : undefined}
          className={it.danger ? 'menu-item danger' : 'menu-item'}
          onClick={(e) => {
            // double-clic sur « Plus d'actions » : le deuxième clic ne doit pas choisir ce qui vient d'apparaître dessous
            if (e.detail > 1) return
            if (it.items) setSub(it)
            else onDone(it)
          }}
        >
          {it.icon && <Icon name={it.icon} />}
          <span>{it.label}</span>
          {it.items && <Icon name="chevron-right" />}
        </button>
      ))}
    </div>
  )
}

/** Menu M3 déroulant ancré sous un bouton icône (⋮). */
export default function Menu({ label, items, icon = 'more' }: { label: string; items: MenuItem[]; icon?: IconName }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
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
  return (
    <div className="menu-wrap" ref={wrap}>
      <button ref={button} className="icon-button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={icon} />
      </button>
      {open && (
        <div className="menu">
          <MenuList
            items={items}
            label={label}
            onDone={(it) => {
              setOpen(false)
              it.onSelect?.()
            }}
          />
        </div>
      )}
    </div>
  )
}
