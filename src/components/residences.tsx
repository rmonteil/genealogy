import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useChanged } from '../lib/dialogs'
import { fullName } from '../lib/family'
import { EVENTS } from '../lib/sources'
import { when } from '../lib/story'
import { useTree } from '../lib/TreeContext'
import type { Citation, Person, Residence, Source } from '../lib/types'
import { useChangePreview } from './ChangePreview'
import Icon from './Icon'
import Menu, { type MenuItem } from './Menu'
import Modal from './Modal'
import { AiBadge, QualityBadge, useSources } from './sources'

/** au-delà, les autres se déplient : l'histoire de la personne ne doit pas être repoussée trop loin */
const SHOWN = 5

type Proof = { citation: Citation; source: Source }

/** Sources citées sur une fiche, par identifiant de citation. */
function useProofs(person: Person): Map<string, Proof> {
  const all = useSources()
  return useMemo(() => {
    const sources = new Map((all?.sources ?? []).map((s) => [s.id, s]))
    const proofs = new Map<string, Proof>()
    for (const citation of all?.citations ?? []) {
      const source = sources.get(citation.source_id)
      if (source && citation.person_id === person.id) proofs.set(citation.id, { citation, source })
    }
    return proofs
  }, [all, person.id])
}

const dateText = (raw: string) => {
  const text = when(raw) || raw.trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** « Lieux de vie » d'une fiche : où la personne a habité, quand, et d'où on le sait. */
export default function PersonHomes({ person }: { person: Person }) {
  const { data, index, canEdit } = useTree()
  const { change } = useChangePreview()
  const navigate = useNavigate()
  const proofs = useProofs(person)
  const [editing, setEditing] = useState<Residence | 'new' | null>(null)
  const [all, setAll] = useState(false)
  const homes = index.homesOf.get(person.id) ?? []
  if (!canEdit && !homes.length) return null

  // un seul de plus tient dans la place du bouton
  const shown = all || homes.length <= SHOWN + 1 ? homes : homes.slice(0, SHOWN)
  const remove = (r: Residence) =>
    change(`Lieu de vie retiré de la fiche de ${fullName(person)}`, [{ op: 'remove_residence', id: r.id }], { confirmLabel: 'Retirer' })

  return (
    <section>
      <div className="section-head">
        <h3 className="section-title">Lieux de vie</h3>
        {canEdit && (
          <button className="tonal" onClick={() => setEditing('new')} aria-label="Ajouter un lieu de vie">
            <Icon name="add" />
            Ajouter
          </button>
        )}
      </div>
      {homes.length > 0 && (
        <ul className="citation-list">
          {shown.map((r) => {
            const proof = r.citation_id ? proofs.get(r.citation_id) : undefined
            const items: MenuItem[] = [
              ...(canEdit ? [{ label: 'Modifier', icon: 'edit' as const, onSelect: () => setEditing(r) }] : []),
              ...(proof ? [{ label: 'Voir la source', icon: 'open' as const, onSelect: () => navigate(`/arbre/${data.tree.id}/sources?s=${proof.source.id}`) }] : []),
              ...(canEdit ? [{ label: 'Retirer', icon: 'delete' as const, danger: true, onSelect: () => remove(r) }] : []),
            ]
            return (
              <li key={r.id} className="citation home">
                <Icon name="home" />
                <div className="citation-main">
                  <span className="headline">{[r.address, r.place].filter(Boolean).join(', ')}</span>
                  {r.date && <span>{dateText(r.date)}</span>}
                  {proof ? (
                    <span className="citation-title">
                      <span className="supporting">{proof.source.title}</span>
                      <QualityBadge quality={proof.citation.quality} />
                      <AiBadge reading={proof.citation.ai_reading} />
                    </span>
                  ) : (
                    <span className="supporting">Sans source</span>
                  )}
                </div>
                {items.length > 0 && <Menu label={`Actions pour ${r.address || r.place}`} items={items} />}
              </li>
            )
          })}
        </ul>
      )}
      {shown.length < homes.length && (
        <button className="text" onClick={() => setAll(true)}>
          <Icon name="expand-more" />
          Voir les {homes.length - shown.length} autres lieux de vie
        </button>
      )}
      {editing && <HomeDialog person={person} home={editing === 'new' ? null : editing} proofs={[...proofs.values()]} onClose={() => setEditing(null)} />}
    </section>
  )
}

function HomeDialog({ person, home, proofs, onClose }: { person: Person; home: Residence | null; proofs: Proof[]; onClose: () => void }) {
  const { change } = useChangePreview()
  const [place, setPlace] = useState(home?.place ?? '')
  const [address, setAddress] = useState(home?.address ?? '')
  const [date, setDate] = useState(home?.date ?? '')
  const [citationId, setCitationId] = useState(home?.citation_id ?? '')
  const [error, setError] = useState('')
  const unsaved = useChanged([place, address, date, citationId])
  const known = proofs.some((p) => p.citation.id === citationId)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!place.trim() && !address.trim()) return setError('Indiquez au moins la commune ou l’adresse.')
    const values = { place: place.trim(), address: address.trim(), date: date.trim(), citation_id: citationId || null }
    const done = await change(
      home ? `Lieu de vie de ${fullName(person)}` : `Nouveau lieu de vie de ${fullName(person)}`,
      [home ? { op: 'update_residence', id: home.id, values } : { op: 'add_residence', residence: { person_id: person.id, ...values } }],
    )
    if (done) onClose()
  }

  return (
    <Modal title={home ? 'Modifier le lieu de vie' : `Où ${fullName(person)} a vécu`} onClose={onClose} unsaved={unsaved}>
      <form onSubmit={submit} className="person-form" noValidate>
        <label className="field">
          <span>Commune</span>
          <input value={place} onChange={(e) => { setPlace(e.target.value); setError('') }} placeholder="ex. Figeac (Lot)" autoFocus />
        </label>
        <label className="field">
          <span>Adresse, si vous la connaissez</span>
          <input value={address} onChange={(e) => { setAddress(e.target.value); setError('') }} placeholder="ex. 12 rue Blanche" />
        </label>
        <label className="field">
          <span>Quand</span>
          <input value={date} onChange={(e) => setDate(e.target.value)} placeholder="ex. 1911, ou de 1904 à 1910" />
        </label>
        {proofs.length > 0 && (
          <label className="field">
            <span>D’où vient cette information ?</span>
            <select value={known ? citationId : ''} onChange={(e) => setCitationId(e.target.value)}>
              <option value="">Sans source</option>
              {proofs.map(({ citation: c, source: s }) => (
                <option key={c.id} value={c.id}>
                  {[s.title, c.event !== 'general' && EVENTS[c.event], c.page && !c.page.startsWith('http') && c.page].filter(Boolean).join(' · ')}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="supporting-text">
          {proofs.length > 0
            ? 'La liste montre les sources déjà citées sur sa fiche.'
            : 'Pour dire d’où vient cette information, citez d’abord une source sur sa fiche, puis modifiez ce lieu de vie.'}
        </p>
        {error && <p className="error-text" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" className="text" onClick={onClose}>Annuler</button>
          <button className="primary">Continuer</button>
        </div>
      </form>
    </Modal>
  )
}
