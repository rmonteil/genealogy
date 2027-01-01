import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import BarPanel from '../components/BarPanel'
import { ViewChoice } from '../components/Choices'
import Icon from '../components/Icon'
import type { IconName } from '../components/icons'
import PersonSearch from '../components/PersonSearch'
import PersonSheet, { pageClass } from '../components/PersonSheet'
import ProbableLegend from '../components/ProbableLegend'
import { useProbable } from '../components/sources'
import SidePane, { PaneFold, isSmallScreen } from '../components/SidePane'
import TopAppBar from '../components/TopAppBar'
import VisitedTrail from '../components/VisitedTrail'
import ZoomActions from '../components/ZoomActions'
import { BOX_H, BOX_W, computeChart, computeFan, computeFullFan, fanBounds, polar, sectorPath, type ChartLayout, type FanSlot } from '../lib/chartLayout'
import { familyName, fullName, lifeSpan, partners, yearOf, type FamilyIndex } from '../lib/family'
import { completeness, generationName, implexes, sosaList, sosaRelation, sosaSide, type SosaEntry } from '../lib/sosa'
import { isMobile } from '../lib/api'
import { cardZoom } from '../lib/preferences'
import { PROBABLE_HELP } from '../lib/proof'
import { fitText, SAFETY, wrap, type Block } from '../lib/textFit'
import { useTrail } from '../lib/navigation'
import { personTarget } from '../lib/personShortcuts'
import { useSheet, useStayPut, type Sheet } from '../lib/sheet'
import { useTree } from '../lib/TreeContext'
import type { Person } from '../lib/types'
import { intersects, useZoomPan, visibleRect, type ViewRect } from '../lib/useZoomPan'

type View = 'eventail' | 'sablier' | 'descendance' | 'sosa'

const VIEWS: Array<{ value: View; label: string; icon: IconName; help: string }> = [
  { value: 'eventail', label: 'Éventail', icon: 'fan', help: 'Tous les ancêtres en demi-cercle : le côté du père à gauche, celui de la mère à droite.' },
  { value: 'sablier', label: 'Sablier', icon: 'hourglass', help: 'Les ancêtres à gauche, les descendants à droite, sur beaucoup de générations.' },
  { value: 'descendance', label: 'Descendance', icon: 'descendants', help: 'Tous les enfants, petits-enfants et au-delà, numérotés génération par génération.' },
  { value: 'sosa', label: 'Liste Sosa', icon: 'sosa', help: 'Les ancêtres numérotés : le père de n porte 2n, sa mère 2n + 1.' },
]

/** valeur « Toutes les générations » des listes (enregistrée telle quelle dans les préférences) */
const ALL = 99

const num = (key: string, fallback: number) => Number(localStorage.getItem(key) ?? fallback)

