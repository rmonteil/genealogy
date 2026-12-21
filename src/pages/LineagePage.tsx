import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import type { IconName } from '../components/icons'
import PersonSearch from '../components/PersonSearch'
import ProbableLegend from '../components/ProbableLegend'
import { useProbable } from '../components/sources'
import TopAppBar from '../components/TopAppBar'
import { BOX_H, BOX_W, computeChart, computeFan, fanRadii, FAN_SPAN, polar, sectorPath, type ChartLayout, type FanSlot } from '../lib/chartLayout'
import { fullName, lifeSpan, partners, yearOf, type FamilyIndex } from '../lib/family'
import { completeness, generationName, implexes, sosaList, sosaRelation, type SosaEntry } from '../lib/sosa'
import { PROBABLE_HELP } from '../lib/proof'
import { useTree } from '../lib/TreeContext'
import type { Person } from '../lib/types'
import { intersects, useZoomPan, visibleRect, type ViewRect } from '../lib/useZoomPan'

type View = 'eventail' | 'sablier' | 'descendance' | 'sosa'

const VIEWS: Array<{ id: View; label: string; icon: IconName; help: string }> = [
  { id: 'eventail', label: 'Éventail', icon: 'fan', help: 'Tous les ancêtres en demi-cercle : le côté du père à gauche, celui de la mère à droite.' },
  { id: 'sablier', label: 'Sablier', icon: 'hourglass', help: 'Les ancêtres à gauche, les descendants à droite, sur beaucoup de générations.' },
  { id: 'descendance', label: 'Descendance', icon: 'descendants', help: 'Tous les enfants, petits-enfants et au-delà, numérotés génération par génération.' },
  { id: 'sosa', label: 'Liste Sosa', icon: 'sosa', help: 'Les ancêtres numérotés : le père de n porte 2n, sa mère 2n + 1.' },
]

/** valeur « Toutes les générations » des listes (enregistrée telle quelle dans les préférences) */
const ALL = 99

const num = (key: string, fallback: number) => Number(localStorage.getItem(key) ?? fallback)

