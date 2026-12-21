import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import AddRelativeDialog from '../components/AddRelativeDialog'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import type { IconName } from '../components/icons'
import PersonCard from '../components/PersonCard'
import PersonForm, { emptyPerson } from '../components/PersonForm'
import PersonSearch from '../components/PersonSearch'
import ProbableLegend from '../components/ProbableLegend'
import { useProbable } from '../components/sources'
import TopAppBar from '../components/TopAppBar'
import { useChangePreview } from '../components/ChangePreview'
import { newId } from '../lib/changes'
import { fullName, lifeSpan } from '../lib/family'
import { CARD_H, CARD_W, computeLayout, type PlaceholderKind } from '../lib/layout'
import { useTree } from '../lib/TreeContext'
import { listTrees } from '../lib/api'
import { useZoomPan } from '../lib/useZoomPan'
import { PROBABLE_HELP } from '../lib/proof'

const placeholderText: Record<PlaceholderKind, string> = {
  father: 'Ajouter le père',
  mother: 'Ajouter la mère',
  child: 'Ajouter un enfant',
  partner: 'Ajouter un conjoint',
}
const placeholderIcon: Record<PlaceholderKind, IconName> = {
  father: 'person-add',
  mother: 'person-add',
  child: 'person-add',
  partner: 'favorite',
}

