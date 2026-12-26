import { useLayoutEffect, useMemo, useRef, useSyncExternalStore, type RefObject } from 'react'
import { useLocation, useNavigate, type Location } from 'react-router-dom'
import { trailTo } from './navigation'
import { onTextSizeChange } from './preferences'
import { useTree } from './TreeContext'
import { offsetX } from './useZoomPan'

/**
 * Fiche ouverte à côté d'un dessin (`?fiche=` dans l'adresse) : arbre, lignées, carte. Ailleurs, et quand la place
 * manque (téléphone), la fiche garde son propre écran, `/personne/…`.
 */
const PARAM = 'fiche'
const DRAWINGS = ['', '/lignees', '/carte']

/**
 * Place de la fiche : `none`, elle a son propre écran ; `beside`, elle remplace le panneau de gauche ; `all`, les deux tiennent.
 * Largeurs en unités `--u` : tout grandit avec la taille d'affichage. À garder d'accord avec `.sheet` (src/index.css).
 */
export type SheetRoom = 'none' | 'beside' | 'all'
export function sheetRoom(width: number, height: number, rem: number): SheetRoom {
  const u = rem / 18
  const content = width - Math.max(88, 5 * rem)
  if (width < 900 || height < 500 || content < 700 * u) return 'none'
  const pane = Math.min(320 * u, Math.max(320, 0.32 * width))
  return content - pane - 480 * u >= 640 * u ? 'all' : 'beside'
}
const roomNow = () => sheetRoom(innerWidth, innerHeight, parseFloat(getComputedStyle(document.documentElement).fontSize))
const onRoom = (changed: () => void) => {
  addEventListener('resize', changed)
  const off = onTextSizeChange(changed)
  return () => {
    removeEventListener('resize', changed)
    off()
  }
}

/** Étape de l'historique où la fiche a été ouverte : la fermer y ramène, si l'on n'a rien changé d'autre depuis. */
interface SheetState {
  sheet?: { idx: number; search: string }
}
const step = () => (history.state as { idx?: number } | null)?.idx ?? 0

/** La même adresse, avec la fiche de `id`, ou sans fiche. */
export function withSheet(search: string, id: string | null): string {
  const params = new URLSearchParams(search)
  if (id) params.set(PARAM, id)
  else params.delete(PARAM)
  const text = params.toString()
  return text && `?${text}`
}

export interface Sheet {
  /** personne dont la fiche est ouverte à côté du dessin */
  id: string | null
  room: SheetRoom
  /** Ouvre une fiche, à côté du dessin s'il y en a un et s'il y a la place. */
  open: (id: string) => void
  close: () => void
  /** Adresse d'un autre réglage du même écran : la fiche ouverte le reste. */
  keep: (search: string) => string
}

export function useSheet(): Sheet {
  const { data, index } = useTree()
  const location = useLocation()
  const navigate = useNavigate()
  const room = useSyncExternalStore(onRoom, roomNow)
  return useMemo(() => {
    const treeUrl = `/arbre/${data.tree.id}`
    const { pathname, search } = location
    const besideDrawing = DRAWINGS.some((d) => pathname === treeUrl + d)
    const params = new URLSearchParams(search)
    const asked = besideDrawing ? params.get(PARAM) : null
    const id = asked && index.byId.has(asked) ? asked : null
    return {
      id,
      room,
      open: (next) => {
        if (!besideDrawing || room === 'none') return navigate(`${treeUrl}/personne/${next}`)
        if (next === id) return
        const opened = (location.state as SheetState | null)?.sheet
        const center = params.get('p') ?? data.tree.root_person_id ?? data.persons[0]?.id
        navigate(
          { search: withSheet(search, next) },
          // le chemin parcouru compte cette étape : « Revenir à… » recule du bon nombre d'écrans
          { state: { ...trailStay(location, center), sheet: id && opened ? opened : { idx: step(), search: withSheet(search, null) } } },
        )
      },
      close: () => {
        const opened = (location.state as SheetState | null)?.sheet
        const search = withSheet(location.search, null)
        if (opened && opened.search === search && opened.idx < step()) navigate(opened.idx - step())
        else navigate({ search }, { replace: true, state: { ...(location.state as object | null), sheet: undefined } })
      },
      keep: (to) => (id ? withSheet(to, id) : to),
    }
  }, [data, index, location, navigate, room])
}

/** Une étape de plus sans changer de personne au centre. */
const trailStay = (location: Location, center: string | undefined) => trailTo(location, center, '')

/** marge gardée autour de la carte dont on lit la fiche, en part de sa taille : ses proches dépassent, on voit qu'ils sont là */
const MARGIN = 0.6

/**
 * Le dessin ne bouge pas quand la fiche s'ouvre, change ou se ferme, sauf pour garder visible la personne qu'on lit.
 * `boxOf` : sa place dans le dessin, à l'échelle 1 ; `null` si elle n'y est pas. `centerId` : quand il change aussi, l'écran s'est déjà placé.
 */
export function useStayPut(
  scroller: RefObject<HTMLElement | null>,
  { sheet, zoomRef, width, centerId, boxOf, onMissing }: {
    sheet: Sheet
    zoomRef: RefObject<number>
    width: number | undefined
    centerId: string | undefined
    boxOf: (id: string) => { x: number; y: number; w: number; h: number } | null
    onMissing?: (id: string) => void
  },
) {
  const before = useRef<{ left: number; width: number; centerId?: string } | null>(null)
  const isOpen = sheet.id !== null
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || width === undefined) return
    const z = zoomRef.current
    const now = { left: el.getBoundingClientRect().left, width: el.clientWidth, centerId }
    const was = before.current
    before.current = now
    if (was && was.centerId !== centerId) return
    if (was) el.scrollLeft += now.left - was.left + offsetX(now.width, width * z) - offsetX(was.width, width * z)
    if (!sheet.id) return
    const box = boxOf(sheet.id)
    if (!box) return onMissing?.(sheet.id)
    // le plus petit déplacement qui montre la carte entière
    const left = box.x * z + offsetX(now.width, width * z) - el.scrollLeft
    const top = box.y * z - el.scrollTop
    const nudge = (at: number, size: number, room: number) => {
      const margin = Math.max(0, Math.min(size * MARGIN, (room - size) / 2))
      return at < margin ? at - margin : Math.max(0, at + size + margin - room)
    }
    const dx = nudge(left, box.w * z, now.width)
    const dy = nudge(top, box.h * z, el.clientHeight)
    if (dx || dy) el.scrollBy({ left: dx, top: dy, behavior: was ? 'smooth' : 'auto' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet.id, isOpen, sheet.room, centerId])
}