/** Écran « Lignées » : vues en éventail, sablier, descendance et liste d'ascendance numérotée. */
export default function LineagePage() {
  const { data, index } = useTree()
  const probable = useProbable()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const view = (VIEWS.find((v) => v.value === params.get('v'))?.value ?? 'eventail') as View
  const [fanGens, setFanGens] = useState(() => num('gen.fan', isSmallScreen() ? 3 : 4))
  const [hgUp, setHgUp] = useState(() => num('gen.hg.up', 4))
  const [hgDown, setHgDown] = useState(() => num('gen.hg.down', 2))
  const [descGens, setDescGens] = useState(() => num('gen.desc', 10))

  const requested = params.get('p')
  const focusId =
    (requested && index.byId.has(requested) && requested) ||
    (data.tree.root_person_id && index.byId.has(data.tree.root_person_id) && data.tree.root_person_id) ||
    data.persons[0]?.id
  const focus = focusId ? index.byId.get(focusId) : undefined

  const trail = useTrail(index, focusId)
  const sheet = useSheet()
  const go = (next: { v?: View; p?: string }) => {
    const p = next.p ?? focusId
    // une fiche ouverte à côté le reste, et suit la personne mise au centre
    const fiche = sheet.id && (next.p ?? sheet.id)
    const search = `?${new URLSearchParams({ v: next.v ?? view, ...(p ? { p } : {}), ...(fiche ? { fiche } : {}) })}`
    if (p && p !== focusId) trail.visit(p, search)
    // changer de vue n'est pas une étape : « Revenir à… » ramène toujours à la personne d'avant
    else navigate({ search }, { replace: true, state: trail.state })
  }
  // comme dans l'arbre : une fiche est ouverte à côté, toucher quelqu'un montre la sienne sans changer le dessin
  const pick = (id: string) => (sheet.id || id === focusId ? sheet.open(id) : go({ p: id }))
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
        sheet={sheet}
        onPick={pick}
        onSearch={(id) => go({ p: id })}
        top={<VisitedTrail focusId={focus.id} trail={trail} onHome={(id) => go({ p: id })} />}
        display={view !== 'sosa' && (
          <BarPanel label="Affichage" icon="tune" active={[]}>
            {view === 'eventail' && (
              <GenSelect label="Générations affichées" value={fanGens} onChange={store('gen.fan', setFanGens)} options={[3, 4, 5, 6, 7, 8, ALL]} />
            )}
            {view === 'eventail' && fanGens === ALL && (
              <p className="supporting-text">
                Seuls les ancêtres connus ont une case, et les lignées les mieux connues prennent plus de place. Zoomez pour lire les noms du bord.
              </p>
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
            <PaneFold id="aide" title="Légende et aide">
              <ProbableLegend count={probable.size} />
              <ul className="pane-tips">
                <li>Touchez une personne pour la mettre au centre, touchez-la encore pour ouvrir sa fiche.</li>
                <li>Faites glisser pour vous déplacer. Pour zoomer : pincez avec deux doigts, ou Ctrl + molette.</li>
                <li>Clic droit sur une personne, ou appui long avec le doigt : ses raccourcis.</li>
              </ul>
            </PaneFold>
          </BarPanel>
        )}
      >
        <SidePane options="Autres vues" head={<>
          <div className="focus-summary" {...personTarget(focus.id)}>
            <Avatar person={focus} size={64} />
            <h2>{fullName(focus)}</h2>
            {lifeSpan(focus) && <p className="supporting-text">{lifeSpan(focus)}</p>}
            {probable.has(focus.id) && <span className="probable-tag" title={PROBABLE_HELP}>Probable</span>}
          </div>
          {sheet.id !== focus.id && (
            <button className="primary" onClick={() => sheet.open(focus.id)}>
              <Icon name="person" />
              Voir sa fiche
            </button>
          )}
          </>}>
          <ViewChoice
            label="Comment voir sa lignée"
            value={view}
            onChange={(v) => go({ v })}
            options={VIEWS.map((v) => ({ ...v, help: v.value === view && v.help }))}
          />
        </SidePane>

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
  sheet,
  onPick,
  onSearch,
  top,
  display,
  children,
}: {
  view: View
  focusId: string
  fanGens: number
  hgUp: number
  hgDown: number
  descGens: number
  probable: Set<string>
  sheet: Sheet
  onPick: (id: string) => void
  onSearch: (id: string) => void
  /** au-dessus du dessin : retour aux personnes vues avant */
  top: ReactNode
  /** bouton « Affichage », à côté du zoom */
  display: ReactNode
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
  // fonction stable : zoomer ne redessine pas toutes les cases de l'éventail
  const pickRef = useRef(onPick)
  useLayoutEffect(() => {
    pickRef.current = onPick
  })
  const pickFan = useCallback((id: string) => pickRef.current(id), [])
  const { zoom, zoomRef, zoomAt, panHandlers, view: viewport } = useZoomPan(scroller, size?.width, { minZoom: 0.04 })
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
    // grande taille : c'est le dessin qu'on agrandit, comme dans l'arbre
    const base = cardZoom()
    const whole = Math.min((el.clientWidth - 16) / size.width, (el.clientHeight - 16) / size.height)
    // sur un grand écran, l'éventail profite de la place
    if (fan) zoomAt(Math.min(1.5 * base, whole))
    else if (view === 'sablier') zoomAt(Math.max(0.6 * base, Math.min(base, whole)))
    else if (recenter !== lastRecenter.current) zoomAt(base)
    lastRecenter.current = recenter
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, recenter])
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !size || !pending.current || zoom !== zoomRef.current) return
    pending.current = false
    el.scrollTo({ left: focusX * zoom - el.clientWidth / 2, top: focusY * zoom - el.clientHeight / 2, behavior: 'smooth' })
  }, [size, focusX, focusY, zoom, recenter, zoomRef])

  useStayPut(scroller, {
    sheet,
    zoomRef,
    width: size?.width,
    centerId: focusId,
    boxOf: (id) => {
      const b = chart?.boxes.find((x) => x.personId === id)
      return b ? { x: b.x, y: b.y, w: BOX_W, h: BOX_H } : null
    },
  })
  // l'éventail se voit toujours en entier : il reprend la place laissée par la fiche, ou lui cède la sienne
  const isOpen = sheet.id !== null
  const wasOpen = useRef(isOpen)
  useLayoutEffect(() => {
    if (wasOpen.current !== isOpen && fan) setRecenter((r) => r + 1)
    wasOpen.current = isOpen
  }, [isOpen, fan])

  /** réduit le dessin jusqu'à le voir en entier */
  const showAll = () => {
    const el = scroller.current
    if (el && size) zoomAt(Math.min(cardZoom(), (el.clientWidth - 16) / size.width, (el.clientHeight - 16) / size.height))
  }

  // un très grand dessin part de loin : de plus grands pas pour arriver vite à des noms lisibles
  const step = zoom < 0.5 ? 1.5 : 1.2

  return (
    <>
      <TopAppBar
        title="Lignées"
        actions={
          size && (
            <>
              <ZoomActions
                zoom={zoom}
                onOut={() => zoomAt(zoom / step)}
                onIn={() => zoomAt(zoom * step)}
                onAll={showAll}
                onCenter={() => setRecenter((r) => r + 1)}
              />
              {display}
            </>
          )
        }
      >
        <PersonSearch onPick={onSearch} />
      </TopAppBar>
      <div className={pageClass(sheet)}>
        {children}
        <div className="tree-stage">
        {top}
        {size ? (
          <div className="tree-canvas" ref={scroller} {...panHandlers}>
            <div style={{ width: size.width * zoom, height: size.height * zoom, minWidth: '100%', minHeight: '100%', position: 'relative' }}>
              <div
                className="tree-inner"
                style={{ width: size.width, height: size.height, transform: `scale(${zoom})`, left: `max(0px, calc(50% - ${(size.width * zoom) / 2}px))` }}
              >
                {fan && <FanView fan={fan} smallest={isMobile ? 0 : Math.ceil(FAN_LEGIBLE / zoom)} probable={probable} readId={sheet.id} onPick={pickFan} />}
                {chart && area && <ChartView chart={chart} area={area} probable={probable} readId={sheet.id} onPick={onPick} />}
              </div>
            </div>
          </div>
        ) : (
          <SosaView rootId={focusId} probable={probable} sheet={sheet} />
        )}
        </div>
        <PersonSheet
          sheet={sheet}
          actions={sheet.id !== focusId && (
            <button className="tonal" onClick={() => onSearch(sheet.id!)}>
              <Icon name="focus" />
              Mettre au centre des lignées
            </button>
          )}
        />
      </div>
    </>
  )
}

