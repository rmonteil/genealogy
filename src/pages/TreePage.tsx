import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom'
import AddRelativeDialog from '../components/AddRelativeDialog'
import Avatar from '../components/Avatar'
import BarPanel from '../components/BarPanel'
import { Segmented, ViewChoice } from '../components/Choices'
import Icon from '../components/Icon'
import { LEAD_HELP, LeadCard, LeadChip, LeadDialog, LeadListDialog, LeadTag, useLeads } from '../components/leads'
import type { IconName } from '../components/icons'
import PersonCard, { cardHeight, DatingTag } from '../components/PersonCard'
import PersonForm, { emptyPerson } from '../components/PersonForm'
import PersonSearch from '../components/PersonSearch'
import PersonSheet, { pageClass } from '../components/PersonSheet'
import ProbableLegend from '../components/ProbableLegend'
import { useProbable } from '../components/sources'
import SidePane, { PaneFold, drawingWidth, isSmallScreen } from '../components/SidePane'
import TimeAxis, { TimeLines } from '../components/TimeAxis'
import TopAppBar from '../components/TopAppBar'
import VisitedTrail from '../components/VisitedTrail'
import ZoomActions from '../components/ZoomActions'
import { useChangePreview } from '../components/ChangePreview'
import { birthYears } from '../lib/birthYears'
import { factsOf, type CardFact } from '../lib/cardFacts'
import { newId } from '../lib/changes'
import { familyName, fullName, halfSiblingText, isHalfSibling, lifeSpan, siblings, unclesAndCousins, yearOf } from '../lib/family'
import type { FamilyIndex } from '../lib/family'
import { computeCousins, computeWhole } from '../lib/familyLayout'
import { CARD_H, CARD_W, ROW, V_GAP, computeLayout, headOfNode, heightOfNode, openingAncestors, type LayoutEdge, type LayoutNode, type LeadSlot, type PlaceholderKind, type TreeLayout } from '../lib/layout'
import { computeLifeLayout } from '../lib/lifeLayout'
import { leadsAbout, leadSlots, type Lead } from '../lib/leads'
import type { CardDetail } from '../components/PersonCard'
import { trailTo, useTrail } from '../lib/navigation'
import { personTarget } from '../lib/personShortcuts'
import { useSheet, useStayPut } from '../lib/sheet'
import { useTree } from '../lib/TreeContext'
import { listTrees } from '../lib/api'
import { cardZoom, getShowLeads, getShowSiblings, getShownFacts, getTreeArrangement, onShowSiblings, setShowLeads, setShowSiblings, setShownFacts, setTreeArrangement, type TreeArrangement } from '../lib/preferences'
import { perTree } from '../lib/perTree'
import { computeTimeLayout, tickStep, ticks } from '../lib/timeLayout'
import { intersects, offsetX, useZoomPan, visibleRect } from '../lib/useZoomPan'
import { PROBABLE_HELP } from '../lib/proof'
import type { Person } from '../lib/types'

/** assez petit pour voir d'un coup un arbre de plusieurs milliers de personnes */
const TREE_MIN_ZOOM = 0.03
/** générations affichées d'emblée au-dessous de la personne centrale */
const DESCENDANTS = 3

/** années de naissance, estimées ou non : gardées tant que l'arbre ne change pas */
const yearsOf = perTree(birthYears)

/** branches dépliées, gardées le temps d'ouvrir une fiche */
let unfolded: { treeId: string; expanded: ReadonlySet<string>; all: boolean } = { treeId: '', expanded: new Set(), all: false }

/**
 * Ce que montre l'arbre (`?vue=`) : les ancêtres et descendants de la personne (par défaut), ses oncles, tantes et
 * cousins, ou tout le monde. Dans l'arbre complet le dessin ne change jamais : choisir quelqu'un y mène seulement la vue.
 */
type TreeView = 'lignee' | 'cousins' | 'complet'

/** dernier arbre complet calculé, et son zoom : gardés le temps d'ouvrir une fiche */
let lastWhole: { index: object; key: string; layout: TreeLayout } | null = null
let wholeZoom: { treeId: string; zoom: number } | null = null

/** Ce qu'on voyait en quittant l'arbre (étape de l'historique, zoom, point du dessin au milieu) : on le retrouve en y revenant. */
let lastPlace: { key: string; zoom: number; x: number; y: number } | null = null

/** « 1 frère », « 2 sœurs » */
function some(list: Person[], him: string, her: string) {
  const women = list.filter((p) => p.sex === 'F').length
  const men = list.length - women
  return [men > 0 && `${men} ${him}${men > 1 ? 's' : ''}`, women > 0 && `${women} ${her}${women > 1 ? 's' : ''}`].filter((t) => t !== false)
}

/** « 2 oncles, 3 tantes, 1 cousin, 4 cousines » */
function countRelatives(people: { uncles: Person[]; cousins: Person[] }): string {
  return [...some(people.uncles, 'oncle', 'tante'), ...some(people.cousins, 'cousin', 'cousine')].join(', ')
}

/** « 1 frère, 2 sœurs, 1 demi-frère » */
function countSiblings(index: FamilyIndex, id: string): string {
  const all = siblings(index, id)
  const people = (half: boolean) => all.filter((s) => isHalfSibling(index, id, s) === half).map((s) => index.byId.get(s)!)
  const known = [...some(people(false), 'frère', 'sœur'), ...some(people(true), 'demi-frère', 'demi-sœur')]
  return known.length ? known.join(', ') : 'Aucun connu pour cette personne'
}

const ARRANGEMENTS: Array<{ value: TreeArrangement; label: string }> = [
  { value: 'generations', label: 'Générations' },
  { value: 'dates', label: 'Dates' },
  { value: 'vies', label: 'Durées de vie' },
]

