import { useId, type ReactNode } from 'react'
import Icon from './Icon'
import type { IconName } from './icons'

/**
 * Les façons de choisir, les mêmes dans toute l'application (docs/DESIGN.md, « Mêmes gestes partout ») :
 * `Segmented` pour une réponse parmi deux à quatre mots courts, `Tabs` pour les parties d'un écran, `Filters` pour
 * trier une liste, `ViewChoice` pour ce que montre un dessin ou un aperçu.
 */

interface Option<T extends string> {
  value: T
  label: string
  title?: string
}

function Buttons<T extends string>({ role, options, value, onChange }: { role: 'radio' | 'tab'; options: Array<Option<T>>; value: T; onChange: (v: T) => void }) {
  return options.map((o) => {
    const on = o.value === value
    return (
      <button key={o.value} type="button" role={role} {...(role === 'tab' ? { 'aria-selected': on } : { 'aria-checked': on })} className={on ? 'on' : ''} title={o.title} onClick={() => onChange(o.value)}>
        {on && <Icon name="check" size={18} />}
        {o.label}
      </button>
    )
  })
}

/** Une réponse parmi quelques mots courts. */
export function Segmented<T extends string>({ label, className, ...choice }: { label: string; className?: string; options: Array<Option<T>>; value: T; onChange: (v: T) => void }) {
  return (
    <div className={className ? `segmented ${className}` : 'segmented'} role="radiogroup" aria-label={label}>
      <Buttons role="radio" {...choice} />
    </div>
  )
}

/** Parties d'un écran : toujours la première chose sous la barre d'application. */
export function Tabs<T extends string>({ label, ...choice }: { label: string; options: Array<Option<T>>; value: T; onChange: (v: T) => void }) {
  return (
    <div className="segmented page-tabs" role="tablist" aria-label={label}>
      <Buttons role="tab" {...choice} />
    </div>
  )
}

/** Tri d'une liste, juste au-dessus d'elle : un seul filtre à la fois, chacun avec son nombre. */
export function Filters<T extends string>({ label, options, value, onChange }: { label: string; options: Array<Option<T> & { count: number }>; value: T; onChange: (v: T) => void }) {
  return (
    <div className="chip-row filters" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} className={value === o.value ? 'chip on' : 'chip'} aria-pressed={value === o.value} title={o.title} onClick={() => onChange(o.value)}>
          {value === o.value && <Icon name="check" size={18} />}
          {o.label} ({o.count.toLocaleString('fr-FR')})
        </button>
      ))}
    </div>
  )
}

/** Ce que montre un dessin ou un aperçu, dans le panneau de gauche. */
export function ViewChoice<T extends string>({ label, options, value, onChange }: {
  label: string
  options: Array<Option<T> & { icon?: IconName; help?: ReactNode; disabled?: boolean }>
  value: T
  onChange: (v: T) => void
}) {
  const id = useId()
  return (
    <div className="view-choices">
      <p className="pane-label" id={id}>{label}</p>
      <div className="view-choice" role="radiogroup" aria-labelledby={id}>
        {options.map((o) => {
          const on = o.value === value
          return (
            <button key={o.value} type="button" role="radio" aria-checked={on} className={on ? 'on' : ''} disabled={o.disabled} title={o.title} onClick={() => !on && onChange(o.value)}>
              <span className="view-choice-mark">{on ? <Icon name="check" size={20} /> : o.icon && <Icon name={o.icon} size={20} />}</span>
              <span>
                {o.label}
                {o.help && <small>{o.help}</small>}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
