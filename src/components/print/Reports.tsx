import LongText from '../LongText'
import { formatDate } from '../../lib/dates'
import { fullName, lifeSpan, orderedParents, partners, siblings, unionBetween, type FamilyIndex } from '../../lib/family'
import { displayName, eclairs, eventClause, g, homes, period, personStory } from '../../lib/reports'
import { descendantList, generationName, sosaList, sosaRelation } from '../../lib/sosa'
import { personTarget } from '../../lib/personShortcuts'
import { useTree } from '../../lib/TreeContext'
import type { Person } from '../../lib/types'
import Avatar from '../Avatar'

const today = () => new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })

function Cover({ title, subtitle }: { title: string; subtitle?: string }) {
  const { data } = useTree()
  return (
    <header className="report-cover">
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
      <p className="muted">
        {data.tree.name} · édité le {today()}
      </p>
    </header>
  )
}

function Story({ index, person, notes }: { index: FamilyIndex; person: Person; notes: boolean }) {
  const s = personStory(index, person)
  return (
    <>
      {s.birth && <p>{s.birth}</p>}
      {s.unions.map((u) => (
        <p key={u}>{u}</p>
      ))}
      {s.homes && <p>{s.homes}</p>}
      {s.death && <p>{s.death}</p>}
      {s.children.length > 0 && (
        <p>
          {s.children.length > 1 ? 'Enfants' : 'Enfant'} : {s.children.join(', ')}.
        </p>
      )}
      {notes && person.notes.trim() && <div className="report-notes"><LongText text={person.notes} paper /></div>}
    </>
  )
}

const genTitle = (gen: number) => (generationName(gen) ? `Génération ${gen} · ${generationName(gen)}` : `Génération ${gen}`)

/** Livre de famille : ascendance (numéros Sosa) ou descendance (numéros d'Aboville), génération par génération. */
export function FamilyBook({ rootId, kind, generations, notes }: { rootId: string; kind: 'ascendance' | 'descendance'; generations: number; notes: boolean }) {
  const { index } = useTree()
  const root = index.byId.get(rootId)!
  const groups = new Map<number, Array<{ key: string; num: string; personId: string; again?: string; relation?: string }>>()
  if (kind === 'ascendance') {
    const firstSosa = new Map<string, number>()
    for (const e of sosaList(index, rootId, generations)) {
      const again = firstSosa.get(e.personId)
      if (again === undefined) firstSosa.set(e.personId, e.sosa)
      const list = groups.get(e.generation) ?? []
      list.push({ key: String(e.sosa), num: String(e.sosa), personId: e.personId, again: again !== undefined ? String(again) : undefined, relation: e.sosa > 1 ? sosaRelation(e.sosa) : undefined })
      groups.set(e.generation, list)
    }
  } else {
    for (const e of descendantList(index, rootId, generations)) {
      const list = groups.get(e.generation) ?? []
      list.push({ key: e.aboville, num: e.aboville, personId: e.personId })
      groups.set(e.generation, list)
    }
  }
  const descTitle = (gen: number) => (gen === 1 ? 'Génération 1' : gen === 2 ? 'Génération 2 · Enfants' : gen === 3 ? 'Génération 3 · Petits-enfants' : `Génération ${gen}`)

  return (
    <article className="report-paper">
      <Cover
        title="Livre de famille"
        subtitle={`${kind === 'ascendance' ? 'Ascendance' : 'Descendance'} de ${displayName(root)}${lifeSpan(root) ? ` (${lifeSpan(root)})` : ''}`}
      />
      {kind === 'ascendance' && (
        <p className="muted">
          Chaque ancêtre porte un numéro : le père de la personne numéro n porte le numéro 2n, sa mère le numéro 2n + 1.
        </p>
      )}
      {kind === 'descendance' && <p className="muted">Les numéros indiquent la place dans la famille : 1.2.3 est le 3ᵉ enfant du 2ᵉ enfant.</p>}
      {[...groups.entries()].map(([gen, list]) => (
        <section key={gen}>
          <h2>{kind === 'ascendance' ? genTitle(gen) : descTitle(gen)}</h2>
          {list.map((e) => {
            const p = index.byId.get(e.personId)!
            return (
              <div key={e.key} className="report-entry" {...personTarget(p.id)}>
                <h3>
                  <span className="num">{e.num}</span>
                  {displayName(p)}
                  {e.relation && <span className="muted"> · {e.relation}</span>}
                </h3>
                {e.again ? <p className="muted">Déjà présenté(e) sous le numéro {e.again}.</p> : <Story index={index} person={p} notes={notes} />}
              </div>
            )
          })}
        </section>
      ))}
    </article>
  )
}

