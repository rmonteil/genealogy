import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import AddRelativeDialog from '../components/AddRelativeDialog'
import Avatar from '../components/Avatar'
import { DocumentGrid, UploadDialog } from '../components/documents'
import Modal from '../components/Modal'
import PersonForm, { toInput } from '../components/PersonForm'
import { deletePerson, removeParentLink, removeUnion, updatePerson, updateUnion } from '../lib/api'
import { childrenSorted, fullName, lifeSpan, orderedParents, partners, siblings, unionBetween } from '../lib/family'
import type { PlaceholderKind } from '../lib/layout'
import { useTree } from '../lib/TreeContext'
import type { Person, UnionKind } from '../lib/types'

const unionLabels: Record<UnionKind, string> = { mariage: 'Marié(e)s', pacs: 'Pacsé(e)s', union: 'En couple', autre: 'Union' }

export default function PersonPage() {
  const { personId } = useParams()
  const { data, index, canEdit, reload, documentsOf } = useTree()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [adding, setAdding] = useState<PlaceholderKind | null>(null)
  const person = personId ? index.byId.get(personId) : undefined

  if (!person) {
    return (
      <div className="page">
        <p>Cette personne n’existe pas ou a été supprimée.</p>
        <Link to={`/arbre/${data.tree.id}`}>← Retour à l’arbre</Link>
      </div>
    )
  }

  const treeUrl = `/arbre/${data.tree.id}`
  const go = (id: string) => navigate(`${treeUrl}/personne/${id}`)
  const [father, mother] = orderedParents(index, person.id)
  const kids = childrenSorted(index, person.id)
  const mates = partners(index, person.id)
  const sibs = siblings(index, person.id)
  const docs = documentsOf(person.id)
  const e = person.sex === 'F' ? 'e' : ''

  async function remove() {
    if (!confirm(`Supprimer ${fullName(person)} de l’arbre ? Ses documents resteront dans l’arbre.`)) return
    await deletePerson(person!.id)
    await reload()
    navigate(treeUrl)
  }

  return (
    <div className="page person-page">
      <div className="breadcrumbs">
        <Link to={`${treeUrl}?p=${person.id}`} className="btn">🌳 Voir dans l’arbre</Link>
      </div>

      <header className="person-header card">
        <Avatar person={person} size={160} />
        <div className="person-header-text">
          <h1>{fullName(person)}</h1>
          {person.birth_name && <p className="big-muted">né{e} {person.birth_name}</p>}
          {lifeSpan(person) && <p className="big-muted">{lifeSpan(person)}</p>}
          <dl className="facts">
            {(person.birth_date || person.birth_place) && (
              <>
                <dt>Naissance</dt>
                <dd>{[person.birth_date, person.birth_place && `à ${person.birth_place}`].filter(Boolean).join(' ')}</dd>
              </>
            )}
            {(person.death_date || person.death_place) && (
              <>
                <dt>Décès</dt>
                <dd>{[person.death_date, person.death_place && `à ${person.death_place}`].filter(Boolean).join(' ')}</dd>
              </>
            )}
            {person.occupation && (
              <>
                <dt>Métier</dt>
                <dd>{person.occupation}</dd>
              </>
            )}
          </dl>
          {canEdit && (
            <div className="actions left">
              <button className="btn btn-primary" onClick={() => setEditing(true)}>✏️ Modifier</button>
              <button className="btn btn-danger" onClick={remove}>🗑️ Supprimer</button>
            </div>
          )}
        </div>
      </header>

      {person.notes && (
        <section className="card">
          <h2>Son histoire</h2>
          <p className="prose">{person.notes}</p>
        </section>
      )}

      <section className="card">
        <div className="section-head">
          <h2>Documents et photos</h2>
          {canEdit && <button className="btn btn-primary" onClick={() => setUploading(true)}>➕ Ajouter des documents</button>}
        </div>
        <DocumentGrid documents={docs} emptyText="Aucun document pour le moment. Ajoutez des photos, des actes ou des lettres !" />
      </section>

      <section className="card">
        <h2>Sa famille</h2>
        <div className="family-grid">
          <FamilyGroup title="Parents">
            {father ? <Relative p={index.byId.get(father)!} go={go} onUnlink={canEdit ? () => removeParentLink(father, person.id).then(reload) : undefined} /> : canEdit && <AddBtn label="Ajouter le père" onClick={() => setAdding('father')} />}
            {mother ? <Relative p={index.byId.get(mother)!} go={go} onUnlink={canEdit ? () => removeParentLink(mother, person.id).then(reload) : undefined} /> : canEdit && <AddBtn label="Ajouter la mère" onClick={() => setAdding('mother')} />}
          </FamilyGroup>

          <FamilyGroup title="Conjoint(s)">
            {mates.map((id) => {
              const u = unionBetween(index, person.id, id)
              return (
                <div key={id} className="relative-with-union">
                  <Relative p={index.byId.get(id)!} go={go} onUnlink={canEdit && u ? () => removeUnion(u.id).then(reload) : undefined} />
                  {u && (
                    <UnionInfo
                      kind={u.kind}
                      date={u.date}
                      place={u.place}
                      canEdit={canEdit}
                      onSave={(v) => updateUnion(u.id, v).then(reload)}
                    />
                  )}
                </div>
              )
            })}
            {canEdit && <AddBtn label="Ajouter un conjoint" onClick={() => setAdding('partner')} />}
          </FamilyGroup>

          <FamilyGroup title="Enfants">
            {kids.map((id) => (
              <Relative key={id} p={index.byId.get(id)!} go={go} onUnlink={canEdit ? () => removeParentLink(person.id, id).then(reload) : undefined} />
            ))}
            {canEdit && <AddBtn label="Ajouter un enfant" onClick={() => setAdding('child')} />}
          </FamilyGroup>

          {sibs.length > 0 && (
            <FamilyGroup title="Frères et sœurs">
              {sibs.map((id) => <Relative key={id} p={index.byId.get(id)!} go={go} />)}
            </FamilyGroup>
          )}
        </div>
      </section>

      {editing && (
        <Modal title={`Modifier ${fullName(person)}`} onClose={() => setEditing(false)} wide>
          <PersonForm
            initial={person}
            submitLabel="Enregistrer"
            onCancel={() => setEditing(false)}
            onSubmit={async (v) => {
              await updatePerson(person.id, toInput(v))
              await reload()
              setEditing(false)
            }}
          />
        </Modal>
      )}
      {uploading && <UploadDialog personIds={[person.id]} onClose={() => setUploading(false)} />}
      {adding && (
        <AddRelativeDialog
          kind={adding}
          relativeId={person.id}
          onClose={() => setAdding(null)}
          onDone={async () => {
            setAdding(null)
            await reload()
          }}
        />
      )}
    </div>
  )
}

function FamilyGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="family-group">
      <h3>{title}</h3>
      <div className="family-list">{children}</div>
    </div>
  )
}

function Relative({ p, go, onUnlink }: { p: Person; go: (id: string) => void; onUnlink?: () => void }) {
  return (
    <div className="relative">
      <button className="relative-main" onClick={() => go(p.id)}>
        <Avatar person={p} size={48} />
        <span>
          <strong>{fullName(p)}</strong>
          <br />
          <span className="muted">{lifeSpan(p)}</span>
        </span>
      </button>
      {onUnlink && (
        <button
          className="btn-link small unlink"
          title="Retirer ce lien (la personne reste dans l’arbre)"
          onClick={() => confirm(`Retirer le lien avec ${fullName(p)} ? La personne reste dans l’arbre.`) && onUnlink()}
        >
          Retirer le lien
        </button>
      )}
    </div>
  )
}

function AddBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className="add-relative" onClick={onClick}>
      <span className="plus">+</span> {label}
    </button>
  )
}

function UnionInfo(props: {
  kind: UnionKind
  date: string
  place: string
  canEdit: boolean
  onSave: (v: { kind: UnionKind; date: string; place: string }) => Promise<unknown>
}) {
  const [edit, setEdit] = useState(false)
  const [kind, setKind] = useState(props.kind)
  const [date, setDate] = useState(props.date)
  const [place, setPlace] = useState(props.place)
  if (!edit) {
    const text = [unionLabels[props.kind], props.date && `le ${props.date}`, props.place && `à ${props.place}`].filter(Boolean).join(' ')
    return (
      <p className="union-info">
        💍 {text}{' '}
        {props.canEdit && <button className="btn btn-link small" onClick={() => setEdit(true)}>modifier</button>}
      </p>
    )
  }
  return (
    <div className="union-edit">
      <select value={kind} onChange={(e) => setKind(e.target.value as UnionKind)} aria-label="Type d’union">
        {Object.entries(unionLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <input value={date} onChange={(e) => setDate(e.target.value)} placeholder="Date" aria-label="Date" />
      <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Lieu" aria-label="Lieu" />
      <button className="btn btn-primary small" onClick={() => props.onSave({ kind, date, place }).then(() => setEdit(false))}>OK</button>
    </div>
  )
}