/** Écran « Lignées » : vues en éventail, sablier, descendance et liste d'ascendance numérotée. */
export default function LineagePage() {
  const { data, index } = useTree()
  const probable = useProbable()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const view = (VIEWS.find((v) => v.id === params.get('v'))?.id ?? 'eventail') as View
  const [fanGens, setFanGens] = useState(() => num('gen.fan', 4))
  const [hgUp, setHgUp] = useState(() => num('gen.hg.up', 4))
  const [hgDown, setHgDown] = useState(() => num('gen.hg.down', 2))
  const [descGens, setDescGens] = useState(() => num('gen.desc', 10))

  const requested = params.get('p')
  const focusId =
    (requested && index.byId.has(requested) && requested) ||
    (data.tree.root_person_id && index.byId.has(data.tree.root_person_id) && data.tree.root_person_id) ||
    data.persons[0]?.id
  const focus = focusId ? index.byId.get(focusId) : undefined

  const go = (next: { v?: View; p?: string }) => {
    const p = next.p ?? focusId
    setParams({ v: next.v ?? view, ...(p ? { p } : {}) })
  }
  const openPerson = (id: string) => navigate(`/arbre/${data.tree.id}/personne/${id}`)
  const pick = (id: string) => (id === focusId ? openPerson(id) : go({ p: id }))
  const store = (key: string, set: (n: number) => void) => (n: number) => {
    localStorage.setItem(key, String(n))
    set(n)
  }

  if (!focus) {
    return (
      <>
        <TopAppBar title="Lignées" />
        <main className="page narrow">
          <div className="empty-state">
            <Icon name="tree" size={48} />
            <h2>Cet arbre est encore vide</h2>
            <p className="supporting-text">Ajoutez des personnes depuis l’écran Arbre pour voir leurs lignées ici.</p>
          </div>
        </main>
      </>
    )
  }

  const current = VIEWS.find((v) => v.id === view)!

  return (
    <main className="tree-screen">
      <Drawing
        view={view}
        focusId={focus.id}
        fanGens={fanGens}
        hgUp={hgUp}
        hgDown={hgDown}
        descGens={descGens}
        probable={probable}
        onPick={pick}
        onSearch={(id) => go({ p: id })}
      >
        <aside className="side-pane">
          <div className="lineage-views" role="tablist" aria-label="Choix de la vue">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                role="tab"
                aria-selected={v.id === view}
                className={v.id === view ? 'list-item on' : 'list-item'}
                onClick={() => go({ v: v.id })}
              >
                <Icon name={v.icon} />
                <span className="headline">{v.label}</span>
              </button>
            ))}
          </div>
          <p className="supporting-text hint">{current.help}</p>

          <div className="focus-summary">
            <Avatar person={focus} size={88} />
            <h2>{fullName(focus)}</h2>
            {lifeSpan(focus) && <p className="supporting-text">{lifeSpan(focus)}</p>}
            {probable.has(focus.id) && <span className="probable-tag" title={PROBABLE_HELP}>Probable</span>}
          </div>
          <Link className="button tonal" to={`/arbre/${data.tree.id}/personne/${focus.id}`}>
            <Icon name="person" />
            Voir sa fiche
          </Link>

          {view !== 'sosa' && (
          <div className="view-settings">
            {view === 'eventail' && (
              <GenSelect label="Générations affichées" value={fanGens} onChange={store('gen.fan', setFanGens)} options={[3, 4, 5, 6, 7, 8]} />
            )}
            {view === 'sablier' && (
              <>
                <GenSelect label="Générations d’ancêtres" value={hgUp} onChange={store('gen.hg.up', setHgUp)} options={[1, 2, 3, 4, 5, 6, 7, 8, ALL]} />
                <GenSelect label="Générations de descendants" value={hgDown} onChange={store('gen.hg.down', setHgDown)} options={[0, 1, 2, 3, 4, 5, 6, ALL]} />
              </>
            )}
            {view === 'descendance' && (
              <GenSelect label="Générations affichées" value={descGens} onChange={store('gen.desc', setDescGens)} options={[1, 2, 3, 4, 5, 6, 8, 10, 15, ALL]} />
            )}
          </div>
          )}
          <ProbableLegend count={probable.size} />
          {view !== 'sosa' && (
            <p className="supporting-text hint">
              Touchez une personne pour la mettre au centre, touchez-la encore pour ouvrir sa fiche. Pour zoomer : pincez avec deux doigts, ou Ctrl + molette.
            </p>
          )}
        </aside>

      </Drawing>
    </main>
  )
}

function GenSelect({ label, value, onChange, options }: { label: string; value: number; onChange: (n: number) => void; options: number[] }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o === 0 ? 'Aucune' : o === ALL ? 'Toutes' : o}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * Barre d'application, panneau latéral (children) et dessin de la vue choisie,
 * avec zoom (Ctrl + molette, boutons) et déplacement à la souris.
 */