export default function TreePage() {
  const { data, index, canEdit, documentsOf } = useTree()
  const { change } = useChangePreview()
  const probable = useProbable()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const [ancestors, setAncestors] = useState(() => Number(localStorage.getItem('gen.up') ?? 3))
  const [descendants, setDescendants] = useState(() => Number(localStorage.getItem('gen.down') ?? 2))
  const [recenter, setRecenter] = useState(0)
  // plusieurs arbres : le nom de l'arbre ouvert et un retour vers « Mes arbres » en tête du panneau
  const [treeCount, setTreeCount] = useState(1)
  useEffect(() => {
    listTrees().then((t) => setTreeCount(t.length)).catch(() => {})
  }, [])
  const [adding, setAdding] = useState<{ kind: PlaceholderKind; relativeId: string } | null>(null)
  const scroller = useRef<HTMLDivElement>(null)

  const requested = params.get('p')
  const focusId =
    (requested && index.byId.has(requested) && requested) ||
    (data.tree.root_person_id && index.byId.has(data.tree.root_person_id) && data.tree.root_person_id) ||
    data.persons[0]?.id
  const focus = focusId ? index.byId.get(focusId) : undefined

  useEffect(() => localStorage.setItem('gen.up', String(ancestors)), [ancestors])
  useEffect(() => localStorage.setItem('gen.down', String(descendants)), [descendants])

  const layout = useMemo(
    () => (focusId ? computeLayout(index, focusId, { ancestors, descendants, placeholders: canEdit }) : null),
    [index, focusId, ancestors, descendants, canEdit],
  )

  const { zoom, zoomRef, zoomAt, resetZoom, panHandlers } = useZoomPan(scroller, layout?.width)

  // recentre la vue sur la personne choisie
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !layout) return
    const z = zoomRef.current
    el.scrollTo({
      left: layout.focusX * z - el.clientWidth / 2,
      top: (layout.focusY + CARD_H / 2) * z - el.clientHeight / 2,
      behavior: 'smooth',
    })
  }, [layout, recenter, zoomRef])

  const setFocus = (id: string) => setParams({ p: id })
  const openPerson = (id: string) => navigate(`/arbre/${data.tree.id}/personne/${id}`)

  if (!focus || !layout) {
    return <FirstPerson />
  }

  const docCount = documentsOf(focus.id).length

  return (
    <main className="tree-screen">
      <TopAppBar
        title={`Arbre : ${data.tree.name}`}
        actions={
          <>
            <button className="icon-button" onClick={() => zoomAt(zoom / 1.2)} aria-label="Dézoomer" title="Dézoomer (Ctrl + molette)">
              <Icon name="zoom-out" />
            </button>
            <button className="icon-button" onClick={() => zoomAt(zoom * 1.2)} aria-label="Zoomer" title="Zoomer (Ctrl + molette)">
              <Icon name="zoom-in" />
            </button>
            <span className="zoom-level" aria-live="polite">{Math.round(zoom * 100)} %</span>
            <button className="icon-button" onClick={() => { resetZoom(); setRecenter((r) => r + 1) }} aria-label="Recentrer" title="Recentrer">
              <Icon name="focus" />
            </button>
          </>
        }
      >
        <PersonSearch onPick={setFocus} />
      </TopAppBar>

      <div className="tree-page">
        <aside className="side-pane">
          {treeCount > 1 && (
            <Link to="/" className="tree-switch" title="Changer d’arbre">
              <Icon name="tree" size={20} />
              <span className="tree-switch-name">{data.tree.name}</span>
              <span className="tree-switch-action">Changer</span>
            </Link>
          )}
          <div className="focus-summary">
            <Avatar person={focus} size={112} />
            <h2>{fullName(focus)}</h2>
            {lifeSpan(focus) && <p className="supporting-text">{lifeSpan(focus)}</p>}
            {focus.birth_place && <p className="supporting-text">Naissance : {focus.birth_place}</p>}
            {probable.has(focus.id) && <span className="probable-tag" title={PROBABLE_HELP}>Probable</span>}
          </div>
          <Link className="button primary" to={`/arbre/${data.tree.id}/personne/${focus.id}`}>
            <Icon name="person" />
            Voir sa fiche
            {docCount > 0 && <span className="count">· {docCount} document{docCount > 1 ? 's' : ''}</span>}
          </Link>
          {canEdit && data.tree.root_person_id !== focus.id && (
            <button
              className="text"
              onClick={() =>
                change(`${fullName(focus)} affiché à l’ouverture`, [{ op: 'set_root_person', person_id: focus.id }], {
                  doneText: `${fullName(focus)} s’affichera à l’ouverture de l’arbre.`,
                })
              }
            >
              <Icon name="home" />
              Afficher à l’ouverture
            </button>
          )}

          <div className="view-settings">
            <label className="field">
              <span>Ancêtres affichés</span>
              <select value={ancestors} onChange={(e) => setAncestors(Number(e.target.value))}>
                <option value={1}>Parents</option>
                <option value={2}>Grands-parents</option>
                <option value={3}>Arrière-grands-parents</option>
                <option value={4}>4 générations</option>
                <option value={5}>5 générations</option>
              </select>
            </label>
            <label className="field">
              <span>Descendants affichés</span>
              <select value={descendants} onChange={(e) => setDescendants(Number(e.target.value))}>
                <option value={0}>Aucun</option>
                <option value={1}>Enfants</option>
                <option value={2}>Petits-enfants</option>
                <option value={3}>3 générations</option>
              </select>
            </label>
          </div>
          <ProbableLegend count={probable.size} />
          <p className="supporting-text hint">
            Touchez une personne pour afficher sa famille. Faites glisser le fond pour vous déplacer, et Ctrl + molette pour zoomer.
          </p>
        </aside>

        <div
          className="tree-canvas"
          ref={scroller}
          {...panHandlers}
        >
          <div style={{ width: layout.width * zoom, height: layout.height * zoom, minWidth: '100%', minHeight: '100%', position: 'relative' }}>
            <div
              className="tree-inner"
              style={{
                width: layout.width,
                height: layout.height,
                transform: `scale(${zoom})`,
                left: `max(0px, calc(50% - ${(layout.width * zoom) / 2}px))`,
              }}
            >
              <svg className="tree-lines" width={layout.width} height={layout.height} aria-hidden>
                {layout.edges.map((e) => (
                  <polyline
                    key={e.key}
                    className={`${e.kind === 'union' ? 'line-union' : 'line-parent'}${e.persons.some((id) => probable.has(id)) ? ' is-probable' : ''}`}
                    points={e.points.map((p) => p.join(',')).join(' ')}
                  />
                ))}
              </svg>
              {layout.nodes.map((n) => {
                const style = { left: n.x - CARD_W / 2, top: n.y, width: CARD_W, height: CARD_H }
                if (n.placeholder) {
                  const ph = n.placeholder
                  return (
                    <button key={n.key} className="placeholder-card" style={style} onClick={() => setAdding(ph)}>
                      <Icon name={placeholderIcon[ph.kind]} size={28} />
                      {placeholderText[ph.kind]}
                    </button>
                  )
                }
                const p = index.byId.get(n.personId!)!
                return (
                  <PersonCard
                    key={n.key}
                    person={p}
                    focus={n.isFocus}
                    probable={probable.has(p.id)}
                    style={style}
                    onClick={() => (n.isFocus ? openPerson(p.id) : setFocus(p.id))}
                  />
                )
              })}
            </div>
          </div>
        </div>
      </div>

      {adding && (
        <AddRelativeDialog
          kind={adding.kind}
          relativeId={adding.relativeId}
          onClose={() => setAdding(null)}
          onDone={() => setAdding(null)}
        />
      )}
    </main>
  )
}

function FirstPerson() {
  const { data, canEdit } = useTree()
  const { change } = useChangePreview()
  const navigate = useNavigate()
  return (
    <>
      <TopAppBar title={data.tree.name} />
      <main className="page narrow">
        {!canEdit ? (
          <div className="empty-state">
            <Icon name="tree" size={48} />
            <h2>Cet arbre est encore vide</h2>
          </div>
        ) : (
          <>
            <div className="empty-state">
              <Icon name="tree" size={48} />
              <h2>Commençons l’arbre</h2>
              <p className="supporting-text">
                Ajoutez une première personne, par exemple vous-même. Vous pourrez ensuite ajouter ses parents, ses enfants…
              </p>
            </div>
            <div className="card">
              <PersonForm
                initial={emptyPerson()}
                submitLabel="Créer la première personne"
                onCancel={() => navigate('/')}
                onSubmit={async (v) => {
                  const id = newId()
                  const who = [v.first_names, v.last_name].filter(Boolean).join(' ').trim() || 'Sans nom'
                  await change(`Ajout de ${who}`, [
                    { op: 'create_person', person: { ...v, id } },
                    { op: 'set_root_person', person_id: id },
                  ])
                }}
              />
            </div>
          </>
        )}
      </main>
    </>
  )
}
