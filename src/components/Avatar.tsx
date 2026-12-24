import { thumbnailUrl } from '../lib/api'
import { scaled } from '../lib/preferences'
import { familyName } from '../lib/family'
import { useTree } from '../lib/TreeContext'
import type { Person } from '../lib/types'

export default function Avatar({ person, size = 64 }: { person: Person; size?: number }) {
  const { photoOf } = useTree()
  const photo = photoOf(person.id)
  const url = photo ? thumbnailUrl(photo.storage_path, 320) : ''
  const initials = ((person.first_names[0] ?? '') + (familyName(person)[0] ?? '')).toUpperCase() || '?'
  return (
    <div className={`avatar sex-${person.sex}`} style={{ width: scaled(size), height: scaled(size), fontSize: scaled(size * 0.38) }} aria-hidden>
      {url ? <img src={url} alt="" loading="lazy" decoding="async" /> : <span>{initials}</span>}
    </div>
  )
}
