import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import AddRelativeDialog from '../components/AddRelativeDialog'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import type { IconName } from '../components/icons'
import PersonCard from '../components/PersonCard'
import PersonForm, { emptyPerson } from '../components/PersonForm'
import PersonSearch from '../components/PersonSearch'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { createPerson, setRootPerson } from '../lib/api'
import { fullName, lifeSpan } from '../lib/family'
import { CARD_H, CARD_W, computeLayout, type PlaceholderKind } from '../lib/layout'
import { useTree } from '../lib/TreeContext'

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
  const { data, index, canEdit, reload, documentsOf } = useTree()
  const { snackbar } = useUi()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const [ancestors, setAncestors] = useState(() => Number(localStorage.getItem('gen.up') ?? 3))
  const [descendants, setDescendants] = useState(() => Number(localStorage.getItem('gen.down') ?? 2))
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(1)
  const anchor = useRef<{ cx: number; cy: number; mx: number; my: number } | null>(null)
  const [recenter, setRecenter] = useState(0)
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
  }, [layout, recenter])

  // après un zoom, garde sous la souris (ou au centre) le même point de l'arbre
  useLayoutEffect(() => {
    const el = scroller.current
    const a = anchor.current
    if (!el || !layout || !a) return
    anchor.current = null
    el.scrollLeft = a.cx * zoom + offsetX(el.clientWidth, layout.width * zoom) - a.mx
    el.scrollTop = a.cy * zoom - a.my
  }, [zoom, layout])

  /** Change le zoom en gardant fixe le point (mx, my) de la zone visible. */
  const zoomAt = (next: number, mx?: number, my?: number) => {
    const el = scroller.current
    if (!el || !layout) return
    const z = zoomRef.current
    const target = clampZoom(next)
    if (target === z) return
    mx ??= el.clientWidth / 2
    my ??= el.clientHeight / 2
    anchor.current = {
      cx: (el.scrollLeft + mx - offsetX(el.clientWidth, layout.width * z)) / z,
      cy: (el.scrollTop + my) / z,
      mx,
      my,
    }
    zoomRef.current = target
    setZoom(target)
  }

  // Ctrl + molette (ou pincement du pavé tactile) : zoom autour de la souris.
  // Écouteur natif « non passif » pour pouvoir empêcher le zoom de toute la fenêtre.
  const zoomAtRef = useRef(zoomAt)
  zoomAtRef.current = zoomAt
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1
      const factor = Math.exp((-e.deltaY * unit) / 500)
      zoomAtRef.current(zoomRef.current * factor, e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [focusId])

  // Ctrl + « + », Ctrl + « - », Ctrl + 0 au clavier
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      if (e.key === '+' || e.key === '=') zoomAtRef.current(zoomRef.current * 1.2)
      else if (e.key === '-') zoomAtRef.current(zoomRef.current / 1.2)
      else if (e.key === '0') zoomAtRef.current(1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // déplacement à la souris (cliquer-glisser sur le fond)
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return
    const el = scroller.current!
    drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }
    el.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const el = scroller.current!
    el.scrollLeft = d.left - (e.clientX - d.x)
    el.scrollTop = d.top - (e.clientY - d.y)
  }
  const onPointerUp = () => (drag.current = null)

  const setFocus = (id: string) => setParams({ p: id })
  const openPerson = (id: string) => navigate(`/arbre/${data.tree.id}/personne/${id}`)

  if (!focus || !layout) {
    return <FirstPerson />
  }

  const docCount = documentsOf(focus.id).length

  return (
    <div className="tree-screen">
      <TopAppBar
        actions={
          <>
            <button className="icon-button" onClick={() => zoomAt(zoom / 1.2)} aria-label="Dézoomer" title="Dézoomer (Ctrl + molette)">
              <Icon name="zoom-out" />
            </button>
            <button className="icon-button" onClick={() => zoomAt(zoom * 1.2)} aria-label="Zoomer" title="Zoomer (Ctrl + molette)">
              <Icon name="zoom-in" />
            </button>
            <span className="zoom-level" aria-live="polite">{Math.round(zoom * 100)} %</span>
            <button className="icon-button" onClick={() => { zoomRef.current = 1; setZoom(1); setRecenter((r) => r + 1) }} aria-label="Recentrer" title="Recentrer">
              <Icon name="focus" />
            </button>
          </>
        }
      >
        <PersonSearch onPick={setFocus} />
      </TopAppBar>

      <div className="tree-page">
        <aside className="side-pane">
          <div className="focus-summary">
            <Avatar person={focus} size={112} />
            <h2>{fullName(focus)}</h2>
            {lifeSpan(focus) && <p className="supporting-text">{lifeSpan(focus)}</p>}
            {focus.birth_place && <p className="supporting-text">Né{focus.sex === 'F' ? 'e' : ''} à {focus.birth_place}</p>}
          </div>
          <Link className="button primary" to={`/arbre/${data.tree.id}/personne/${focus.id}`}>
            <Icon name="person" />
            Voir sa fiche
            {docCount > 0 && <span className="count">· {docCount} document{docCount > 1 ? 's' : ''}</span>}
          </Link>
          {canEdit && data.tree.root_person_id !== focus.id && (
            <button
              className="text"
              onClick={async () => {
                await setRootPerson(data.tree.id, focus.id)
                await reload()
                snackbar(`${fullName(focus)} s’affichera à l’ouverture de l’arbre.`)
              }}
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
                <option value={2}>Jusqu’aux grands-parents</option>
                <option value={3}>Jusqu’aux arrière-grands-parents</option>
                <option value={4}>4 générations</option>
                <option value={5}>5 générations</option>
              </select>
            </label>
            <label className="field">
              <span>Descendants affichés</span>
              <select value={descendants} onChange={(e) => setDescendants(Number(e.target.value))}>
                <option value={0}>Aucun</option>
                <option value={1}>Enfants</option>
                <option value={2}>Jusqu’aux petits-enfants</option>
                <option value={3}>3 générations</option>
              </select>
            </label>
          </div>
          <p className="supporting-text hint">
            Touchez une personne pour afficher sa famille. Faites glisser le fond pour vous déplacer, et Ctrl + molette pour zoomer.
          </p>
        </aside>

        <div
          className="tree-canvas"
          ref={scroller}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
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
                    className={e.kind === 'union' ? 'line-union' : 'line-parent'}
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
          onDone={async () => {
            setAdding(null)
            await reload()
          }}
        />
      )}
    </div>
  )
}

const MIN_ZOOM = 0.25
const MAX_ZOOM = 2
function clampZoom(z: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 100) / 100))
}
/** Décalage horizontal de l'arbre quand il est plus étroit que la zone (il est alors centré). */
function offsetX(viewWidth: number, contentWidth: number) {
  return Math.max(0, (viewWidth - contentWidth) / 2)
}

function FirstPerson() {
  const { data, reload, canEdit } = useTree()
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
                  const p = await createPerson(data.tree.id, v)
                  await setRootPerson(data.tree.id, p.id)
                  await reload()
                }}
              />
            </div>
          </>
        )}
      </main>
    </>
  )
}
