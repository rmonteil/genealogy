import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import AddRelativeDialog from '../components/AddRelativeDialog'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import type { IconName } from '../components/icons'
import PersonCard, { DatingTag } from '../components/PersonCard'
import PersonForm, { emptyPerson } from '../components/PersonForm'
import PersonSearch from '../components/PersonSearch'
import ProbableLegend from '../components/ProbableLegend'
import { useProbable } from '../components/sources'
import TimeAxis, { TimeLines } from '../components/TimeAxis'
import TopAppBar from '../components/TopAppBar'
import VisitedTrail from '../components/VisitedTrail'
import { useChangePreview } from '../components/ChangePreview'
import { birthYears } from '../lib/birthYears'
import { newId } from '../lib/changes'
import { fullName, lifeSpan, yearOf } from '../lib/family'
import { CARD_H, CARD_W, ROW, computeLayout, type LayoutNode, type PlaceholderKind } from '../lib/layout'
import type { CardDetail } from '../components/PersonCard'
import { useTrail } from '../lib/navigation'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import { listTrees } from '../lib/api'
import { cardZoom, getTreeArrangement, setTreeArrangement, type TreeArrangement } from '../lib/preferences'
import { perTree } from '../lib/perTree'
import { computeTimeLayout, tickStep, ticks, YEAR_H } from '../lib/timeLayout'
import { intersects, offsetX, useZoomPan, visibleRect } from '../lib/useZoomPan'
import { PROBABLE_HELP } from '../lib/proof'
import type { Person } from '../lib/types'

/** assez petit pour voir d'un coup un arbre de plusieurs milliers de personnes */
const TREE_MIN_ZOOM = 0.03
/** générations affichées d'emblée au-dessus et au-dessous de la personne centrale */
const ANCESTORS = 4
const DESCENDANTS = 3

/** années de naissance, estimées ou non : gardées tant que l'arbre ne change pas */
const yearsOf = perTree(birthYears)

/** branches dépliées, gardées le temps d'ouvrir une fiche */
let unfolded: { treeId: string; expanded: ReadonlySet<string>; all: boolean } = { treeId: '', expanded: new Set(), all: false }

