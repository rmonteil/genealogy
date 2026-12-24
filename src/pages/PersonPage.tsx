import { Fragment, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import { DocumentGrid } from '../components/documents'
import { REASON_ICONS, useRemarkables } from '../components/highlights'
import Icon from '../components/Icon'
import Menu, { type MenuItem } from '../components/Menu'
import Modal from '../components/Modal'
import PersonalNotes from '../components/personalNotes'
import { usePersonActions, usePersonShortcuts } from '../components/PersonMenu'
import { PersonSources, useProbable } from '../components/sources'
import { useChanged } from '../lib/dialogs'
import { PROBABLE_HELP } from '../lib/proof'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { useChangePreview } from '../components/ChangePreview'
import { openLink, openWikipedia } from '../lib/api'
import { isPrivate } from '../lib/site'
import type { Op } from '../lib/changes'
import { childrenSorted, fullName, halfSiblingText, isHalfSibling, lifeSpan, orderedParents, partners, siblings, unionBetween, usageName } from '../lib/family'
import type { PlaceholderKind } from '../lib/layout'
import { worthSearching } from '../lib/insee'
import { searchLinks } from '../lib/searchLinks'
import { reasonLabel, type ReasonKey } from '../lib/highlights'
import { kinship } from '../lib/kinship'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import '../styles/frise.css'
import type { Person, Union, UnionKind } from '../lib/types'

const unionLabels: Record<UnionKind, string> = { mariage: 'Mariage', pacs: 'PACS', union: 'Union libre', autre: 'Union' }

/** déjà des boutons de la fiche : pas répétés dans son menu ⋮ */
const SHOWN_ON_PAGE = new Set(['Modifier', 'Ajouter un proche'])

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
  const actions = usePersonActions()
  const shortcuts = usePersonShortcuts(personId)
  const [editUnion, setEditUnion] = useState<Union | null>(null)
  const [storyOpen, setStoryOpen] = useState(false)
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

  const go = (id: string) => navigate(`${treeUrl}/personne/${id}`)
  const [father, mother] = orderedParents(index, person.id)
  const kids = childrenSorted(index, person.id)
  const mates = partners(index, person.id)
  const sibs = siblings(index, person.id)
  const docs = documentsOf(person.id)
  const rootId = data.tree.root_person_id
  const root = rootId && rootId !== person.id ? index.byId.get(rootId) : undefined
  const kin = root ? kinship(index, person.id, root.id) : null
  const reasons = remarkable.shown.filter((f) => f.person.id === person.id)
  const kinUrl = (b?: string) => `${treeUrl}/parente?a=${person.id}${b ? `&b=${b}` : ''}`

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
  if (usageName(person)) facts.push([person.sex === 'F' ? 'Nom d’épouse' : 'Nom d’usage', usageName(person)])
  if (person.occupation) facts.push(['Métier', person.occupation])

  // actions rares d'une ligne de parenté (modifier l'union, retirer le lien) : dans un menu ⋮ par ligne
  const relative = (p: Person, onUnlink?: Op, extra?: React.ReactNode, more: MenuItem[] = []) => {
    const items: MenuItem[] = canEdit
      ? [...more, ...(onUnlink ? [{ label: 'Retirer ce lien', icon: 'unlink' as const, danger: true, onSelect: () => unlink(p, onUnlink) }] : [])]
      : []
    return (
      <li key={p.id} className="relative-row" {...personTarget(p.id)}>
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
        <button className="list-item add-item" onClick={() => actions.addRelative(person.id, kind)}>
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
              <button className="tonal" onClick={() => actions.edit(person.id)} title="Modifier">
                <Icon name="edit" />
                <span className="wide-label">Modifier</span>
              </button>
            )}
            <Menu label="Plus d’actions" items={[...shortcuts.main.filter((i) => !SHOWN_ON_PAGE.has(i.label)), ...shortcuts.more]} />
          </>
        }
      />
      <main className="page person-page">
        <header className="person-header" {...personTarget(person.id)}>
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
              <button className="chip person-kin" {...personTarget(root.id)} onClick={() => navigate(kinUrl(root.id))} title="Voir le lien de parenté">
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

        <PersonalNotes person={person} />

        <section>
          <div className="section-head">
            <h3 className="section-title">Documents et photos</h3>
            {canEdit && (
              <button className="tonal" onClick={() => actions.addDocuments(person.id)}>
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
                <button className="tonal" onClick={() => actions.searchDeath(person.id)}>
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
              <ul className="list">
                {sibs.map((id) => {
                  const p = index.byId.get(id)!
                  return relative(p, undefined, isHalfSibling(index, person.id, id) ? <span className="supporting">{halfSiblingText(p)}</span> : null)
                })}
              </ul>
            </div>
          )}
        </section>
      </main>

      {editUnion && (
        <UnionDialog
          union={editUnion}
          onClose={() => setEditUnion(null)}
          onSave={async (v) => {
            if (await change('Modification de l’union', [{ op: 'update_union', id: editUnion.id, values: v }])) setEditUnion(null)
          }}
        />
      )}
    </>
  )
}

function UnionDialog({ union, onClose, onSave }: { union: Union; onClose: () => void; onSave: (v: { kind: UnionKind; date: string; place: string }) => Promise<void> }) {
  const [kind, setKind] = useState(union.kind)
  const [date, setDate] = useState(union.date)
  const [place, setPlace] = useState(union.place)
  const unsaved = useChanged([kind, date, place])
  return (
    <Modal title="Modifier l’union" onClose={onClose} unsaved={unsaved}>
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