// ---------- Éventail ----------

/** Taille du texte (px) et disposition par génération. */
// tailles en unités du dessin ; l'éventail est réduit pour tenir à l'écran, d'où des valeurs généreuses
// (au-delà de 5 générations, le zoom reste nécessaire pour lire les cases du bord)
const FAN_FONT = [0, 18, 17, 16, 15, 14, 12, 11, 10]

const FAN_LINE = 1.15

/**
 * Lignes à écrire dans une case, jamais coupées : tous les prénoms si le texte reste assez grand, sinon le prénom
 * usuel ; le nom de famille est toujours entier, quitte à être plus petit (on zoome pour le lire).
 */
function fanLines(p: Person, width: number, height: number, font: number) {
  const l = slotLines(p)
  const options: Block[][] = [
    [{ text: l.firstFull || l.first }, { text: l.last, bold: true }, { text: l.span }],
    [{ text: l.first }, { text: l.last, bold: true }, { text: l.span }],
    [{ text: l.first }, { text: l.last, bold: true }],
    [{ text: `${l.first} ${l.last}`, bold: true }],
  ]
  let best: { blocks: Block[]; size: number; option: number } | null = null
  for (const [option, blocks] of options.entries()) {
    const size = fitText(blocks, { width, height, from: font, to: 4, lineHeight: FAN_LINE })
    if (size && (!best || size > best.size)) best = { blocks, size, option }
    if (best && best.size >= font * 0.8) break
  }
  if (!best) return null
  const { blocks, size } = best
  return {
    size,
    /** pour comparer deux cadres : d'abord ce qui est écrit, puis la taille */
    score: size - best.option * font * 0.2,
    lines: blocks.flatMap((b) =>
      (wrap(b.text, width * SAFETY, size, b.bold ?? false) ?? []).map((text) => ({ text, bold: b.bold, years: b.text === l.span })),
    ),
  }
}

