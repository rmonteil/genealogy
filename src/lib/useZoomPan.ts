import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 2

export function clampZoom(z: number, min = MIN_ZOOM, max = MAX_ZOOM) {
  return Math.min(max, Math.max(min, Math.round(z * 100) / 100))
}

/** Décalage horizontal du contenu quand il est plus étroit que la zone (il est alors centré). */
export function offsetX(viewWidth: number, contentWidth: number) {
  return Math.max(0, (viewWidth - contentWidth) / 2)
}

/**
 * Zoom et déplacement d'une zone défilante qui contient un dessin agrandi par `transform: scale(zoom)`
 * (origine en haut à gauche, centré horizontalement quand il est plus étroit que la zone, comme l'arbre).
 *
 * - Ctrl + molette (ou pincement du pavé tactile) : zoom autour de la souris ;
 * - Ctrl + « + », Ctrl + « - », Ctrl + 0 au clavier ;
 * - cliquer-glisser sur le fond (hors boutons) pour se déplacer : brancher `panHandlers` sur la zone.
 *
 * `contentWidth` : largeur du dessin à l'échelle 1 (undefined tant que la zone n'est pas affichée).
 */
export function useZoomPan(scroller: RefObject<HTMLElement | null>, contentWidth: number | undefined) {
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(1)
  const anchor = useRef<{ cx: number; cy: number; mx: number; my: number } | null>(null)

  // après un zoom, garde sous la souris (ou au centre) le même point du dessin
  useLayoutEffect(() => {
    const el = scroller.current
    const a = anchor.current
    if (!el || contentWidth === undefined || !a) return
    anchor.current = null
    el.scrollLeft = a.cx * zoom + offsetX(el.clientWidth, contentWidth * zoom) - a.mx
    el.scrollTop = a.cy * zoom - a.my
  }, [zoom, contentWidth, scroller])

  /** Change le zoom en gardant fixe le point (mx, my) de la zone visible (le centre par défaut). */
  const zoomAt = (next: number, mx?: number, my?: number) => {
    const el = scroller.current
    if (!el || contentWidth === undefined) return
    const z = zoomRef.current
    const target = clampZoom(next)
    if (target === z) return
    mx ??= el.clientWidth / 2
    my ??= el.clientHeight / 2
    anchor.current = {
      cx: (el.scrollLeft + mx - offsetX(el.clientWidth, contentWidth * z)) / z,
      cy: (el.scrollTop + my) / z,
      mx,
      my,
    }
    zoomRef.current = target
    setZoom(target)
  }

  /** Revient à 100 % sans ancrage (à combiner avec un recentrage). */
  const resetZoom = () => {
    zoomRef.current = 1
    setZoom(1)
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
  const panHandlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest('button, a, input, select')) return
      const el = scroller.current!
      drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }
      el.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current
      if (!d) return
      const el = scroller.current!
      el.scrollLeft = d.left - (e.clientX - d.x)
      el.scrollTop = d.top - (e.clientY - d.y)
    },
    onPointerUp: () => {
      drag.current = null
    },
    onPointerCancel: () => {
      drag.current = null
    },
  }

  return { zoom, zoomRef, zoomAt, resetZoom, panHandlers }
}