function Drawing({
  view,
  focusId,
  fanGens,
  hgUp,
  hgDown,
  descGens,
  probable,
  onPick,
  onSearch,
  children,
}: {
  view: View
  focusId: string
  fanGens: number
  hgUp: number
  hgDown: number
  descGens: number
  probable: Set<string>
  onPick: (id: string) => void
  onSearch: (id: string) => void
  children: ReactNode
}) {
  const { index } = useTree()
  const scroller = useRef<HTMLDivElement>(null)
  const [recenter, setRecenter] = useState(0)

  const fan = useMemo(() => (view === 'eventail' ? fanDrawing(index, focusId, fanGens) : null), [view, index, focusId, fanGens])
  const chart = useMemo(
    () =>
      view === 'sablier'
        ? computeChart(index, focusId, { ancestors: hgUp, descendants: hgDown })
        : view === 'descendance'
          ? computeChart(index, focusId, { ancestors: 0, descendants: descGens })
          : null,
    [view, index, focusId, hgUp, hgDown, descGens],
  )
  const size = fan ?? chart
  const { zoom, zoomRef, zoomAt, panHandlers, view: viewport } = useZoomPan(scroller, size?.width, { minZoom: 0.1 })
  // seules les étiquettes proches de la zone visible sont dessinées (sablier et descendance sur toutes les générations)
  const area = size && viewport.width ? visibleRect(viewport, zoom, size.width) : null

  // recentre sur la personne choisie (la descendance seule se lit depuis le haut à gauche) ;
  // l'éventail est d'abord réduit pour tenir en entier dans la zone
  const focusX = view === 'descendance' ? 0 : (size?.focusX ?? 0)
  const focusY = view === 'descendance' ? 0 : (size?.focusY ?? 0)
  const pending = useRef(true)
  const lastRecenter = useRef(0)
  useLayoutEffect(() => {
    const el = scroller.current
    pending.current = true
    if (!el || !size) return
    // l'éventail tient toujours en entier, le sablier autant que possible sans devenir illisible ;
    // la descendance garde le zoom choisi (100 % avec « Recentrer »)
    const fit = Math.min(1, (el.clientWidth - 16) / size.width, (el.clientHeight - 16) / size.height)
    if (fan) zoomAt(fit)
    else if (view === 'sablier') zoomAt(Math.max(0.6, fit))
    else if (recenter !== lastRecenter.current) zoomAt(1)
    lastRecenter.current = recenter
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, recenter])
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !size || !pending.current || zoom !== zoomRef.current) return
    pending.current = false
    el.scrollTo({ left: focusX * zoom - el.clientWidth / 2, top: focusY * zoom - el.clientHeight / 2, behavior: 'smooth' })
  }, [size, focusX, focusY, zoom, recenter, zoomRef])

  return (
    <>
      <TopAppBar
        title="Lignées"
        actions={
          size && (
            <>
              <button className="icon-button" onClick={() => zoomAt(zoom / 1.2)} aria-label="Dézoomer" title="Dézoomer (Ctrl + molette)">
                <Icon name="zoom-out" />
              </button>
              <button className="icon-button" onClick={() => zoomAt(zoom * 1.2)} aria-label="Zoomer" title="Zoomer (Ctrl + molette)">
                <Icon name="zoom-in" />
              </button>
              <span className="zoom-level" aria-live="polite">
                {Math.round(zoom * 100)} %
              </span>
              <button
                className="icon-button"
                onClick={() => {
                  setRecenter((r) => r + 1)
                }}
                aria-label="Recentrer"
                title="Recentrer"
              >
                <Icon name="focus" />
              </button>
            </>
          )
        }
      >
        <PersonSearch onPick={onSearch} />
      </TopAppBar>
      <div className="tree-page">
        {children}
        {size ? (
          <div className="tree-canvas" ref={scroller} {...panHandlers}>
            <div style={{ width: size.width * zoom, height: size.height * zoom, minWidth: '100%', minHeight: '100%', position: 'relative' }}>
              <div
                className="tree-inner"
                style={{ width: size.width, height: size.height, transform: `scale(${zoom})`, left: `max(0px, calc(50% - ${(size.width * zoom) / 2}px))` }}
              >
                {fan && <FanView fan={fan} probable={probable} onPick={onPick} />}
                {chart && area && <ChartView chart={chart} area={area} probable={probable} onPick={onPick} />}
              </div>
            </div>
          </div>
        ) : (
          <SosaView rootId={focusId} probable={probable} />
        )}
      </div>
    </>
  )
}

// ---------- Éventail ----------

/** Taille du texte (px) et disposition par génération. */
// tailles en unités du dessin ; l'éventail est réduit pour tenir à l'écran, d'où des valeurs généreuses
// (au-delà de 5 générations, le zoom reste nécessaire pour lire les cases du bord)
const FAN_FONT = [0, 18, 17, 16, 15, 14, 12, 11, 10]