function names(index: FamilyIndex, ids: Array<string | null>) {
  return ids
    .filter((id): id is string => !!id && index.byId.has(id))
    .map((id) => {
      const p = index.byId.get(id)!
      return lifeSpan(p) ? `${fullName(p)} (${lifeSpan(p)})` : fullName(p)
    })
}

/** Une fiche par personne, une par page. */
export function PersonSheets({ personIds, notes, documents }: { personIds: string[]; notes: boolean; documents: boolean }) {
  const { index, documentsOf } = useTree()
  return (
    <article className="report-paper">
      {personIds.map((id) => {
        const p = index.byId.get(id)!
        const parents = names(index, orderedParents(index, id))
        const kids = names(index, index.childrenOf.get(id) ?? [])
        const bros = names(index, siblings(index, id))
        const docs = documents ? documentsOf(id) : []
        const born = eventClause(p.birth_date, p.birth_place)
        const died = eventClause(p.death_date, p.death_place)
        const lived = homes(index, id)
        return (
          <section key={id} className="report-sheet">
            <div className="report-sheet-head" {...personTarget(p.id)}>
              <Avatar person={p} size={88} />
              <div>
                <h1>{displayName(p)}</h1>
                {lifeSpan(p) && <p className="muted">{lifeSpan(p)}</p>}
              </div>
            </div>
            <table className="report-facts">
              <tbody>
                {born && (
                  <tr>
                    <th>Naissance</th>
                    <td>{born}</td>
                  </tr>
                )}
                {(died || p.is_deceased) && (
                  <tr>
                    <th>Décès</th>
                    <td>{died || g('décédé', 'décédée', p)}</td>
                  </tr>
                )}
                {p.occupation && (
                  <tr>
                    <th>Profession</th>
                    <td>{p.occupation}</td>
                  </tr>
                )}
                {lived.length > 0 && (
                  <tr>
                    <th>{lived.length > 1 ? 'Lieux de vie' : 'Lieu de vie'}</th>
                    <td>{lived.map((h, i) => <div key={i}>{h}</div>)}</td>
                  </tr>
                )}
                {parents.length > 0 && (
                  <tr>
                    <th>Parents</th>
                    <td>{parents.join(' et ')}</td>
                  </tr>
                )}
                {partners(index, id).map((pid) => {
                  const other = index.byId.get(pid)!
                  const u = unionBetween(index, id, pid)
                  const when = u ? eventClause(u.date, u.place) : ''
                  return (
                    <tr key={pid}>
                      <th>{u?.kind === 'mariage' ? 'Mariage' : u?.kind === 'pacs' ? 'Pacs' : 'Union'}</th>
                      <td>
                        {fullName(other)}
                        {when && `, ${when}`}
                        {u?.ended && ' (séparés)'}
                      </td>
                    </tr>
                  )
                })}
                {kids.length > 0 && (
                  <tr>
                    <th>{kids.length > 1 ? 'Enfants' : 'Enfant'}</th>
                    <td>{kids.join(', ')}</td>
                  </tr>
                )}
                {bros.length > 0 && (
                  <tr>
                    <th>Frères et sœurs</th>
                    <td>{bros.join(', ')}</td>
                  </tr>
                )}
                {docs.length > 0 && (
                  <tr>
                    <th>Documents</th>
                    <td>
                      {docs.map((d) => (
                        <div key={d.id}>
                          {d.title}
                          {d.doc_date && <span className="muted"> · {formatDate(d.doc_date)}</span>}
                        </div>
                      ))}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {notes && p.notes.trim() && (
              <>
                <h2>Notes</h2>
                <div className="report-notes"><LongText text={p.notes} paper /></div>
              </>
            )}
          </section>
        )
      })}
    </article>
  )
}

/** Liste des éclairs : patronymes, lieux et périodes. */
export function EclairList({ personIds, title }: { personIds: string[]; title: string }) {
  const { index } = useTree()
  const rows = eclairs(index, personIds)
  const surnames = new Set(rows.map((r) => r.surname)).size
  return (
    <article className="report-paper">
      <Cover title="Liste des éclairs" subtitle={title} />
      <p className="muted">
        Pour chaque nom de famille, les lieux où il apparaît (naissances, unions, décès) et sur quelle période : {surnames} nom
        {surnames > 1 ? 's' : ''}, {rows.length} lieu{rows.length > 1 ? 'x' : ''}.
      </p>
      <table className="report-table">
        <thead>
          <tr>
            <th>Nom</th>
            <th>Lieu</th>
            <th>Période</th>
            <th className="n">Événements</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.surname}|${r.place}`}>
              <td className="surname">{i === 0 || rows[i - 1].surname !== r.surname ? r.surname : ''}</td>
              <td>{r.place}</td>
              <td>{period(r)}</td>
              <td className="n">{r.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  )
}
