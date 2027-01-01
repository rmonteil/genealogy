import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { isMobile } from './api'

export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 2

export function clampZoom(z: number, min = MIN_ZOOM, max = MAX_ZOOM) {
  // un millième suffit, sauf pour un très grand dessin vu de très loin (1 à 5 %)
  const steps = z < 0.1 ? 1e5 : 1e3
  return Math.min(max, Math.max(min, Math.round(z * steps) / steps))
}

/** Décalage horizontal du contenu quand il est plus étroit que la zone (il est alors centré). */
export function offsetX(viewWidth: number, contentWidth: number) {
  return Math.max(0, (viewWidth - contentWidth) / 2)
}

/** Rectangle visible, en coordonnées du dessin (à l'échelle 1). */
export interface ViewRect {
  left: number
  top: number
  right: number
  bottom: number
}

/** Zone visible d'une zone défilante (en coordonnées du dessin), agrandie de `margin` fois sa taille de chaque côté. */
export function visibleRect(
  view: { scrollLeft: number; scrollTop: number; width: number; height: number },
  zoom: number,
  contentWidth: number,
  margin = 0.5,
): ViewRect {
  const ox = offsetX(view.width, contentWidth * zoom)
  const mx = view.width * margin
  const my = view.height * margin
  return {
    left: (view.scrollLeft - ox - mx) / zoom,
    top: (view.scrollTop - my) / zoom,
    right: (view.scrollLeft - ox + view.width + mx) / zoom,
    bottom: (view.scrollTop + view.height + my) / zoom,
  }
}

/** Le rectangle (x, y, w, h) touche-t-il la zone visible ? */
export function intersects(r: ViewRect, x: number, y: number, w: number, h: number) {
  return x + w >= r.left && x <= r.right && y + h >= r.top && y <= r.bottom
}

/** part de la fenêtre dont il faut se déplacer pour recalculer ce qui est visible (moins que la marge de `visibleRect`) */
const VIEW_STEP = 0.2

/** temps sans zoomer (ms) après lequel le geste est fini : la zone défile de nouveau normalement */
const ZOOM_END = 250

/** distance (px) au-delà de laquelle un appui devient un déplacement (et non un clic) */
const DRAG_THRESHOLD = 6

interface Options {
  /** zoom minimal (par défaut 25 %) : plus bas pour voir tout un grand arbre */
  minZoom?: number
  /** zoom de départ, et de retour (Ctrl + 0) : suit la taille choisie dans les réglages */
  baseZoom?: number
}

/**
 * Zoom et déplacement d'une zone défilante qui contient un dessin agrandi par `transform: scale(zoom)`
 * (origine en haut à gauche, centré horizontalement quand il est plus étroit que la zone, comme l'arbre).
 *
 * - Ctrl + molette (ou pincement du pavé tactile) : zoom autour de la souris ;
 * - sur écran tactile, pincer / écarter deux doigts : zoom autour des doigts, qui déplacent aussi le dessin ;
 * - Ctrl + « + », Ctrl + « - », Ctrl + 0 au clavier ;
 * - glisser (souris ou doigt), même en partant d'une carte : déplacement. Un simple appui reste un clic.
 *   Brancher `panHandlers` sur la zone (qui doit avoir `touch-action: none`).
 *
 * `contentWidth` : largeur du dessin à l'échelle 1 (undefined tant que la zone n'est pas affichée).
 * `view` : position et taille de la zone, à un cinquième de fenêtre près (pour n'afficher que ce qui est visible).
 */
