import { useDocumentUrls, useTree } from '../lib/TreeContext'
import type { Person } from '../lib/types'

export default function Avatar({ person, size = 64 }: { person: Person; size?: number }) {
  const { photoOf } = useTree()
  const photo = photoOf(person.id)
  const urls = useDocumentUrls(photo ? [photo.storage_path] : [])
  const url = photo ? urls[photo.storage_path] : undefined
  const initials = ((person.first_names[0] ?? '') + (person.last_name[0] ?? '')).toUpperCase() || '?'
  return (
    <div className={`avatar sex-${person.sex}`} style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden>
      {url ? <img src={url} alt="" /> : <span>{initials}</span>}
    </div>
  )
}
