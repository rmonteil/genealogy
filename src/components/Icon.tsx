import { scaled } from '../lib/preferences'
import { ICONS, type IconName } from './icons'

export default function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" viewBox="0 -960 960 960" style={size === 24 ? undefined : { width: scaled(size), height: scaled(size) }} aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  )
}
