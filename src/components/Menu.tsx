import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import type { IconName } from './icons'

export interface MenuItem {
  label: string
  icon?: IconName
  danger?: boolean
  onSelect: () => void
}

/** Menu M3 déroulant ancré sous un bouton icône (⋮). */
export default function Menu({ label, items, icon = 'more' }: { label: string; items: MenuItem[]; icon?: IconName }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    addEventListener('pointerdown', outside)
    addEventListener('keydown', esc)
    return () => {
      removeEventListener('pointerdown', outside)
      removeEventListener('keydown', esc)
    }
  }, [open])
  return (
    <div className="menu-wrap" ref={wrap}>
      <button className="icon-button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={icon} />
      </button>
      {open && (
        <div className="menu" role="menu">
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              className={it.danger ? 'menu-item danger' : 'menu-item'}
              onClick={() => {
                setOpen(false)
                it.onSelect()
              }}
            >
              {it.icon && <Icon name={it.icon} />}
              <span>{it.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
