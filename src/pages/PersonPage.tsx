import { Fragment, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import AddRelativeDialog from '../components/AddRelativeDialog'
import Avatar from '../components/Avatar'
import { DocumentGrid, UploadDialog } from '../components/documents'
import HighlightDialog, { REASON_ICONS, useRemarkables } from '../components/highlights'
import Icon from '../components/Icon'
import InseeSearchDialog from '../components/InseeSearchDialog'
import Menu, { type MenuItem } from '../components/Menu'
import Modal from '../components/Modal'
import PersonForm, { toInput } from '../components/PersonForm'
import { PersonSources, useProbable } from '../components/sources'
import { PROBABLE_HELP } from '../lib/proof'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { useChangePreview } from '../components/ChangePreview'
import { openLink, openWikipedia } from '../lib/api'
import { isPrivate } from '../lib/site'
import type { Op } from '../lib/changes'
import { childrenSorted, fullName, lifeSpan, orderedParents, partners, siblings, unionBetween } from '../lib/family'
import type { PlaceholderKind } from '../lib/layout'
import { worthSearching } from '../lib/insee'
import { searchLinks } from '../lib/searchLinks'
import { reasonLabel, type ReasonKey } from '../lib/highlights'
import { kinship } from '../lib/kinship'
import { useTree } from '../lib/TreeContext'
import '../styles/frise.css'
import type { Person, Union, UnionKind } from '../lib/types'

const unionLabels: Record<UnionKind, string> = { mariage: 'Mariage', pacs: 'PACS', union: 'Union libre', autre: 'Union' }

export default function PersonPage() {
  const { personId } = useParams()
  const probable = useProbable()
  const remarkable = useRemarkables()
  const { data, index, canEdit, documentsOf } = useTree()
  const { snackbar } = useUi()
  const { change } = useChangePreview()
  const showWiki = async (url: string) => {
    try {
      await openWikipedia(url)
    } catch (err) {
      snackbar((err as Error).message)
    }
  }
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [adding, setAdding] = useState<PlaceholderKind | null>(null)
  const [editUnion, setEditUnion] = useState<Union | null>(null)
  const [storyOpen, setStoryOpen] = useState(false)
  const [insee, setInsee] = useState(false)
  const [highlighting, setHighlighting] = useState(false)
  const person = personId ? index.byId.get(personId) : undefined
  const treeUrl = `/arbre/${data.tree.id}`

  if (!person) {
    return (
      <>
        <TopAppBar title="Fiche introuvable" backTo={treeUrl} />
        <main className="page">
          <p className="supporting-text">Cette personne n’existe pas ou a été supprimée.</p>
        </main>
      </>
    )
  }

  const back = () => navigate(`${treeUrl}?p=${person.id}`)
  const go = (id: string) => navigate(`${treeUrl}/personne/${id}`)
  const [father, mother] = orderedParents(index, person.id)
  const kids = childrenSorted(index, person.id)
  const mates = partners(index, person.id)
  const sibs = siblings(index, person.id)
  const docs = documentsOf(person.id)
  const e = person.sex === 'F' ? 'e' : ''
  const rootId = data.tree.root_person_id
  const root = rootId && rootId !== person.id ? index.byId.get(rootId) : undefined
  const kin = root ? kinship(index, person.id, root.id) : null
  const reasons = remarkable.shown.filter((f) => f.person.id === person.id)
  const kinUrl = (b?: string) => `${treeUrl}/parente?a=${person.id}${b ? `&b=${b}` : ''}`

  async function remove() {
    const done = await change(`Suppression de ${fullName(person)}`, [{ op: 'delete_person', id: person!.id }], {
      intro: 'Ses liens de famille seront retirés. Ses documents restent dans l’arbre. Vous pourrez annuler depuis l’historique.',
      confirmLabel: 'Supprimer',
      doneText: `${fullName(person)} a été supprimé${e} de l’arbre.`,
    })
    if (done) navigate(treeUrl)
  }

  async function unlink(other: Person, op: Op) {
    await change(`Lien retiré entre ${fullName(other)} et ${fullName(person)}`, [op], {
      intro: `${fullName(other)} restera dans l’arbre, mais ne sera plus relié${other.sex === 'F' ? 'e' : ''} à ${fullName(person)}.`,
      confirmLabel: 'Retirer le lien',
    })
  }

  const facts: Array<[string, string]> = []
  const birth = [person.birth_date, person.birth_place && `à ${person.birth_place}`].filter(Boolean).join(' ')
  const death = [person.death_date, person.death_place && `à ${person.death_place}`].filter(Boolean).join(' ')
  if (birth) facts.push(['Naissance', birth])
  if (death) facts.push(['Décès', death])
  else if (person.is_deceased) facts.push(['Décès', 'Date inconnue'])
  if (person.birth_name) facts.push(['Nom de naissance', person.birth_name])
  if (person.occupation) facts.push(['Métier', person.occupation])

  // actions rares d'une ligne de parenté (modifier l'union, retirer le lien) : dans un menu ⋮ par ligne
  const relative = (p: Person, onUnlink?: Op, extra?: React.ReactNode, more: MenuItem[] = []) => {
    const items: MenuItem[] = canEdit
      ? [...more, ...(onUnlink ? [{ label: 'Retirer ce lien', icon: 'unlink' as const, danger: true, onSelect: () => unlink(p, onUnlink) }] : [])]
      : []
    return (
      <li key={p.id} className="relative-row">
        <button className="list-item" onClick={() => go(p.id)}>
          <Avatar person={p} size={48} />
          <span className="text">
            <span className="headline">{fullName(p)}</span>
            <span className="supporting">{lifeSpan(p)}</span>
            {extra}
          </span>
        </button>
        {items.length > 0 && <Menu label={`Actions pour ${fullName(p)}`} items={items} />}
      </li>
    )
  }

  const addItem = (kind: PlaceholderKind, label: string) =>
    canEdit && (
      <li>
        <button className="list-item add-item" onClick={() => setAdding(kind)}>
          <span className="add-icon"><Icon name="add" /></span>
          <span className="headline">{label}</span>
        </button>
      </li>
    )

  return (
    <>
      <TopAppBar
        title={fullName(person)}
        backTo={`${treeUrl}?p=${person.id}`}
        actions={
          <>
            {canEdit && (
              <button className="icon-button" onClick={() => setEditing(true)} aria-label="Modifier" title="Modifier">
                <Icon name="edit" />
              </button>
            )}
            <Menu
              label="Plus d’actions"
              items={[
                { label: 'Voir dans l’arbre', icon: 'tree', onSelect: back },
                { label: 'Lien de parenté avec…', icon: 'kinship', onSelect: () => navigate(kinUrl()) },
                ...(canEdit ? [{ label: 'Envoyer sa branche…', icon: 'share' as const, onSelect: () => navigate(`${treeUrl}/envoyer?p=${person.id}`) }] : []),
                ...(canEdit ? [{ label: 'Imprimer sa branche…', icon: 'print' as const, onSelect: () => navigate(`${treeUrl}/impression?p=${person.id}`) }] : []),
                ...(canEdit ? [{ label: 'Ajouter des documents', icon: 'upload' as const, onSelect: () => setUploading(true) }] : []),
                ...(canEdit ? [{ label: 'Mettre en avant…', icon: 'award' as const, onSelect: () => setHighlighting(true) }] : []),
                ...(canEdit && worthSearching(person)
                  ? [{ label: 'Chercher son décès (INSEE)', icon: 'search' as const, onSelect: () => setInsee(true) }]
                  : []),
                ...(canEdit ? [{ label: 'Supprimer de l’arbre', icon: 'delete' as const, danger: true, onSelect: remove }] : []),
              ]}
            />
          </>
        }
      />
      <main className="page person-page">
        <header className="person-header">
          <Avatar person={person} size={144} />
          <div className="person-header-text">
            <h2 className="headline">{fullName(person)}</h2>
            {lifeSpan(person) && <p className="supporting-text big">{lifeSpan(person)}</p>}
            {probable.has(person.id) && (
              <p className="supporting-text">
                <span className="probable-tag">Probable</span> {PROBABLE_HELP.replace(/^Probable : /, '').replace(/^./, (c) => c.toUpperCase())}
              </p>
            )}
            {isPrivate(person.id) && (
              <p className="supporting-text private-note">
                <Icon name="visibility-off" size={18} /> Personne vivante : pour protéger sa vie privée, ce site ne montre que son nom.
              </p>
            )}
            {((root && kin?.label) || reasons.length > 0) && <div className="chip-row">
            {root && kin?.label && (
              <button className="chip person-kin" onClick={() => navigate(kinUrl(root.id))} title="Voir le lien de parenté">
                <Icon name="kinship" size={18} />
                {kin.label.charAt(0).toUpperCase() + kin.label.slice(1)} de {fullName(root)}
              </button>
            )}
            {reasons.map((f) => (
              <button
                key={f.reason}
                className="chip person-kin"
                title="Voir les personnes remarquables"
                onClick={() => navigate(`${treeUrl}/remarquables?raison=${f.reason}`)}
              >
                <Icon name={REASON_ICONS[f.reason as ReasonKey] ?? 'star'} size={18} />
                {reasonLabel(f.reason)}
              </button>
            ))}
            </div>}
            {facts.length > 0 && (
              <dl className="facts">
                {facts.map(([k, v]) => (
                  <div key={k} className="fact">
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="person-actions">
              <button className="tonal" onClick={() => navigate(`${treeUrl}/personne/${person.id}/frise`)}>
                <Icon name="timeline" />
                Frise de sa vie
              </button>
              <button className="tonal" onClick={() => navigate(`${treeUrl}/personne/${person.id}/histoire`)}>
                <Icon name="story" />
                Histoire de sa vie
              </button>
              {person.wikipedia_url && (
                <button className="tonal wiki-button" onClick={() => showWiki(person.wikipedia_url)}>
                  <Icon name="public" />
                  Voir sa page Wikipédia
                  <Icon name="open" size={18} />
                </button>
              )}
            </div>
          </div>
        </header>

        {person.notes && (
          <section>
            <h3 className="section-title">Son histoire</h3>
            <p className={storyOpen ? 'prose' : 'prose clamp'}>{person.notes}</p>
            {person.notes.length > 300 && (
              <button className="text" onClick={() => setStoryOpen(!storyOpen)}>
                {storyOpen ? 'Moins' : 'Plus'}
              </button>
            )}
          </section>
        )}

        <section>
          <div className="section-head">
            <h3 className="section-title">Documents et photos</h3>
            {canEdit && (
              <button className="tonal" onClick={() => setUploading(true)}>
                <Icon name="add" />
                Ajouter
              </button>
            )}
          </div>
          <DocumentGrid documents={docs} emptyText={canEdit ? 'Aucun document pour le moment. Ajoutez des photos, des actes ou des lettres.' : 'Aucun document.'} />
        </section>

        <PersonSources person={person} />
        {searchLinks(person).length > 0 && !isPrivate(person.id) && (
          <section>
            <h3 className="section-title">Chercher sur Internet</h3>
            <p className="supporting-text">La recherche s’ouvre dans votre navigateur, déjà remplie avec son nom et ses dates.</p>
            <div className="chip-row search-links">
              {canEdit && worthSearching(person) && (
                <button className="tonal" onClick={() => setInsee(true)}>
                  <Icon name="search" />
                  Fichier des décès (INSEE)
                </button>
              )}
              {searchLinks(person).map((l) => (
                <button
                  key={l.site}
                  className="tonal"
                  onClick={() => openLink(l.url).catch((err: Error) => snackbar(err.message))}
                >
                  <Icon name="open" />
                  {l.site}
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="family-grid">
          <div>
            <h3 className="section-title">Parents</h3>
            <ul className="list">
              {father ? relative(index.byId.get(father)!, { op: 'remove_parent_link', parent_id: father, child_id: person.id }) : addItem('father', 'Ajouter le père')}
              {mother ? relative(index.byId.get(mother)!, { op: 'remove_parent_link', parent_id: mother, child_id: person.id }) : addItem('mother', 'Ajouter la mère')}
            </ul>
          </div>
          <div>
            <h3 className="section-title">Conjoints</h3>
            <ul className="list">
              {mates.map((id) => {
                const u = unionBetween(index, person.id, id)
                const text = u ? [unionLabels[u.kind], u.date && `le ${u.date}`, u.place && `à ${u.place}`].filter(Boolean).join(' ') : ''
                return (
                  <Fragment key={id}>
                    {relative(
                      index.byId.get(id)!,
                      u ? { op: 'remove_union', id: u.id } : undefined,
                      text ? <span className="supporting">{text}</span> : null,
                      u ? [{ label: 'Modifier l’union', icon: 'edit', onSelect: () => setEditUnion(u) }] : [],
                    )}
                  </Fragment>
                )
              })}
              {addItem('partner', 'Ajouter un conjoint')}
            </ul>
          </div>
          <div>
            <h3 className="section-title">Enfants</h3>
            <ul className="list">
              {kids.map((id) => relative(index.byId.get(id)!, { op: 'remove_parent_link', parent_id: person.id, child_id: id }))}
              {addItem('child', 'Ajouter un enfant')}
            </ul>
          </div>
          {sibs.length > 0 && (
            <div>
              <h3 className="section-title">Frères et sœurs</h3>
              <ul className="list">{sibs.map((id) => relative(index.byId.get(id)!))}</ul>
            </div>
          )}
        </section>
      </main>

      {editing && (
        <Modal title={`Modifier ${fullName(person)}`} onClose={() => setEditing(false)} wide>
          <PersonForm
            initial={person}
            submitLabel="Enregistrer"
            onCancel={() => setEditing(false)}
            onSubmit={async (v) => {
              if (await change(`Fiche de ${fullName(person)}`, [{ op: 'update_person', id: person.id, values: toInput(v) }])) setEditing(false)
            }}
          />
        </Modal>
      )}
      {editUnion && (
        <UnionDialog
          union={editUnion}
          onClose={() => setEditUnion(null)}
          onSave={async (v) => {
            if (await change('Modification de l’union', [{ op: 'update_union', id: editUnion.id, values: v }])) setEditUnion(null)
          }}
        />
      )}
      {insee && (
        <InseeSearchDialog
          person={person}
          onClose={() => setInsee(false)}
          onApply={async (values, label) => {
            // l'aperçu habituel, puis l'enregistrement dans l'historique (annulable)
            setInsee(false)
            await change(label, [{ op: 'update_person', id: person.id, values }], {
              intro: 'Informations reprises du fichier des décès de l’INSEE.',
              doneText: 'Fiche complétée avec le fichier des décès.',
            })
          }}
        />
      )}
      {highlighting && <HighlightDialog person={person} onClose={() => setHighlighting(false)} />}
      {uploading && <UploadDialog personIds={[person.id]} onClose={() => setUploading(false)} />}
      {adding && (
        <AddRelativeDialog
          kind={adding}
          relativeId={person.id}
          onClose={() => setAdding(null)}
          onDone={() => setAdding(null)}
        />
      )}
    </>
  )
}

function UnionDialog({ union, onClose, onSave }: { union: Union; onClose: () => void; onSave: (v: { kind: UnionKind; date: string; place: string }) => Promise<void> }) {
  const [kind, setKind] = useState(union.kind)
  const [date, setDate] = useState(union.date)
  const [place, setPlace] = useState(union.place)
  return (
    <Modal title="Modifier l’union" onClose={onClose}>
      <label className="field">
        <span>Type</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as UnionKind)}>
          {Object.entries(unionLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <label className="field"><span>Date</span><input value={date} onChange={(e) => setDate(e.target.value)} placeholder="ex. 14/06/1952" /></label>
      <label className="field"><span>Lieu</span><input value={place} onChange={(e) => setPlace(e.target.value)} /></label>
      <div className="form-actions">
        <button className="text" onClick={onClose}>Annuler</button>
        <button className="primary" onClick={() => onSave({ kind, date, place })}>Enregistrer</button>
      </div>
    </Modal>
  )
}