/** toutes les pistes affichées conviennent */
const ANY = '*'
const leadIsAimed = (id: string | undefined, aimed: string) => aimed === ANY || aimed === id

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
  const probable = useProbable()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const arrival = useNavigationType()
  const sheet = useSheet()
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
  // une rangée par génération, ou une échelle de temps à gauche (année de naissance, ou vie entière)
  const [arrangement, setArrangement] = useState<TreeArrangement>(getTreeArrangement)
  const near = useMemo(() => {
    const { uncles, cousins } = focusId ? unclesAndCousins(index, focusId) : { uncles: [], cousins: [] }
    const people = (ids: string[]) => ids.map((id) => index.byId.get(id)!)
    return { uncles: people(uncles), cousins: people(cousins) }
  }, [index, focusId])
  // frères et sœurs de la personne au centre, sur sa rangée
  const withSiblings = useSyncExternalStore(onShowSiblings, getShowSiblings)
  const asked = params.get('vue')
  const treeView: TreeView = asked === 'complet' ? 'complet' : asked === 'cousins' && near.uncles.length > 0 ? 'cousins' : 'lignee'
  const byDates = arrangement !== 'generations' && treeView === 'lignee'
  const byLives = byDates && arrangement === 'vies'
  const years = byDates ? yearsOf(index) : null
  // pistes : à part de l'arbre, et seulement si on le demande (pour tout l'arbre, ou pour une seule personne au clic droit)
  const allLeads = useLeads()
  const [showLeads, setShow] = useState(getShowLeads)
  const onlyHers = params.get('pistes') === '1'
  const leads = useMemo(() => {
    if (onlyHers && focusId) return leadsAbout(allLeads, focusId)
    return showLeads ? allLeads : []
  }, [allLeads, showLeads, onlyHers, focusId])
  const leadById = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads])
  const [openedLead, setOpenedLead] = useState<Lead | null>(null)
  const [listing, setListing] = useState(false)
  /** piste à montrer à l'écran, choisie dans la liste ; ANY : celles de la personne */
  const aimed = params.get('piste') ?? (onlyHers ? ANY : null)

  // lieux et métiers écrits sur les cartes, seulement si on le demande ; calculés une fois par personne
  const [shownFacts, setFacts] = useState(getShownFacts)
  const cards = useMemo(() => {
    if (!shownFacts.places && !shownFacts.trades) return null
    const done = new Map<string, { facts: CardFact[]; height: number }>()
    return (p: Person) => {
      let card = done.get(p.id)
      if (!card) {
        const facts = factsOf(index, p, shownFacts)
        done.set(p.id, (card = { facts, height: cardHeight(p, facts) }))
      }
      return card
    }
  }, [index, shownFacts])

  // selon la place à l'ouverture, pour que les parents se voient toujours ; gardé ensuite, l'arbre ne change pas tout seul
  const [ancestors] = useState(() => openingAncestors(drawingWidth() / cardZoom()))
  const [stage] = useState(() => ({ width: drawingWidth(), height: innerHeight * (isSmallScreen() ? 0.35 : innerWidth < 900 ? 0.5 : 0.8) }))
  const anchorId = data.tree.root_person_id && index.byId.has(data.tree.root_person_id) ? data.tree.root_person_id : data.persons[0]?.id
  const special = useMemo(() => {
    if (treeView === 'lignee' || !focusId) return null
    const heightOf = cards ? (id: string) => cards(index.byId.get(id)!).height : undefined
    if (treeView === 'cousins') return computeCousins(index, focusId, heightOf, withSiblings)
    const key = JSON.stringify([anchorId, stage, shownFacts])
    if (lastWhole?.index !== index || lastWhole.key !== key) lastWhole = { index, key, layout: computeWhole(index, anchorId, stage, heightOf, 20 * cardZoom()) }
    return lastWhole.layout
  }, [treeView, index, treeView === 'complet' ? anchorId : focusId, stage, cards, shownFacts, withSiblings])
  const layout = useMemo(() => {
    if (!focusId) return null
    if (special) return focusOn(special, focusId)
    const opts = {
      ancestors: unfoldAll ? Infinity : ancestors,
      descendants: unfoldAll ? Infinity : DESCENDANTS,
      expanded,
      siblings: withSiblings,
      leads: leadSlots(leads, years),
      heightOf: cards
        ? (n: { personId?: string; lead?: LeadSlot }) => {
            const lead = n.lead && leadById.get(n.lead.id)
            const p = lead ? (n.lead!.flipped ? lead.subject : lead.person) : index.byId.get(n.personId ?? '')
            return p ? cards(p).height : CARD_H
          }
        : undefined,
    }
    return (years && (byLives ? computeLifeLayout : computeTimeLayout)(index, focusId, opts, years)) ?? computeLayout(index, focusId, { ...opts, placeholders: canEdit })
  }, [index, focusId, canEdit, expanded, unfoldAll, ancestors, years, byLives, leads, leadById, cards, special, withSiblings])
  // une branche dépliée reste sous le doigt : on retient où était sa carte à l'écran
  const keepInPlace = useRef<{ personId: string; sx: number; sy: number } | null>(null)

  const { zoom, zoomRef, zoomAt, zoomTo, resetZoom, panHandlers, view } = useZoomPan(scroller, layout?.width, {
    minZoom: layout && treeView === 'complet' ? Math.min(TREE_MIN_ZOOM, (0.4 * stage.width) / layout.width, (0.4 * stage.height) / layout.height) : TREE_MIN_ZOOM,
    baseZoom: cardZoom(),
  })
  const area = useMemo(() => (layout && view.width ? visibleRect(view, zoom, layout.width) : null), [layout, view, zoom])
  // de loin, des cartes simplifiées : moins d'éléments à dessiner, et un nom lisible plus longtemps
  // (sans les cases « Ajouter… » ni leurs traits)
  const detail: CardDetail = zoom >= 0.5 ? 'full' : zoom >= 0.2 ? 'name' : 'dot'
  /** arbre complet vu de loin : un seul dessin, trop petit pour toucher une carte précise */
  const asMap = treeView === 'complet' && detail === 'dot'
  const shownNodes = useMemo(
    () => (layout && area && !asMap ? layout.nodes.filter((n) => intersects(area, n.x - CARD_W / 2, n.y, CARD_W, heightOfNode(n))) : []),
    [layout, area, asMap],
  )
  // personnes encore repliées (un ancêtre commun à deux branches repliées compte deux fois : ordre de grandeur)
  const folded = useMemo(() => (layout ? layout.nodes.reduce((s, n) => s + (n.moreUp ?? 0) + (n.moreDown ?? 0), 0) : 0), [layout])
  const shownEdges = useMemo(
    () =>
      layout && area && !asMap
        ? layout.edges.filter(
            (e) => (detail === 'full' || e.lead || e.persons.length === 2) && intersects(area, e.box[0], e.box[1], e.box[2], e.box[3]),
          )
        : [],
    [layout, area, detail, asMap],
  )

  const scale = layout?.scale
  const marks = useMemo(() => {
    if (!layout || !scale) return []
    const step = tickStep((scale.yOf(1) - scale.yOf(0)) * zoom)
    return ticks(scale.yearAt(0), scale.yearAt(layout.height), step).map((year) => ({ year, y: scale.yOf(year) * zoom }))
  }, [layout, scale, zoom])
  /** la plus ancienne naissance écrite sur une fiche, parmi les cartes affichées */
  const oldest = useMemo(
    () =>
      scale
        ? layout!.nodes.reduce<LayoutNode | null>((a, n) => (n.personId && n.dating?.kind !== 'estimated' && (!a || n.y < a.y) ? n : a), null)
        : null,
    [layout, scale],
  )
  const goTo = (n: LayoutNode) => {
    const el = scroller.current
    if (!el || !layout) return
    const z = zoomRef.current
    el.scrollTo({
      left: n.x * z + offsetX(el.clientWidth, layout.width * z) - el.clientWidth / 2,
      top: (n.y + headOfNode(n) / 2) * z - el.clientHeight / 2,
      behavior: 'smooth',
    })
  }

  /** zoom où tout le dessin tient dans la zone */
  const fitZoom = (el: HTMLElement, l: TreeLayout) => Math.min(1, (el.clientWidth - 16) / l.width, (el.clientHeight - 32) / l.height)
  /** Réduit le dessin pour voir tout l'arbre (ou le plus possible) d'un coup. */
  const showAll = () => {
    const el = scroller.current
    if (!el || !layout) return
    zoomTo(fitZoom(el, layout), layout.width / 2, layout.height / 2)
    overview.current = zoomRef.current
  }
  // vue d'ensemble de l'arbre complet : elle le reste quand la zone change de taille (panneau ouvert, téléphone tourné)
  const overview = useRef(0)
  useEffect(() => {
    if (treeView === 'complet' && overview.current === zoomRef.current) showAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.width, view.height, treeView])
  /** carte où l'on vient d'arriver en suivant un renvoi : entourée un instant */
  const [arrived, setArrived] = useState<LayoutNode | null>(null)
  /** Mène à une carte de l'arbre complet, assez près pour lire les noms. */
  const jumpTo = (n: LayoutNode | undefined) => {
    if (!n) return
    setArrived(n)
    if (zoomRef.current < 0.5) zoomTo(cardZoom(), n.x, n.y + heightOfNode(n) / 2)
    else goTo(n)
  }
  /** carte de tête d'un groupe de l'arbre complet */
  const headOf = (group: number) => {
    const t = layout?.titles?.[group - 1]
    return t && layout.nodes.find((n) => n.personId === t.personId && n.key.startsWith(`${group - 1}-`))
  }

  const shownView = useRef<TreeView | null>(null)
  /** dernière personne au centre, et dernier appui sur « Recentrer » */
  const centered = useRef('')
  const hadSiblings = useRef(withSiblings)
  const hadLives = useRef(false)
  // recentre la vue sur la personne choisie (ou garde en place la branche qu'on vient de déplier)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !layout) return
    const z = zoomRef.current
    const before = shownView.current
    shownView.current = treeView
    const wanted = `${focusId} ${recenter}`
    const moved = centered.current !== wanted
    centered.current = wanted
    // on vient de demander ses frères et sœurs (interrupteur ou clic droit) : ils doivent se voir, avec les parents
    const back = !before && arrival === 'POP' && lastPlace?.key === location.key ? lastPlace : null
    // on passe aux durées de vie : la personne et ses parents, dont les cartes sont côte à côte
    const lives = byLives && !hadLives.current
    hadLives.current = byLives
    if (back) {
      hadSiblings.current = withSiblings
      return zoomTo(back.zoom, back.x, back.y)
    }
    const frame = treeView === 'lignee' && (lives || (withSiblings && !hadSiblings.current) || (moved && params.has('fratrie')))
    hadSiblings.current = withSiblings
    if (frame && focusId) {
      const kin = new Set([focusId, ...(withSiblings ? siblings(index, focusId) : []), ...(index.parentsOf.get(focusId) ?? [])])
      const shown = layout.nodes.filter((n) => n.personId && kin.has(n.personId))
      const [l, r] = [Math.min(...shown.map((n) => n.x)) - CARD_W / 2, Math.max(...shown.map((n) => n.x)) + CARD_W / 2]
      const [t, b] = [Math.min(...shown.map((n) => n.y)), Math.max(...shown.map((n) => n.y + headOfNode(n)))]
      const base = before ? z : cardZoom()
      const fit = Math.min(base, (el.clientWidth - 32) / (r - l), (el.clientHeight - 32) / (b - t))
      keepInPlace.current = null
      const readable = Math.min(base, 0.75 * cardZoom())
      if (fit >= (lives ? 0.6 * cardZoom() : readable)) return zoomTo(fit, (l + r) / 2, (t + b) / 2)
      // une grande fratrie dépasse : les noms restent lisibles, et l'on voit au moins la personne et le plus proche
      const far = (n: LayoutNode) => Math.abs(n.x - layout.focusX)
      const next = shown.filter((n) => n.generation === 0 && !n.isFocus).sort((a, b) => far(a) - far(b))[0] as LayoutNode | undefined
      const away = next ? far(next) : 0
      const zoomed = next ? Math.max(0.5, Math.min(readable, (el.clientWidth - 16) / (away + CARD_W))) : readable
      const seen = !next || 2 * away + CARD_W <= el.clientWidth / zoomed
      return zoomTo(zoomed, seen ? layout.focusX : (layout.focusX + next.x) / 2, layout.focusY)
    }
    if (before !== treeView && (before || treeView !== 'lignee')) {
      keepInPlace.current = null
      const [fx, fy] = [layout.focusX, layout.focusY + CARD_H / 2]
      const all = fitZoom(el, layout)
      // au retour d'une fiche, l'arbre complet reprend son zoom, sur la même personne
      const again = !before && wholeZoom?.treeId === data.tree.id ? wholeZoom.zoom : 0
      if (treeView === 'complet') {
        if (again > all * 1.5) zoomTo(again, fx, fy)
        else {
          zoomTo(all, layout.width / 2, layout.height / 2)
          overview.current = zoomRef.current
        }
      } else if (treeView === 'cousins') {
        // tout le monde si les noms restent lisibles ; sinon la personne et son cousin le plus proche, avec ses parents
        const fit = Math.min(cardZoom(), all)
        const cousins = new Set(near.cousins.map((p) => p.id))
        const beside = layout.nodes
          .filter((n) => (cousins.size ? cousins.has(n.personId!) : near.uncles.some((p) => p.id === n.personId)))
          .sort((a, b) => Math.abs(a.x - fx) - Math.abs(b.x - fx))[0]
        const pair = Math.min(cardZoom(), el.clientWidth / (Math.abs(beside.x - fx) + CARD_W + 90), el.clientHeight / (2 * ROW))
        if (fit >= 0.5) zoomTo(fit, layout.width / 2, layout.height / 2)
        else if (pair >= 0.25) zoomTo(Math.max(fit, pair), (beside.x + fx) / 2, layout.focusY - V_GAP / 2)
        else zoomTo(Math.min(cardZoom(), 0.7), fx, fy)
      } else zoomTo(cardZoom(), fx, fy)
      return
    }
    const keep = keepInPlace.current
    keepInPlace.current = null
    const kept = keep && layout.nodes.find((n) => n.personId === keep.personId && !n.repeat)
    if (keep && kept) {
      const ox = offsetX(el.clientWidth, layout.width * z)
      el.scrollLeft = kept.x * z + ox - keep.sx
      el.scrollTop = kept.y * z - keep.sy
      return
    }
    // l'écran s'ouvre avec une fiche à côté : on se place sur la personne qu'on lit
    const read = !before && sheet.id !== focusId ? layout.nodes.find((n) => n.personId === sheet.id && !n.repeat) : undefined
    let x = read?.x ?? layout.focusX
    let y = (read?.y ?? layout.focusY) + CARD_H / 2
    // choisie de loin (ou dans la recherche) : on s'approche assez pour lire
    // (par durées de vie, le cadrage de l'ouverture montre déjà la personne et ses parents)
    if ((treeView !== 'lignee' || (byLives && !aimed)) && !moved) return
    if (treeView === 'complet' && z < 0.2) return zoomTo(cardZoom(), x, y)
    // on a demandé une piste, ou celles d'une personne : la plus proche doit se voir, avec la personne si les deux tiennent
    if (aimed) {
      const spots = [
        ...layout.nodes.flatMap((n) => (n.lead && leadIsAimed(n.lead, aimed) ? [[n.x, n.y + CARD_H / 2]] : [])),
        ...layout.edges.flatMap((e) => (e.chip && leadIsAimed(e.lead, aimed) ? [e.chip] : [])),
      ]
      const spot = spots.sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y))[0]
      if (spot) {
        const fits = Math.abs(spot[0] - x) + CARD_W < el.clientWidth / z && Math.abs(spot[1] - y) + CARD_H < el.clientHeight / z
        x = fits ? (x + spot[0]) / 2 : spot[0]
        y = fits ? (y + spot[1]) / 2 : spot[1]
      }
    }
    el.scrollTo({ left: x * z - el.clientWidth / 2, top: y * z - el.clientHeight / 2, behavior: 'smooth' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, recenter, zoomRef, aimed])
  useEffect(() => {
    if (treeView === 'complet') wholeZoom = { treeId: data.tree.id, zoom }
  }, [treeView, zoom, data.tree.id])

  // en quittant l'écran (fiche en grand, téléphone), on retient ce qu'on voyait
  const leaving = useRef({ key: location.key, width: layout?.width })
  useLayoutEffect(() => {
    leaving.current = { key: location.key, width: layout?.width }
  })
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    return () => {
      const { key, width } = leaving.current
      const z = zoomRef.current
      if (width) lastPlace = { key, zoom: z, x: (el.scrollLeft + el.clientWidth / 2 - offsetX(el.clientWidth, width * z)) / z, y: (el.scrollTop + el.clientHeight / 2) / z }
    }
  }, [zoomRef, layout === null])

  useStayPut(scroller, {
    sheet,
    zoomRef,
    width: layout?.width,
    centerId: focusId,
    boxOf: (id) => {
      const n = layout?.nodes.find((x) => x.personId === id && !x.repeat)
      return n ? { x: n.x - CARD_W / 2, y: n.y, w: CARD_W, h: headOfNode(n) } : null
    },
    // pas dessinée ici (branche repliée, cousin éloigné) : l'arbre va jusqu'à elle
    onMissing: (id) => id !== focusId && navigate({ search: sheet.keep(`?p=${id}`) }, { replace: true, state: location.state }),
  })

  const trail = useTrail(index, focusId)
  // dans l'arbre complet on y reste ; depuis les oncles et cousins, on passe à la famille de la personne choisie
  // une fiche ouverte à côté suit la personne mise au centre
  const setFocus = (id: string) => trail.visit(id, `?p=${id}${treeView === 'complet' ? '&vue=complet' : ''}${sheet.id ? `&fiche=${id}` : ''}`)
  const showView = (v: TreeView) => navigate({ search: sheet.keep(v === 'lignee' ? `?p=${focusId}` : `?p=${focusId}&vue=${v}`) }, { state: location.state })
  /** Garde une carte à sa place à l'écran pendant que le dessin change. */
  const hold = (personId: string) => {
    const el = scroller.current
    const n = layout?.nodes.find((x) => x.personId === personId && !x.repeat)
    if (!el || !layout || !n) return
    const z = zoomRef.current
    keepInPlace.current = {
      personId,
      sx: n.x * z + offsetX(el.clientWidth, layout.width * z) - el.scrollLeft,
      sy: n.y * z - el.scrollTop,
    }
  }
  /** Pistes de tout l'arbre, ou aucune ; on quitte aussi la vue « une seule personne ». */
  const toggleLeads = (on: boolean) => {
    if (focusId) hold(focusId)
    setShowLeads(on)
    setShow(on)
    if (onlyHers) navigate({ search: sheet.keep(`?p=${focusId}`) }, { replace: true, state: location.state })
  }
  const toggleSiblings = (on: boolean) => {
    if (!on || treeView === 'cousins') hold(focusId!)
    setShowSiblings(on)
  }
  /** Lieux ou métiers sur les cartes : elles changent de hauteur, celle du milieu de l'écran ne bouge pas. */
  const toggleFacts = (change: Partial<typeof shownFacts>) => {
    const el = scroller.current
    if (el && layout) {
      const z = zoomRef.current
      const cx = (el.scrollLeft + el.clientWidth / 2 - offsetX(el.clientWidth, layout.width * z)) / z
      const cy = (el.scrollTop + el.clientHeight / 2) / z
      const away = (n: LayoutNode) => Math.hypot(n.x - cx, n.y + headOfNode(n) / 2 - cy)
      const middle = layout.nodes.reduce<LayoutNode | null>((a, n) => (n.personId && !n.repeat && (!a || away(n) < away(a)) ? n : a), null)
      if (middle) hold(middle.personId!)
    }
    const next = { ...shownFacts, ...change }
    setShownFacts(next)
    setFacts(next)
  }
  const pickLead = (l: Lead) => {
    setListing(false)
    setShowLeads(true)
    setShow(true)
    setRecenter((r) => r + 1)
    navigate({ search: `?p=${l.subject.id}&piste=${l.id}` }, { state: trailTo(location, focusId, l.subject.id) })
  }
  /** Déplie la branche au-dessus (ancêtres) ou au-dessous (descendants) d'une carte, sans bouger la vue. */
  const unfold = (n: LayoutNode) => {
    hold(n.personId!)
    setExpanded((s) => new Set(s).add(n.personId!))
  }
  // appuis sur les cartes : fonctions stables, pour ne redessiner que les cartes qui changent
  const pick = (n: LayoutNode) => {
    if (n.repeat) jumpTo(layout?.nodes.find((x) => x.personId === n.personId && !x.repeat))
    // une fiche est ouverte à côté : toucher quelqu'un la remplace, l'arbre reste en place
    else if (sheet.id || n.isFocus) sheet.open(n.personId!)
    else setFocus(n.personId!)
  }
  /** Vue d'ensemble : on touche une famille plus qu'une personne ; la carte la plus proche du doigt est agrandie. */
  const pickNear = (e: React.MouseEvent) => {
    if (!layout) return
    const box = e.currentTarget.getBoundingClientRect()
    const [x, y] = [(e.clientX - box.left) / zoom, (e.clientY - box.top) / zoom]
    const away = (n: LayoutNode) => Math.hypot(n.x - x, n.y + heightOfNode(n) / 2 - y)
    const n = layout.nodes.reduce((a, b) => (away(b) < away(a) ? b : a))
    if (away(n) * zoom > 60) return
    if (n.repeat || n.isFocus) jumpTo(n)
    else if (sheet.id) sheet.open(n.personId!)
    else setFocus(n.personId!)
  }
  const actions = { pick, unfold, follow: (n: LayoutNode) => jumpTo(headOf(n.next!)) }
  const latest = useRef(actions)
  useLayoutEffect(() => {
    latest.current = actions
  })
  const onPick = useCallback((n: LayoutNode) => latest.current.pick(n), [])
  const onFollow = useCallback((n: LayoutNode) => latest.current.follow(n), [])
  const onUnfold = useCallback((n: LayoutNode) => latest.current.unfold(n), [])

  if (!focus || !layout) {
    return <FirstPerson />
  }

  const firstName = focus.first_names.split(' ')[0]
  const docCount = documentsOf(focus.id).length
  /** options allumées, comptées sur le bouton « Affichage » : on sait pourquoi l'arbre a changé d'aspect */
  const activeOptions = [
    shownFacts.places && 'lieux',
    shownFacts.trades && 'métiers',
    treeView === 'lignee' && showLeads && !onlyHers && allLeads.length > 0 && 'pistes',
    byDates && (byLives ? 'durées de vie' : 'dates'),
    treeView === 'lignee' && unfoldAll && 'tout déplié',
  ].filter((o) => o !== false)
  /** de loin, un repère sur la personne qu'on regarde : celle de la fiche ouverte, sinon celle du centre */
  const pinned = layout.nodes.find((n) => n.personId === (sheet.id ?? focus.id) && !n.repeat)
  /** arbre par vies : l'époque de la personne centrale, sur toute la largeur */
  const center = byLives ? layout.nodes.find((n) => n.isFocus) : undefined
  const era = center?.life && { y: center.y, h: center.life.h, kind: center.life.kind }
  const drawnLeads = new Set([...layout.nodes, ...layout.edges].flatMap((x) => x.lead ?? [])).size

  return (
    <main className="tree-screen">
      <TopAppBar
        title="Arbre"
        actions={
          <>
            <ZoomActions
              zoom={zoom}
              onOut={() => zoomAt(zoom / 1.2)}
              onIn={() => zoomAt(zoom * 1.2)}
              onAll={showAll}
              onCenter={() => { resetZoom(); setRecenter((r) => r + 1) }}
            />
            <BarPanel label="Affichage" icon="tune" active={activeOptions}>
            <label className="switch-row">
              <span>
                Lieux
                <small className="switch-help">
                  {shownFacts.places ? '« Enfants » : où ses enfants sont nés, donc où la personne a sans doute vécu' : 'Naissance, mariage, décès, lieux de vie'}
                </small>
              </span>
              <input type="checkbox" role="switch" className="switch" checked={shownFacts.places} onChange={(e) => toggleFacts({ places: e.target.checked })} />
            </label>
            <label className="switch-row">
              <span>Métiers</span>
              <input type="checkbox" role="switch" className="switch" checked={shownFacts.trades} onChange={(e) => toggleFacts({ trades: e.target.checked })} />
            </label>
            {cards && detail !== 'full' && (
              <button className="tonal" onClick={() => { resetZoom(); setRecenter((r) => r + 1) }}>
                <Icon name="zoom-in" />
                Agrandir pour les lire
              </button>
            )}

            {treeView !== 'lignee' && (
              <p className="supporting-text">Les pistes et le rangement par dates ou durées de vie sont dans « Ancêtres et descendants ».</p>
            )}
            {allLeads.length > 0 && treeView === 'lignee' && (
              <>
                <label className="switch-row">
                  <span>
                    Pistes
                    <small className="switch-help">
                      {!showLeads || onlyHers
                        ? 'Des personnes possibles, pas encore prouvées'
                        : `${drawnLeads || 'Aucune'} autour de ${firstName || fullName(focus)}, ${allLeads.length} dans l’arbre`}
                    </small>
                  </span>
                  <input type="checkbox" role="switch" className="switch" checked={showLeads && !onlyHers} onChange={(e) => toggleLeads(e.target.checked)} />
                </label>
                <button className="text" onClick={() => setListing(true)}>
                  <Icon name="lightbulb" />
                  Liste des pistes ({allLeads.length})
                </button>
              </>
            )}

            {treeView === 'lignee' && (
              <>
                <p className="pane-label">Ranger par</p>
                <Segmented
                  label="Ranger par"
                  options={ARRANGEMENTS}
                  value={arrangement}
                  onChange={(a) => {
                    setTreeArrangement(a)
                    setArrangement(a)
                  }}
                />
                {scale && (
                  <p className="supporting-text">
                    {byLives
                      ? 'Chaque carte va de la naissance au décès. Côte à côte, deux personnes ont vécu en même temps : elles ont pu se connaître, sans que ce soit sûr.'
                      : 'Plus une carte est haute, plus la naissance est ancienne.'}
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
                {(unfoldAll || expanded.size > 0) && (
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
                    Replier les branches
                  </button>
                )}
              </>
            )}
            {!unfoldAll && folded > 0 && (
              <button
                className="tonal"
                onClick={() => {
                  setUnfoldAll(true)
                  setRecenter((r) => r + 1)
                }}
              >
                <Icon name="unfold-more" />
                Déplier toutes les branches ({folded})
              </button>
            )}
          <PaneFold id="aide" title="Légende et aide">
            <ProbableLegend count={probable.size} />
            {drawnLeads > 0 && (
              <p className="probable-legend-row" title={LEAD_HELP}>
                <span className="legend-swatch lead" aria-hidden />
                <span>
                  <LeadTag /> pas prouvée, pas comptée dans l’arbre
                </span>
              </p>
            )}
            {byLives && scale && (
              <>
                <p className="probable-legend-row">
                  <span className="legend-swatch era" aria-hidden />
                  <span>Entre les deux grands traits : la vie de {firstName || fullName(focus)}. Qui touche cette bande a vécu en même temps.</span>
                </p>
                <p className="probable-legend-row">
                  <span className="legend-swatch fading" aria-hidden />
                  <span>Bas estompé : date de décès inconnue ou approximative. Sans date, la couleur s’arrête au dernier mariage ou à la dernière naissance connue.</span>
                </p>
                <p className="probable-legend-row">
                  <span className="legend-swatch short" aria-hidden />
                  <span>Vie courte : seule la partie colorée compte, le reste laisse la place du nom.</span>
                </p>
              </>
            )}
            {layout.edges.some((e) => e.second) && (
              <p className="probable-legend-row">
                <span className="legend-swatch second" aria-hidden />
                <span>Lien vers une personne déjà dessinée ailleurs (souvent un mariage entre cousins)</span>
              </p>
            )}
            <ul className="pane-tips">
              <li>Touchez une personne pour afficher sa famille, touchez-la encore pour ouvrir sa fiche.</li>
              {sheet.id && <li>Tant qu’une fiche est ouverte à côté, toucher quelqu’un d’autre montre la sienne sans déplacer l’arbre.</li>}
              {folded > 0 && !unfoldAll && <li>Touchez une flèche au bord de l’arbre pour déplier une branche.</li>}
              {layout.titles && <li>L’arbre est rangé en {layout.titles.length} familles : « Suite de sa famille » mène de l’une à l’autre.</li>}
              {treeView === 'cousins' && <li>Ses parents et grands-parents montrent le lien entre eux.</li>}
              <li>Faites glisser pour vous déplacer. Pour zoomer : pincez avec deux doigts, ou Ctrl + molette.</li>
              <li>Clic droit sur une personne, ou appui long avec le doigt : ses raccourcis.</li>
            </ul>
            <p className="supporting-text">
              {layout.persons} personne{layout.persons > 1 ? 's' : ''} affichée{layout.persons > 1 ? 's' : ''}, sur{' '}
              {layout.generations} génération{layout.generations > 1 ? 's' : ''}.
            </p>
          </PaneFold>
            </BarPanel>
          </>
        }
      >
        <PersonSearch onPick={setFocus} />
      </TopAppBar>

      <div className={pageClass(sheet)}>
        <SidePane options="Qui voir" head={<>
          {treeCount > 1 && (
            <Link to="/" className="tree-switch" title="Changer d’arbre">
              <Icon name="tree" size={20} />
              <span className="tree-switch-name">{data.tree.name}</span>
              <span className="tree-switch-action">Changer</span>
            </Link>
          )}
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
              {docCount > 0 && <span className="count">· {docCount} document{docCount > 1 ? 's' : ''}</span>}
            </button>
          )}
          </>}>
          <div className="tree-choices">
            <ViewChoice
              label="Qui voir dans l’arbre"
              value={treeView}
              onChange={showView}
              options={[
                { value: 'lignee', label: 'Ancêtres et descendants' },
                { value: 'cousins', label: 'Oncles, tantes et cousins', help: near.uncles.length ? countRelatives(near) : 'Aucun connu pour cette personne', disabled: near.uncles.length === 0 },
                { value: 'complet', label: 'Tout l’arbre', help: `${data.persons.length.toLocaleString('fr-FR')} personne${data.persons.length > 1 ? 's' : ''}` },
              ]}
            />
            {treeView !== 'complet' && (
              <label className="switch-row">
                <span>
                  Ses frères et sœurs
                  <small className="switch-help">{countSiblings(index, focus.id)}</small>
                </span>
                <input type="checkbox" role="switch" className="switch" checked={withSiblings} onChange={(e) => toggleSiblings(e.target.checked)} />
              </label>
            )}
          </div>
        </SidePane>

        <div className={`tree-stage${scale ? ' has-axis' : ''}`}>
          <div className="stage-top">
            {treeView !== 'lignee' && (
              <div className="view-bar">
                <p>
                  <strong>{treeView === 'complet' ? 'Tout l’arbre' : `Oncles, tantes et cousins de ${firstName || fullName(focus)}`}</strong>
                  {treeView === 'complet' && detail === 'dot' && <span>Touchez une famille pour l’agrandir.</span>}
                </p>
                {treeView === 'complet' && detail === 'dot' && (
                  <button className="tonal view-bar-go" onClick={() => jumpTo(layout.nodes.find((n) => n.isFocus))}>
                    <Icon name="focus" />
                    Aller à {firstName || fullName(focus)}
                  </button>
                )}
                <button className="text" onClick={() => showView('lignee')}>
                  <Icon name="close" />
                  <span>Quitter<span className="view-bar-more"> cette vue</span></span>
                </button>
              </div>
            )}
            {onlyHers && treeView === 'lignee' && (
              <div className="view-bar">
                <p>
                  <strong>{leads.length > 0 ? `Pistes de ${firstName || fullName(focus)}` : `Aucune piste pour ${firstName || fullName(focus)}`}</strong>
                </p>
                <button className="text" onClick={() => toggleLeads(false)}>
                  <Icon name="close" />
                  Masquer
                </button>
              </div>
            )}
            <VisitedTrail focusId={focus.id} trail={trail} onHome={setFocus} />
          </div>
          {scale && <TimeAxis marks={marks} scroller={scroller} />}
          <div
            className="tree-canvas"
            ref={scroller}
            {...panHandlers}
          >
            <div style={{ width: layout.width * zoom, height: layout.height * zoom, minWidth: '100%', minHeight: '100%', position: 'relative' }}>
              {era && <span className={`era ends-${era.kind}`} style={{ top: era.y * zoom, height: Math.max(2, era.h * zoom) }} aria-hidden />}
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
                  style={{ '--line-w': Math.max(2, 1.5 / zoom), pointerEvents: asMap ? 'auto' : undefined } as React.CSSProperties}
                  onClick={asMap ? pickNear : undefined}
                  aria-hidden
                >
                  {asMap && special && <WholeMap layout={special} index={index} />}
                  {shownEdges.map((e) => (
                    <polyline
                      key={e.key}
                      className={lineClass(e, probable)}
                      points={e.points.map((p) => p.join(',')).join(' ')}
                    />
                  ))}
                </svg>
                {layout.titles?.map((t) => (
                  <GroupTitle key={t.group} title={t} person={index.byId.get(t.personId)!} zoom={zoom} onOpen={() => jumpTo(headOf(t.group))} />
                ))}
                {shownNodes.map((n) =>
                  n.lead ? (
                    <LeadCard
                      key={n.key}
                      lead={leadById.get(n.lead)!}
                      node={n}
                      detail={detail}
                      facts={cards?.(n.leadFlipped ? leadById.get(n.lead)!.subject : leadById.get(n.lead)!.person).facts}
                      onOpen={setOpenedLead}
                    />
                  ) : n.placeholder ? (
                    detail === 'full' && <AddCard key={n.key} node={n} onAdd={setAdding} />
                  ) : (
                    <NodeCard
                      key={n.key}
                      node={n}
                      person={index.byId.get(n.personId!)!}
                      probable={probable.has(n.personId!)}
                      detail={detail}
                      read={n.personId === sheet.id}
                      half={withSiblings && treeView !== 'complet' && n.generation === 0 && isHalfSibling(index, focus.id, n.personId!)}
                      facts={cards?.(index.byId.get(n.personId!)!).facts}
                      onPick={onPick}
                      onUnfold={onUnfold}
                      onFollow={onFollow}
                    />
                  ),
                )}
                {byLives && (
                  <svg className="tree-lines" width={layout.width} height={layout.height} style={{ '--line-w': Math.max(2, 1.5 / zoom) } as React.CSSProperties} aria-hidden>
                    {shownEdges.map((e) => (
                      <g key={e.key} className={lineClass(e, probable)}>
                        {e.over?.map(([from, to, y]) => <path key={from} d={`M${from} ${y}H${to}`} />)}
                        {e.dot && detail !== 'dot' && <circle cx={e.dot[0]} cy={e.dot[1]} r={Math.max(5, 3 / zoom)} />}
                      </g>
                    ))}
                  </svg>
                )}
                {arrived && special && (
                  <span
                    key={`${arrived.key}-arrivee`}
                    className="arrival-ring"
                    style={cardStyle(arrived)}
                    onAnimationEnd={() => setArrived(null)}
                    aria-hidden
                  />
                )}
                {treeView === 'complet' && detail !== 'full' && pinned && (
                  <span className="you-are-here" style={{ left: pinned.x, top: pinned.y, '--k': cardZoom() / zoom } as React.CSSProperties} aria-hidden>
                    <Icon name="place" size={22} />
                    {index.byId.get(pinned.personId!)!.first_names.split(' ')[0] || fullName(index.byId.get(pinned.personId!)!)}
                  </span>
                )}
                {shownEdges.map((e) => e.chip && <LeadChip key={e.key} lead={leadById.get(e.lead!)!} at={e.chip} zoom={zoom} onOpen={setOpenedLead} />)}
              </div>
            </div>
          </div>
        </div>
        <PersonSheet
          sheet={sheet}
          actions={sheet.id !== focus.id && (
            <button className="tonal" onClick={() => setFocus(sheet.id!)}>
              <Icon name="focus" />
              Mettre au centre de l’arbre
            </button>
          )}
        />
      </div>

      {openedLead && <LeadDialog lead={openedLead} onClose={() => setOpenedLead(null)} />}
      {listing && <LeadListDialog leads={allLeads} onPick={pickLead} onClose={() => setListing(false)} />}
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

const lineClass = (e: LayoutEdge, probable: { has: (id: string) => boolean }) =>
  `${e.lead ? 'line-lead' : e.kind === 'union' ? 'line-union' : 'line-parent'}${e.second ? ' is-second' : ''}${e.persons.some((id) => probable.has(id)) ? ' is-probable' : ''}`

/** Le même dessin, avec une autre personne choisie : seules les deux cartes concernées changent. */
function focusOn(layout: TreeLayout, id: string): TreeLayout {
  let focus = layout.nodes.find((n) => n.personId === id && !n.repeat)
  if (!focus) return layout
  if (!focus.isFocus) focus = { ...focus, isFocus: true }
  return {
    ...layout,
    nodes: layout.nodes.map((n) => (n.key === focus.key ? focus : n.isFocus ? { ...n, isFocus: undefined } : n)),
    focusX: focus.x,
    focusY: focus.y,
  }
}

/** L'arbre complet vu de loin, en quelques tracés : des milliers de cartes se redessinent sans attendre à chaque zoom. */
const WholeMap = memo(function WholeMap({ layout, index }: { layout: TreeLayout; index: { byId: Map<string, Person> } }) {
  const cards = { M: '', F: '', U: '' }
  for (const n of layout.nodes) cards[index.byId.get(n.personId!)!.sex] += `M${n.x - CARD_W / 2} ${n.y}h${CARD_W}v${heightOfNode(n)}h${-CARD_W}z`
  const lines = (kind: LayoutEdge['kind']) =>
    layout.edges.filter((e) => e.kind === kind).map((e) => `M${e.points.map((p) => p.join(' ')).join('L')}`).join('')
  return (
    <>
      <rect width={layout.width} height={layout.height} fill="transparent" />
      <path className="line-parent" d={lines('parent')} />
      <path className="line-parent" d={lines('union')} />
      {(['M', 'F', 'U'] as const).map((sex) => <path key={sex} className={`map-cards sex-${sex}`} d={cards[sex]} />)}
    </>
  )
})

const TITLE_SIZE = 34
/**
 * Titre d'une famille de l'arbre complet. De loin il garde sa taille à l'écran : réduit au nom de famille, puis
 * masqué, quand il déborderait sur la famille d'à côté.
 */
function GroupTitle({ title: t, person: p, zoom, onOpen }: { title: NonNullable<TreeLayout['titles']>[number]; person: Person; zoom: number; onOpen: () => void }) {
  const full = `Famille de ${fullName(p)}`
  const size = Math.max(TITLE_SIZE, (15 * cardZoom()) / zoom)
  const room = Math.max(t.width, CARD_W) + 100
  const lines = (text: string) => (text.length * size * (text === full ? 0.6 : 0.74)) / room
  const near = size === TITLE_SIZE
  const text = lines(full) <= (near ? 4 : 1) ? full : familyName(p)
  if (!text || lines(text) > (near ? 4 : 1)) return null
  return (
    <button className="group-title" style={{ left: t.x, top: near ? t.y - 52 : t.y + 10, maxWidth: room, fontSize: size }} onClick={onOpen} aria-label={full} title={`${full}\nToucher pour l’agrandir`}>
      {text}
    </button>
  )
}

const cardStyle = (n: LayoutNode) => ({ left: n.x - CARD_W / 2, top: n.y, width: CARD_W, height: heightOfNode(n) })

/** Une personne de l'arbre avec ses boutons « déplier » : redessinée seulement si elle change, pas à chaque déplacement. */
const NodeCard = memo(function NodeCard({
  node: n,
  person: p,
  probable,
  detail,
  read,
  half,
  facts,
  onPick,
  onUnfold,
  onFollow,
}: {
  node: LayoutNode
  person: Person
  probable: boolean
  detail: CardDetail
  /** sa fiche est ouverte à côté */
  read: boolean
  /** demi-frère ou demi-sœur de la personne centrale */
  half?: boolean
  facts?: CardFact[]
  onPick: (n: LayoutNode) => void
  onUnfold: (n: LayoutNode) => void
  onFollow: (n: LayoutNode) => void
}) {
  const far = detail !== 'full'
  return (
    <>
      <PersonCard person={p} focus={n.isFocus} probable={probable} detail={detail} dating={n.dating} life={n.life} facts={facts} repeat={n.repeat} style={cardStyle(n)} onClick={() => onPick(n)} />
      {n.repeat && !far && <span className="dating-tag" style={{ left: n.x - CARD_W / 2 + 8, top: n.y - 12 }}>Aussi ailleurs : y aller</span>}
      {read && <span className="read-ring" style={cardStyle(n)} aria-hidden />}
      {half && !far && <span className="dating-tag" style={{ left: n.x + CARD_W / 2 - 8, top: n.y - 12, transform: 'translateX(-100%)' }}>{halfSiblingText(p)}</span>}
      {n.next && detail !== 'dot' && (
        <button
          className={`unfold-button follow-button${far ? ' is-far' : ''}`}
          style={{ left: n.x - CARD_W / 2, top: n.nextBelow ? n.y + heightOfNode(n) + 8 : n.y - 68, width: CARD_W, height: 60 }}
          onClick={() => onFollow(n)}
          aria-label={`Suite de la famille de ${fullName(p)}`}
        >
          <Icon name="route" size={far ? 40 : 22} />
          {far ? 'Suite' : 'Suite de sa famille'}
        </button>
      )}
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
  const bottom = y + heightOfNode(node)
  const label = up
    ? `Afficher ${count > 1 ? `${count} ancêtres` : 'un ancêtre'} de plus au-dessus de ${name}`
    : `Afficher ${count > 1 ? `${count} descendants` : 'un descendant'} de plus au-dessous de ${name}`
  return (
    <button
      className={`unfold-button ${up ? 'is-up' : 'is-down'}${far ? ' is-far' : ''}`}
      style={
        far
          ? { left: x - CARD_W / 2, top: up ? y - V_GAP - CARD_H : bottom + V_GAP, width: CARD_W, height: CARD_H }
          : { left: x - UNFOLD_W / 2, top: up ? y - 58 : bottom + 10 }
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
                Vous, vos parents, vos grands-parents, vos enfants : quelques questions suffisent, et l’on peut s’arrêter en route.
              </p>
              <button className="primary" onClick={() => navigate(`/arbre/${data.tree.id}/depart`)}>
                <Icon name="person-add" />
                Commencer pas à pas
              </button>
            </div>
            <div className="card">
              <h2 className="start-one">Ou ajouter une seule personne</h2>
              <PersonForm
                initial={emptyPerson()}
                submitLabel="Créer la première personne"
                onCancel={() => navigate('/')}
                onSubmit={async (v) => {
                  const id = newId()
                  const who = fullName(v)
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