function slotLines(p: Person) {
  const years = [yearOf(p.birth_date), yearOf(p.death_date)]
  const span = years[0] || years[1] ? `${years[0] ?? '?'}${p.is_deceased || years[1] ? ` – ${years[1] ?? '?'}` : ''}` : ''
  return { first: p.first_names.split(/\s+/)[0] || 'Sans prénom', firstFull: p.first_names, last: familyName(p).toUpperCase(), span }
}

function fanDrawing(index: FamilyIndex, rootId: string, generations: number) {
  const { slots, scale } =
    generations === ALL ? computeFullFan(index, rootId) : { slots: computeFan(index, rootId, generations), scale: 1 }
  const margin = 24
  const { left, top, right, bottom } = fanBounds(slots)
  const width = right - left + 2 * margin
  const height = bottom - top + 2 * margin
  return { slots, scale, cx: margin - left, cy: margin - top, width, height, focusX: width / 2, focusY: height / 2 }
}

/**
 * Hauteur des lettres à l'écran (px) au-dessous de laquelle un nom n'est plus qu'un gribouillis, long à dessiner.
 * Pas sur téléphone : son moteur dessine ces textes à part, les ajouter et les retirer y coûte plus que les garder.
 */
const FAN_LEGIBLE = 3

const FanView = memo(function FanView({ fan, smallest, probable, readId, onPick }: { fan: ReturnType<typeof fanDrawing>; /** taille du plus petit texte écrit, en unités du dessin */ smallest: number; probable: Set<string>; readId: string | null; onPick: (id: string) => void }) {
  const { index } = useTree()
  return (
    <svg className="fan-chart" style={{ '--fan-scale': fan.scale } as CSSProperties} width={fan.width} height={fan.height} role="group" aria-label="Éventail des ancêtres">
      <g transform={`translate(${fan.cx},${fan.cy})`}>
        {fan.slots.map((s) => (
          <FanSector key={s.sosa} slot={s} scale={fan.scale} smallest={smallest} person={s.personId ? index.byId.get(s.personId) : undefined} probable={Boolean(s.personId && probable.has(s.personId))} read={!!s.personId && s.personId === readId} onPick={onPick} />
        ))}
      </g>
    </svg>
  )
})