const ARRANGEMENTS: Array<{ value: TreeArrangement; label: string }> = [
  { value: 'generations', label: 'Générations' },
  { value: 'dates', label: 'Dates' },
]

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
  const [params] = useSearchParams()
  const navigate = useNavigate()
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

  // quelques générations autour de la personne, puis chaque branche se déplie d'un appui (ou tout l'arbre d'un coup) ;
  // seules les cartes proches de la zone visible sont dessinées, même pour des milliers de personnes
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => (unfolded.treeId === data.tree.id ? unfolded.expanded : new Set()))
  const [unfoldAll, setUnfoldAll] = useState(() => unfolded.treeId === data.tree.id && unfolded.all)
  // en revenant d'une fiche, l'arbre est déplié comme on l'a laissé
  useEffect(() => {
    unfolded = { treeId: data.tree.id, expanded, all: unfoldAll }
  }, [data.tree.id, expanded, unfoldAll])
  // hauteur des cartes : une rangée par génération, ou l'année de naissance (échelle de temps à gauche)
  const [arrangement, setArrangement] = useState<TreeArrangement>(getTreeArrangement)
  const byDates = arrangement === 'dates'
  const years = byDates ? yearsOf(index) : null
  const layout = useMemo(() => {
    if (!focusId) return null
    const opts = {
      ancestors: unfoldAll ? Infinity : ANCESTORS,
      descendants: unfoldAll ? Infinity : DESCENDANTS,
      expanded,
    }
    return (years && computeTimeLayout(index, focusId, opts, years)) ?? computeLayout(index, focusId, { ...opts, placeholders: canEdit })
  }, [index, focusId, canEdit, expanded, unfoldAll, years])
  // une branche dépliée reste sous le doigt : on retient où était sa carte à l'écran
  const keepInPlace = useRef<{ personId: string; sx: number; sy: number } | null>(null)

  const { zoom, zoomRef, zoomAt, resetZoom, panHandlers, view } = useZoomPan(scroller, layout?.width, { minZoom: TREE_MIN_ZOOM, baseZoom: cardZoom() })
  const area = useMemo(() => (layout && view.width ? visibleRect(view, zoom, layout.width) : null), [layout, view, zoom])
  const shownNodes = useMemo(
    () => (layout && area ? layout.nodes.filter((n) => intersects(area, n.x - CARD_W / 2, n.y, CARD_W, CARD_H)) : []),
    [layout, area],
  )
  // personnes encore repliées (un ancêtre commun à deux branches repliées compte deux fois : ordre de grandeur)
  const folded = useMemo(() => (layout ? layout.nodes.reduce((s, n) => s + (n.moreUp ?? 0) + (n.moreDown ?? 0), 0) : 0), [layout])
  // de loin, des cartes simplifiées : moins d'éléments à dessiner, et un nom lisible plus longtemps
  // (sans les cases « Ajouter… » ni leurs traits)
  const detail: CardDetail = zoom >= 0.5 ? 'full' : zoom >= 0.2 ? 'name' : 'dot'
  const shownEdges = useMemo(
    () =>
      layout && area
        ? layout.edges.filter(
            (e) => (detail === 'full' || e.persons.length === 2) && intersects(area, e.box[0], e.box[1], e.box[2], e.box[3]),
          )
        : [],
    [layout, area, detail],
  )

  const scale = layout?.scale
  const marks = useMemo(() => {
    if (!layout || !scale) return []
    const step = tickStep(YEAR_H * zoom)
    return ticks(scale.yearAt(0), scale.yearAt(layout.height), step).map((year) => ({ year, y: scale.yOf(year) * zoom }))
  }, [layout, scale, zoom])
  /** la plus ancienne naissance écrite sur une fiche, parmi les cartes affichées */
  const oldest = useMemo(
    () =>
      scale
        ? layout!.nodes.reduce<LayoutNode | null>((a, n) => (n.dating?.kind !== 'estimated' && (!a || n.y < a.y) ? n : a), null)
        : null,
    [layout, scale],
  )
  const goTo = (n: LayoutNode) => {
    const el = scroller.current
    if (!el || !layout) return
    const z = zoomRef.current
    el.scrollTo({
      left: n.x * z + offsetX(el.clientWidth, layout.width * z) - el.clientWidth / 2,
      top: (n.y + CARD_H / 2) * z - el.clientHeight / 2,
      behavior: 'smooth',
    })
  }

  /** Réduit le dessin pour voir tout l'arbre (ou le plus possible) d'un coup. */
  const showAll = () => {
    const el = scroller.current
    if (!el || !layout) return
    zoomAt(Math.min(1, (el.clientWidth - 16) / layout.width, (el.clientHeight - 16) / layout.height))
  }

  // recentre la vue sur la personne choisie (ou garde en place la branche qu'on vient de déplier)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !layout) return
    const z = zoomRef.current
    const keep = keepInPlace.current
    keepInPlace.current = null
    const kept = keep && layout.nodes.find((n) => n.personId === keep.personId)
    if (keep && kept) {
      const ox = offsetX(el.clientWidth, layout.width * z)
      el.scrollLeft = kept.x * z + ox - keep.sx
      el.scrollTop = kept.y * z - keep.sy
      return
    }
    el.scrollTo({
      left: layout.focusX * z - el.clientWidth / 2,
      top: (layout.focusY + CARD_H / 2) * z - el.clientHeight / 2,
      behavior: 'smooth',
    })
  }, [layout, recenter, zoomRef])

  const trail = useTrail(index, focusId)
  const setFocus = (id: string) => trail.visit(id, `?p=${id}`)
  /** Déplie la branche au-dessus (ancêtres) ou au-dessous (descendants) d'une carte, sans bouger la vue. */
  const unfold = (n: LayoutNode) => {
    const el = scroller.current
    if (el && layout) {
      const z = zoomRef.current
      keepInPlace.current = {
        personId: n.personId!,
        sx: n.x * z + offsetX(el.clientWidth, layout.width * z) - el.scrollLeft,
        sy: n.y * z - el.scrollTop,
      }
    }
    setExpanded((s) => new Set(s).add(n.personId!))
  }
  // appuis sur les cartes : fonctions stables, pour ne redessiner que les cartes qui changent
  const actions = { pick: (n: LayoutNode) => (n.isFocus ? navigate(`/arbre/${data.tree.id}/personne/${n.personId}`) : setFocus(n.personId!)), unfold }
  const latest = useRef(actions)
  useLayoutEffect(() => {
    latest.current = actions
  })
  const onPick = useCallback((n: LayoutNode) => latest.current.pick(n), [])
  const onUnfold = useCallback((n: LayoutNode) => latest.current.unfold(n), [])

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
            <button className="icon-button" onClick={showAll} aria-label="Voir tout l’arbre" title="Voir tout l’arbre">
              <Icon name="fit-screen" />
            </button>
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
          <div className="focus-summary" {...personTarget(focus.id)}>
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

          <div className="tree-arrangement">
            <p className="supporting-text" id="arrangement-label">Ranger l’arbre par</p>
            <div className="segmented" role="radiogroup" aria-labelledby="arrangement-label">
              {ARRANGEMENTS.map((a) => (
                <button
                  key={a.value}
                  role="radio"
                  aria-checked={arrangement === a.value}
                  className={arrangement === a.value ? 'on' : ''}
                  onClick={() => {
                    setTreeArrangement(a.value)
                    setArrangement(a.value)
                  }}
                >
                  {arrangement === a.value && <Icon name="check" size={18} />}
                  {a.label}
                </button>
              ))}
            </div>
            {scale && (
              <p className="supporting-text">
                Plus une carte est haute, plus la naissance est ancienne.
                {layout.nodes.some((n) => n.dating?.kind === 'estimated') &&
                  ' Une année suivie d’un « ? » est estimée d’après la famille.'}
              </p>
            )}
            {byDates && !scale && (
              <p className="supporting-text">Aucune date dans cette famille : l’arbre reste rangé par générations.</p>
            )}
            {oldest && !oldest.isFocus && (
              <button className="text" onClick={() => goTo(oldest)}>
                <Icon name="expand-less" />
                Aller au plus ancien ({yearOf(index.byId.get(oldest.personId!)!.birth_date)})
              </button>
            )}
          </div>

          <div className="tree-unfold">
            <p className="supporting-text">
              {layout.persons} personne{layout.persons > 1 ? 's' : ''} affichée{layout.persons > 1 ? 's' : ''}, sur{' '}
              {layout.generations} génération{layout.generations > 1 ? 's' : ''}.
              {folded > 0 && !unfoldAll && ' Touchez une flèche au bord de l’arbre pour déplier une branche.'}
            </p>
            {unfoldAll || expanded.size > 0 ? (
              <button
                className="tonal"
                onClick={() => {
                  setUnfoldAll(false)
                  setExpanded(new Set())
                  resetZoom()
                  setRecenter((r) => r + 1)
                }}
              >
                <Icon name="unfold-less" />
                Replier l’arbre
              </button>
            ) : null}
            {!unfoldAll && folded > 0 && (
              <button
                className="tonal"
                onClick={() => {
                  setUnfoldAll(true)
                  setRecenter((r) => r + 1)
                }}
              >
                <Icon name="unfold-more" />
                Tout déplier ({folded} de plus)
              </button>
            )}
          </div>
          <ProbableLegend count={probable.size} />
          {layout?.edges.some((e) => e.second) && (
            <div className="probable-legend">
              <p className="probable-legend-row">
                <span className="legend-swatch second" aria-hidden />
                <span>Lien vers une personne déjà dessinée ailleurs (souvent un mariage entre cousins)</span>
              </p>
            </div>
          )}
          <p className="supporting-text hint">
            Touchez une personne pour afficher sa famille. Faites glisser pour vous déplacer. Pour zoomer : pincez avec deux
            doigts, ou Ctrl + molette. Clic droit sur une personne, ou appui long avec le doigt : ses raccourcis.
          </p>
        </aside>

        <div className={`tree-stage${scale ? ' has-axis' : ''}`}>
          <VisitedTrail focusId={focus.id} trail={trail} onHome={setFocus} />
          {scale && <TimeAxis marks={marks} scroller={scroller} />}
          <div
            className="tree-canvas"
            ref={scroller}
            {...panHandlers}
          >
            <div style={{ width: layout.width * zoom, height: layout.height * zoom, minWidth: '100%', minHeight: '100%', position: 'relative' }}>
              {scale && <TimeLines marks={marks} />}
              <div
                className="tree-inner"
                style={{
                  width: layout.width,
                  height: layout.height,
                  transform: `scale(${zoom})`,
                  left: `max(0px, calc(50% - ${(layout.width * zoom) / 2}px))`,
                }}
              >
                <svg
                  className="tree-lines"
                  width={layout.width}
                  height={layout.height}
                  style={{ '--line-w': Math.max(2, 1.5 / zoom) } as React.CSSProperties}
                  aria-hidden
                >
                  {shownEdges.map((e) => (
                    <polyline
                      key={e.key}
                      className={`${e.kind === 'union' ? 'line-union' : 'line-parent'}${e.second ? ' is-second' : ''}${e.persons.some((id) => probable.has(id)) ? ' is-probable' : ''}`}
                      points={e.points.map((p) => p.join(',')).join(' ')}
                    />
                  ))}
                </svg>
                {shownNodes.map((n) =>
                  n.placeholder ? (
                    detail === 'full' && <AddCard key={n.key} node={n} onAdd={setAdding} />
                  ) : (
                    <NodeCard
                      key={n.key}
                      node={n}
                      person={index.byId.get(n.personId!)!}
                      probable={probable.has(n.personId!)}
                      detail={detail}
                      onPick={onPick}
                      onUnfold={onUnfold}
                    />
                  ),
                )}
              </div>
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

