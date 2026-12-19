import { ICONS, type IconName } from './icons'

export default function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" viewBox="0 -960 960 960" style={{ width: size, height: size }} aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  )
}