export function useZoomPan(scroller: RefObject<HTMLElement | null>, contentWidth: number | undefined, options: Options = {}) {
  const minZoom = options.minZoom ?? MIN_ZOOM
  const baseZoom = options.baseZoom ?? 1
  const maxZoom = MAX_ZOOM * Math.max(1, baseZoom)
  const [zoom, setZoom] = useState(baseZoom)
  const zoomRef = useRef(baseZoom)
  const anchor = useRef<{ cx: number; cy: number; mx: number; my: number } | null>(null)
  const [view, setView] = useState({ scrollLeft: 0, scrollTop: 0, width: 0, height: 0 })

  const applyAnchor = (el: HTMLElement, z: number) => {
    const a = anchor.current
    if (!a || contentWidth === undefined) return
    anchor.current = null
    el.scrollLeft = a.cx * z + offsetX(el.clientWidth, contentWidth * z) - a.mx
    el.scrollTop = a.cy * z - a.my
  }

  // après un zoom, garde sous la souris (ou au centre, ou entre les doigts) le même point du dessin
  useLayoutEffect(() => {
    const el = scroller.current
    if (el) applyAnchor(el, zoom)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, contentWidth, scroller])

  const settling = useRef(0)
  const lastZoom = useRef(0)
  /**
   * Le temps d'un zoom, la zone ne défile plus à la molette : WebKitGTK (application Linux) redessine alors seulement ce
   * qui se voit, et non une large bande autour, à chaque pas. On ne touche à rien pour un zoom isolé (bouton, ouverture
   * de l'écran), si les barres de défilement prennent de la place (la zone changerait de taille), ni sur téléphone, où ce
   * n'est pas mesuré.
   */
  const lighten = (el: HTMLElement) => {
    const now = performance.now()
    const alone = now - lastZoom.current > 2 * ZOOM_END
    lastZoom.current = now
    if (alone) return
    if (isMobile || (!settling.current && (el.offsetWidth !== el.clientWidth || el.offsetHeight !== el.clientHeight))) return
    clearTimeout(settling.current)
    el.style.overflow = 'hidden'
    settling.current = window.setTimeout(() => {
      settling.current = 0
      el.style.overflow = ''
    }, ZOOM_END)
  }
  useEffect(() => () => clearTimeout(settling.current), [])

  /** Point du dessin (à l'échelle 1) sous le point (mx, my) de la zone visible. */
  const pointAt = (el: HTMLElement, mx: number, my: number) => {
    const z = zoomRef.current
    return {
      cx: (el.scrollLeft + mx - offsetX(el.clientWidth, (contentWidth ?? 0) * z)) / z,
      cy: (el.scrollTop + my) / z,
    }
  }

  /**
   * Met le zoom à `next` en plaçant le point (cx, cy) du dessin sous le point (mx, my) de la zone.
   * Si le zoom ne change pas (déjà au minimum ou au maximum), déplace seulement.
   */
  const show = (next: number, cx: number, cy: number, mx: number, my: number) => {
    const el = scroller.current
    if (!el || contentWidth === undefined) return
    const target = clampZoom(next, minZoom, maxZoom)
    anchor.current = { cx, cy, mx, my }
    if (target === zoomRef.current) applyAnchor(el, target)
    else {
      lighten(el)
      zoomRef.current = target
      setZoom(target)
    }
  }

  /** Change le zoom en gardant fixe le point (mx, my) de la zone visible (le centre par défaut). */
  const zoomAt = (next: number, mx?: number, my?: number) => {
    const el = scroller.current
    if (!el || contentWidth === undefined) return
    if (clampZoom(next, minZoom, maxZoom) === zoomRef.current) return
    mx ??= el.clientWidth / 2
    my ??= el.clientHeight / 2
    const { cx, cy } = pointAt(el, mx, my)
    show(next, cx, cy, mx, my)
  }

  /** Met le zoom à `next` et place le point (cx, cy) du dessin au milieu de la zone. */
  const zoomTo = (next: number, cx: number, cy: number) => {
    const el = scroller.current
    if (el) show(next, cx, cy, el.clientWidth / 2, el.clientHeight / 2)
  }

  /** Revient au zoom de départ sans ancrage (à combiner avec un recentrage). */
  const resetZoom = () => {
    zoomRef.current = baseZoom
    setZoom(baseZoom)
  }

  const zoomAtRef = useRef(zoomAt)
  zoomAtRef.current = zoomAt
  const mounted = contentWidth !== undefined

  // écouteur natif « non passif » pour empêcher le zoom de toute la fenêtre
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1
      zoomAtRef.current(zoomRef.current * Math.exp((-e.deltaY * unit) / 500), e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [mounted, scroller])

  // position et taille de la zone, regroupées par image pour ne pas redessiner à chaque événement
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    let frame = 0
    // un petit déplacement ne change rien : `visibleRect` dessine déjà une demi-fenêtre de plus de chaque côté
    const near = (a: number, b: number, size: number) => Math.abs(a - b) <= size * VIEW_STEP
    const read = () => {
      frame = 0
      setView((v) =>
        v.width === el.clientWidth && v.height === el.clientHeight && near(v.scrollLeft, el.scrollLeft, v.width) && near(v.scrollTop, el.scrollTop, v.height)
          ? v
          : { scrollLeft: el.scrollLeft, scrollTop: el.scrollTop, width: el.clientWidth, height: el.clientHeight },
      )
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(read)
    }
    read()
    el.addEventListener('scroll', schedule, { passive: true })
    const ro = new ResizeObserver(schedule)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', schedule)
      ro.disconnect()
      if (frame) cancelAnimationFrame(frame)
    }
  }, [mounted, scroller])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      if (e.key === '+' || e.key === '=') zoomAtRef.current(zoomRef.current * 1.2)
      else if (e.key === '-') zoomAtRef.current(zoomRef.current / 1.2)
      else if (e.key === '0') zoomAtRef.current(baseZoom)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [baseZoom])

  // ---------- glisser et pincer ----------
  // points d'appui en cours (souris ou doigts), en coordonnées de la zone
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const drag = useRef<{ x: number; y: number; left: number; top: number; moving: boolean } | null>(null)
  const pinch = useRef<{ dist: number; zoom: number; cx: number; cy: number } | null>(null)
  /** un déplacement ou un pincement vient d'avoir lieu : le clic qui suit est ignoré */
  const moved = useRef(false)

  const local = (e: React.PointerEvent) => {
    const r = scroller.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const twoFingers = () => {
    const [a, b] = [...pointers.current.values()]
    return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
  }
  const startPinch = () => {
    const el = scroller.current!
    const { mx, my, dist } = twoFingers()
    pinch.current = { dist, zoom: zoomRef.current, ...pointAt(el, mx, my) }
    drag.current = null
    moved.current = true
  }
  const release = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size >= 2) startPinch()
    else {
      pinch.current = null
      // le doigt restant continue de déplacer le dessin
      const rest = [...pointers.current.values()][0]
      const el = scroller.current
      drag.current = rest && el ? { x: rest.x, y: rest.y, left: el.scrollLeft, top: el.scrollTop, moving: true } : null
    }
  }

  const panHandlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      if ((e.target as HTMLElement).closest('input, select, textarea')) return
      const el = scroller.current!
      const p = local(e)
      // un appui « principal » ouvre un nouveau geste : oublie un relâchement manqué hors de la zone
      if (e.isPrimary) pointers.current.clear()
      pointers.current.set(e.pointerId, p)
      if (pointers.current.size === 1) {
        moved.current = false
        drag.current = { x: p.x, y: p.y, left: el.scrollLeft, top: el.scrollTop, moving: false }
      } else if (pointers.current.size === 2) {
        // deux doigts : on suit les deux, même s'ils sortent de la zone
        for (const id of pointers.current.keys()) {
          try {
            el.setPointerCapture(id)
          } catch {
            // le point d'appui a déjà disparu
          }
        }
        startPinch()
      }
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!pointers.current.has(e.pointerId)) return
      const el = scroller.current!
      const p = local(e)
      pointers.current.set(e.pointerId, p)
      const pi = pinch.current
      if (pi && pointers.current.size >= 2) {
        const { mx, my, dist } = twoFingers()
        show(pi.zoom * (dist / pi.dist), pi.cx, pi.cy, mx, my)
        return
      }
      const d = drag.current
      if (!d) return
      if (!d.moving) {
        if (Math.hypot(p.x - d.x, p.y - d.y) < DRAG_THRESHOLD) return
        d.moving = true
        moved.current = true
        // capturé seulement maintenant : un simple appui garde son clic sur la carte touchée
        el.setPointerCapture(e.pointerId)
      }
      el.scrollLeft = d.left - (p.x - d.x)
      el.scrollTop = d.top - (p.y - d.y)
    },
    onPointerUp: release,
    onPointerCancel: release,
    // après un glisser ou un pincement, le relâchement ne doit pas ouvrir la carte sous le doigt
    onClickCapture: (e: React.MouseEvent) => {
      if (!moved.current) return
      moved.current = false
      e.preventDefault()
      e.stopPropagation()
    },
  }

  return { zoom, zoomRef, zoomAt, zoomTo, show, resetZoom, panHandlers, view, minZoom }
}