const cardStyle = (n: LayoutNode) => ({ left: n.x - CARD_W / 2, top: n.y, width: CARD_W, height: CARD_H })

/** Une personne de l'arbre avec ses boutons « déplier » : redessinée seulement si elle change, pas à chaque déplacement. */
const NodeCard = memo(function NodeCard({
  node: n,
  person: p,
  probable,
  detail,
  onPick,
  onUnfold,
}: {
  node: LayoutNode
  person: Person
  probable: boolean
  detail: CardDetail
  onPick: (n: LayoutNode) => void
  onUnfold: (n: LayoutNode) => void
}) {
  const far = detail !== 'full'
  return (
    <>
      <PersonCard person={p} focus={n.isFocus} probable={probable} detail={detail} dating={n.dating} style={cardStyle(n)} onClick={() => onPick(n)} />
      {n.dating && !far && <DatingTag dating={n.dating} person={p} x={n.x - CARD_W / 2} y={n.y} />}
      {n.moreUp && <UnfoldButton up count={n.moreUp} node={n} far={far} name={fullName(p)} onClick={() => onUnfold(n)} />}
      {n.moreDown && <UnfoldButton count={n.moreDown} node={n} far={far} name={fullName(p)} onClick={() => onUnfold(n)} />}
    </>
  )
})

