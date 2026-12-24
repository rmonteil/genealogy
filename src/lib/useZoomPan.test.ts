import { describe, expect, it } from 'vitest'
import { clampZoom, intersects, visibleRect } from './useZoomPan'

describe('zone visible', () => {
  it('convertit la zone défilée en coordonnées du dessin', () => {
    const r = visibleRect({ scrollLeft: 1000, scrollTop: 500, width: 800, height: 600 }, 0.5, 10000, 0)
    expect(r).toEqual({ left: 2000, top: 1000, right: 3600, bottom: 2200 })
  })
  it('tient compte du centrage quand le dessin est plus étroit que la zone', () => {
    const r = visibleRect({ scrollLeft: 0, scrollTop: 0, width: 1000, height: 600 }, 1, 600, 0)
    expect(r.left).toBe(-200)
    expect(r.right).toBe(800)
  })
  it('ajoute une marge autour de la zone', () => {
    const r = visibleRect({ scrollLeft: 0, scrollTop: 0, width: 100, height: 100 }, 1, 1000, 0.5)
    expect(r).toEqual({ left: -50, top: -50, right: 150, bottom: 150 })
  })
  it('détecte les cartes qui touchent la zone', () => {
    const r = { left: 0, top: 0, right: 100, bottom: 100 }
    expect(intersects(r, 90, 90, 50, 50)).toBe(true)
    expect(intersects(r, 101, 0, 50, 50)).toBe(false)
    expect(intersects(r, -60, 0, 50, 50)).toBe(false)
  })
  it('borne le zoom sans l’arrondir trop grossièrement', () => {
    expect(clampZoom(0.0347, 0.03)).toBe(0.0347)
    expect(clampZoom(0.01, 0.03)).toBe(0.03)
    expect(clampZoom(5)).toBe(2)
  })
})
