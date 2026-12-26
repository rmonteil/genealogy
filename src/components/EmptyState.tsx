import type { ReactNode } from 'react'
import Icon from './Icon'
import type { IconName } from './icons'

/** Écran ou liste vide : ce qui manque, puis quoi faire. */
export default function EmptyState({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <Icon name={icon} size={48} />
      <h2>{title}</h2>
      {children}
    </div>
  )
}