function cut(text: string, max: number) {
  if (max < 2) return ''
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1))}…`
}

function slotLines(p: Person) {
  const years = [yearOf(p.birth_date), yearOf(p.death_date)]
  const span = years[0] || years[1] ? `${years[0] ?? '?'}${p.is_deceased || years[1] ? ` – ${years[1] ?? '?'}` : ''}` : ''
  return { first: p.first_names.split(/\s+/)[0] || 'Sans prénom', firstFull: p.first_names, last: p.last_name.toUpperCase(), span }
}

function fanDrawing(index: FamilyIndex, rootId: string, generations: number) {
  const slots = computeFan(index, rootId, generations)
  const R = fanRadii(generations)[generations]
  const margin = 24
  // l'éventail descend sous le centre de R × cos(angle laissé libre / 2)
  const below = Math.max(-R * Math.cos((FAN_SPAN / 2 / 180) * Math.PI), fanRadii(1)[1])
  const cx = R + margin
  const cy = R + margin
  return { slots, cx, cy, width: 2 * cx, height: cy + below + margin, focusX: cx, focusY: (cy - R + cy + below) / 2 }
}

function FanView({ fan, probable, onPick }: { fan: ReturnType<typeof fanDrawing>; probable: Set<string>; onPick: (id: string) => void }) {
  const { index } = useTree()
  return (
    <svg className="fan-chart" width={fan.width} height={fan.height} role="group" aria-label="Éventail des ancêtres">
      <g transform={`translate(${fan.cx},${fan.cy})`}>
        {fan.slots.map((s) => (
          <FanSector key={s.sosa} slot={s} person={s.personId ? index.byId.get(s.personId) : undefined} probable={Boolean(s.personId && probable.has(s.personId))} onPick={onPick} />
        ))}
      </g>
    </svg>
  )
}

function FanSector({ slot, person, probable, onPick }: { slot: FanSlot; person?: Person; probable: boolean; onPick: (id: string) => void }) {
  const g = slot.generation
  const side = g === 1 ? 'root' : slot.sosa >> (g - 2) === 2 ? 'father' : 'mother'
  const cls = `fan-slot ${person ? `side-${side} gen-${g % 2 ? 'odd' : 'even'}` : 'empty'}${probable ? ' is-probable' : ''}`
  const title = person
    ? `${fullName(person)}${lifeSpan(person) ? ` (${lifeSpan(person)})` : ''} · Sosa ${slot.sosa}${probable ? ' · Probable' : ''}`
    : `Sosa ${slot.sosa} : inconnu`
  const font = FAN_FONT[g] ?? 9
  const mid = (slot.start + slot.end) / 2
  const rMid = (slot.inner + slot.outer) / 2
  const ring = slot.outer - slot.inner

  let text: ReactNode = null
  if (person) {
    const l = slotLines(person)
    if (g === 1) {
      text = (
        <text className="fan-text" textAnchor="middle" fontSize={font}>
          <tspan x={0} y={-12}>{l.firstFull.length <= 16 ? l.firstFull : cut(l.first, 16)}</tspan>
          <tspan x={0} dy={font + 3} fontWeight={600}>{cut(l.last, 14)}</tspan>
          <tspan x={0} dy={font + 3} className="fan-years">{l.span}</tspan>
        </text>
      )
    } else {
      const arc = (rMid * (slot.end - slot.start) * Math.PI) / 180
      // texte le long de l'arc quand il y a la place, sinon le long du rayon
      const tangent = arc >= ring * 1.1
      const room = tangent ? arc - 8 : ring - 10
      const maxChars = Math.floor(room / (font * 0.56))
      const thickness = tangent ? ring - 8 : arc - 4
      const lines = [cut(l.first, maxChars), cut(l.last, maxChars), l.span].filter(Boolean)
      const fit = Math.max(1, Math.min(lines.length, Math.floor(thickness / (font + 2))))
      const shown = lines.slice(0, fit)
      const [x, y] = polar(rMid, mid)
      let angle = tangent ? mid : mid - 90
      if (tangent && (mid > 90 || mid < -90)) angle += 180
      if (!tangent && mid < 0) angle += 180
      const lh = font + 2
      text = (
        <text className="fan-text" textAnchor="middle" fontSize={font} transform={`translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${angle.toFixed(1)})`}>
          {shown.map((t, i) => (
            <tspan key={i} x={0} y={(i - (shown.length - 1) / 2) * lh + font * 0.35} fontWeight={i === 1 ? 600 : undefined} className={t === l.span ? 'fan-years' : undefined}>
              {t}
            </tspan>
          ))}
        </text>
      )
    }
  }

  return (
    <g
      className={cls}
      role={person ? 'button' : undefined}
      tabIndex={person ? 0 : undefined}
      aria-label={person ? title : undefined}
      onClick={person ? () => onPick(person.id) : undefined}
      onKeyDown={person ? (e) => (e.key === 'Enter' || e.key === ' ') && onPick(person.id) : undefined}
    >
      <title>{title}</title>
      <path d={sectorPath(slot)} />
      {text}
    </g>
  )
}

// ---------- Sablier et descendance ----------

function ChartView({
  chart,
  area,
  probable,
  onPick,
}: {
  chart: ChartLayout
  area: ViewRect
  probable: Set<string>
  onPick: (id: string) => void
}) {
  const { index } = useTree()
  return (
    <>
      <svg className="tree-lines" width={chart.width} height={chart.height} aria-hidden>
        {chart.links.filter((l) => intersects(area, ...l.box)).map((l) => (
          <path key={l.key} className={`line-parent${l.persons.some((id) => probable.has(id)) ? ' is-probable' : ''}`} d={l.d} fill="none" />
        ))}
      </svg>
      {chart.boxes.filter((b) => intersects(area, b.x, b.y, BOX_W, BOX_H)).map((b) => {
        const p = index.byId.get(b.personId)!
        const spouses = b.generation >= 0 ? partners(index, p.id).map((id) => index.byId.get(id)!) : []
        const tag = b.generation < 0 ? `Sosa ${b.sosa}` : b.generation > 0 ? b.aboville : null
        const isProbable = probable.has(p.id)
        return (
          <button
            key={b.key}
            className={`chart-box sex-${p.sex}${b.generation === 0 ? ' is-focus' : ''}${isProbable ? ' is-probable' : ''}`}
            style={{ left: b.x, top: b.y, width: BOX_W, height: BOX_H }}
            onClick={() => onPick(p.id)}
            title={`${b.generation === 0 ? 'Ouvrir la fiche' : 'Mettre au centre'}${isProbable ? `\n${PROBABLE_HELP}` : ''}`}
          >
            <span className="chart-box-name">
              {p.first_names || 'Sans prénom'} <strong>{p.last_name}</strong>
            </span>
            <span className="chart-box-meta">
              {tag && <span className="chart-box-tag">{tag}</span>}
              {isProbable && <span className="probable-tag">Probable</span>}
              {lifeSpan(p)}
            </span>
            {spouses.length > 0 && (
              <span className="chart-box-spouse" title={spouses.map(fullName).join(', ')}>
                ∞ {spouses.map(fullName).join(', ')}
              </span>
            )}
            {b.moreAncestors && <span className="chart-more before" title="Ancêtres non affichés" />}
            {b.moreDescendants && <span className="chart-more after" title="Descendants non affichés" />}
          </button>
        )
      })}
    </>
  )
}

// ---------- Liste Sosa ----------

const genTitle = (g: number) => (generationName(g) ? `Génération ${g} · ${generationName(g)}` : `Génération ${g}`)

function eventText(date: string, place: string) {
  return [date, place && `à ${place}`].filter(Boolean).join(' ')
}

function SosaView({ rootId, probable }: { rootId: string; probable: Set<string> }) {
  const { data, index } = useTree()
  const entries = useMemo(() => sosaList(index, rootId), [index, rootId])
  const stats = useMemo(() => completeness(entries), [entries])
  const twice = useMemo(() => implexes(entries), [entries])
  const bySosa = useMemo(() => new Map(entries.map((e) => [e.sosa, e])), [entries])
  const byGen = useMemo(() => {
    const m = new Map<number, SosaEntry[]>()
    for (const e of entries) m.set(e.generation, [...(m.get(e.generation) ?? []), e])
    return [...m.entries()]
  }, [entries])
  const root = index.byId.get(rootId)!

  const unionOf = (e: SosaEntry) => {
    if (e.sosa % 2 !== 0 || e.sosa === 1) return null
    const wife = bySosa.get(e.sosa + 1)
    if (!wife) return null
    const u = (index.unionsOf.get(e.personId) ?? []).find((u) => u.person1_id === wife.personId || u.person2_id === wife.personId)
    if (!u || !(u.date || u.place)) return null
    return eventText(u.date, u.place)
  }

  return (
      <div className="sosa-scroll">
        <section className="card sosa-summary">
          <h2 className="title">Ascendance de {fullName(root)}</h2>
          <p className="supporting-text">
            {entries.length - 1} ancêtre{entries.length > 2 ? 's' : ''} connu{entries.length > 2 ? 's' : ''} sur {stats.length - 1} génération
            {stats.length > 2 ? 's' : ''}.
            {twice.length > 0 &&
              ` ${twice.length} personne${twice.length > 1 ? 's apparaissent' : ' apparaît'} plusieurs fois (des cousins se sont mariés entre eux).`}
          </p>
          <table className="sosa-stats">
            <thead>
              <tr>
                <th>Génération</th>
                <th>Connus</th>
                <th>Complétude</th>
              </tr>
            </thead>
            <tbody>
              {stats.slice(1).map((s) => {
                const pct = Math.round((100 * s.known) / s.possible)
                return (
                  <tr key={s.generation}>
                    <td>{genTitle(s.generation)}</td>
                    <td>
                      {s.known} sur {s.possible}
                    </td>
                    <td>
                      <span className="sosa-bar" aria-hidden>
                        <span style={{ width: `${pct}%` }} />
                      </span>{' '}
                      {pct === 0 && s.known > 0 ? 'moins de 1' : pct} %
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>

        {byGen.map(([gen, list]) => (
          <section key={gen} className="sosa-generation">
            <h3 className="title">{genTitle(gen)}</h3>
            <ol className="list sosa-list">
              {list.map((e) => {
                const p = index.byId.get(e.personId)!
                const birth = eventText(p.birth_date, p.birth_place)
                const death = eventText(p.death_date, p.death_place)
                const union = unionOf(e)
                const again = twice.find((t) => t.personId === e.personId && t.sosas[0] !== e.sosa)
                return (
                  <li key={e.sosa}>
                    <Link className="list-item sosa-row" to={`/arbre/${data.tree.id}/personne/${p.id}`}>
                      <span className="sosa-number" title={sosaRelation(e.sosa)}>
                        {e.sosa}
                      </span>
                      <span className="sosa-text">
                        <span className="headline">
                          {p.first_names} <strong>{p.last_name}</strong>
                          {e.sosa > 1 && <span className="supporting-text"> · {sosaRelation(e.sosa)}</span>}
                          {probable.has(p.id) && (
                            <>
                              {' '}
                              <span className="probable-tag" title={PROBABLE_HELP}>Probable</span>
                            </>
                          )}
                        </span>
                        {again ? (
                          <span className="supporting-text">Déjà présent(e) sous le numéro {again.sosas[0]}</span>
                        ) : (
                          <>
                            {birth && <span className="supporting-text">{p.sex === 'F' ? 'Née' : 'Né'} {birth}</span>}
                            {union && <span className="supporting-text">Marié(e) {union}</span>}
                            {death && <span className="supporting-text">{p.sex === 'F' ? 'Décédée' : 'Décédé'} {death}</span>}
                          </>
                        )}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ol>
          </section>
        ))}
      </div>
  )
}