function FanSector({ slot, scale, smallest, person, probable, read, onPick }: { slot: FanSlot; scale: number; smallest: number; person?: Person; probable: boolean; read: boolean; onPick: (id: string) => void }) {
  const g = slot.generation
  const side = g === 1 ? 'root' : sosaSide(slot.sosa) === 'father' ? 'father' : 'mother'
  const cls = `fan-slot ${person ? `side-${side} gen-${g % 2 ? 'odd' : 'even'}` : 'empty'}${probable ? ' is-probable' : ''}${read ? ' is-read' : ''}`
  const title = person
    ? `${fullName(person)}${lifeSpan(person) ? ` (${lifeSpan(person)})` : ''} · Sosa ${slot.sosa}${probable ? ' · Probable' : ''}`
    : `Sosa ${slot.sosa} : inconnu`
  const font = Math.round((FAN_FONT[g] ?? 10) * scale)
  const mid = (slot.start + slot.end) / 2
  const rMid = (slot.inner + slot.outer) / 2
  const ring = slot.outer - slot.inner

  const drawn = useMemo(() => {
    if (!person) return null
    if (g === 1) {
      // un rectangle dans le rond du centre
      const fit = fanLines(person, slot.outer * 1.6, slot.outer * 1.15, font)
      return fit && { ...fit, place: undefined }
    }
    const arc = (rMid * (slot.end - slot.start) * Math.PI) / 180
    // texte le long de l'arc quand il y a la place, sinon le long du rayon
    const tangent = arc >= ring * 1.1
    let fit = tangent ? null : fanLines(person, ring - 10, arc - 4, font)
    if (tangent) {
      // l'anneau est courbe et le texte droit : plus le bloc est haut, moins il peut être large
      for (const share of [0.45, 0.6, 0.75, 0.9]) {
        const h = ring * share
        const outside = Math.sqrt(Math.max(0, (slot.outer - 4) ** 2 - (rMid + h / 2) ** 2))
        const half = ((slot.end - slot.start) / 2) * (Math.PI / 180)
        const beside = half < 1.5 ? (rMid - h / 2) * Math.tan(half) - 4 : Infinity
        const tried = fanLines(person, 2 * Math.min(outside, beside), h, font)
        if (tried && (!fit || tried.score > fit.score)) fit = tried
      }
    }
    const [x, y] = polar(rMid, mid)
    let angle = tangent ? mid : mid - 90
    if (tangent && (mid > 90 || mid < -90)) angle += 180
    if (!tangent && mid < 0) angle += 180
    return fit && { ...fit, place: `translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${angle.toFixed(1)})` }
  }, [person, g, slot, font, mid, rMid, ring])

  const text = drawn && drawn.size >= smallest && (
    <text className="fan-text" textAnchor="middle" fontSize={drawn.size} transform={drawn.place}>
      {drawn.lines.map((t, i) => (
        <tspan
          key={i}
          x={0}
          y={(i - (drawn.lines.length - 1) / 2) * drawn.size * FAN_LINE + drawn.size * 0.35}
          fontWeight={t.bold ? 600 : undefined}
          className={t.years ? 'fan-years' : undefined}
        >
          {t.text}
        </tspan>
      ))}
    </text>
  )

  return (
    <g
      {...(person && personTarget(person.id))}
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

/** Noms de l'étiquette et de ses conjoints, écrits en entier : taille du texte qui les fait tenir (marges et ligne des dates déduites). */
function boxFit(name: string, spouses: string) {
  const blocks: Block[] = [{ text: name, bold: true }, { text: spouses, scale: SPOUSE_SCALE }]
  return fitText(blocks, { width: BOX_W - 30, height: BOX_H - 12 - 4 - 20 - 4, from: 16, to: 10, lineHeight: 1.2 })
}
const SPOUSE_SCALE = 0.9

function ChartView({
  chart,
  area,
  probable,
  readId,
  onPick,
}: {
  chart: ChartLayout
  area: ViewRect
  probable: Set<string>
  /** personne dont la fiche est ouverte à côté */
  readId: string | null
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
        const name = `${p.first_names || 'Sans prénom'} ${familyName(p)}`
        const names = spouses.length ? `∞ ${spouses.map(fullName).join(', ')}` : ''
        const size = boxFit(name, names)
        // vraiment trop de conjoints pour l'étiquette : leur nombre, plutôt qu'une liste coupée
        const spouseText = size ? names : `∞ ${spouses.length} conjoints`
        const nameSize = size ?? boxFit(name, spouseText) ?? 10
        return (
          <button
            key={b.key}
            {...personTarget(p.id)}
            className={`chart-box sex-${p.sex}${b.generation === 0 ? ' is-focus' : ''}${isProbable ? ' is-probable' : ''}${p.id === readId ? ' is-read' : ''}`}
            style={{ left: b.x, top: b.y, width: BOX_W, height: BOX_H }}
            onClick={() => onPick(p.id)}
            title={`${b.generation === 0 || readId ? 'Ouvrir la fiche' : 'Mettre au centre'}${isProbable ? `\n${PROBABLE_HELP}` : ''}`}
          >
            <span className="chart-box-name" style={{ fontSize: nameSize }}>
              {p.first_names || 'Sans prénom'} <strong>{familyName(p)}</strong>
            </span>
            <span className="chart-box-meta">
              {tag && <span className="chart-box-tag">{tag}</span>}
              {isProbable && <span className="probable-tag">Probable</span>}
              {lifeSpan(p)}
            </span>
            {spouses.length > 0 && (
              <span className="chart-box-spouse" style={{ fontSize: nameSize * SPOUSE_SCALE }} title={spouses.map(fullName).join(', ')}>
                {spouseText}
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

function SosaView({ rootId, probable, sheet }: { rootId: string; probable: Set<string>; sheet: Sheet }) {
  const { index } = useTree()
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
                      {s.known} sur {s.possible.toLocaleString('fr-FR')}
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
                    <button {...personTarget(p.id)} className={p.id === sheet.id ? 'list-item sosa-row is-read' : 'list-item sosa-row'} onClick={() => sheet.open(p.id)}>
                      <span className="sosa-number" title={sosaRelation(e.sosa)}>
                        {e.sosa}
                      </span>
                      <span className="sosa-text">
                        <span className="headline">
                          {p.first_names} <strong>{familyName(p)}</strong>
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
                    </button>
                  </li>
                )
              })}
            </ol>
          </section>
        ))}
      </div>
  )
}