/** Case « Ajouter le père », « Ajouter un enfant »… */
const AddCard = memo(function AddCard({ node, onAdd }: { node: LayoutNode; onAdd: (what: { kind: PlaceholderKind; relativeId: string }) => void }) {
  const ph = node.placeholder!
  return (
    <button className="placeholder-card" style={cardStyle(node)} onClick={() => onAdd(ph)}>
      <Icon name={placeholderIcon[ph.kind]} size={28} />
      {placeholderText[ph.kind]}
    </button>
  )
})

/**
 * Bouton « déplier » au-dessus (ancêtres) ou au-dessous (descendants) d'une carte repliée :
 * petit bouton rond de près, grande case (à la place des cartes cachées) de loin, pour rester facile à toucher.
 */
function UnfoldButton({
  up,
  count,
  node,
  far,
  name,
  onClick,
}: {
  up?: boolean
  count: number
  node: LayoutNode
  far: boolean
  name: string
  onClick: () => void
}) {
  const { x, y } = node
  const label = up
    ? `Afficher ${count > 1 ? `${count} ancêtres` : 'un ancêtre'} de plus au-dessus de ${name}`
    : `Afficher ${count > 1 ? `${count} descendants` : 'un descendant'} de plus au-dessous de ${name}`
  return (
    <button
      className={`unfold-button ${up ? 'is-up' : 'is-down'}${far ? ' is-far' : ''}`}
      style={
        far
          ? { left: x - CARD_W / 2, top: up ? y - ROW : y + ROW, width: CARD_W, height: CARD_H }
          : { left: x - UNFOLD_W / 2, top: up ? y - 58 : y + CARD_H + 10 }
      }
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <Icon name={up ? 'expand-less' : 'expand-more'} size={far ? 64 : 22} />
      {count}
    </button>
  )
}
const UNFOLD_W = 96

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
