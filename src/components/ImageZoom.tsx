import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useZoomPan } from '../lib/useZoomPan'
import Icon from './Icon'
import Modal from './Modal'

/** Une photo ou un acte en grand : zoom (pincer, Ctrl + molette, boutons) et déplacement, pour lire les écritures anciennes. */
export default function ImageZoom({ src, title, onClose }: { src: string; title: string; onClose: () => void }) {
  const scroller = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const { zoom, zoomAt, panHandlers } = useZoomPan(scroller, size?.width, { minZoom: 0.05 })

  /** toute la largeur au départ : une page d'acte se lit de haut en bas */
  const fitWidth = useCallback(() => {
    const el = scroller.current
    if (!el || !size) return
    zoomAt(Math.min(2, el.clientWidth / size.width))
    el.scrollTo({ top: 0, left: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size])
  useLayoutEffect(fitWidth, [fitWidth])

  return (
    <Modal title={title} onClose={onClose} full>
      <div className="image-zoom-tools">
        <button className="tonal" onClick={() => zoomAt(zoom / 1.4)}>
          <Icon name="zoom-out" />
          Réduire
        </button>
        <button className="tonal" onClick={() => zoomAt(zoom * 1.4)}>
          <Icon name="zoom-in" />
          Agrandir
        </button>
        <button className="icon-button" onClick={fitWidth} aria-label="Toute la largeur" title="Toute la largeur">
          <Icon name="fit-screen" />
        </button>
      </div>
      <div className="tree-canvas image-zoom" ref={scroller} tabIndex={0} aria-label="Image, à déplacer avec le doigt, la souris ou les flèches" role="region" {...panHandlers}>
        <div style={size ? { width: size.width * zoom, height: size.height * zoom, minWidth: '100%', position: 'relative' } : undefined}>
          <img
            src={src}
            alt={title}
            draggable={false}
            onLoad={(e) => setSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
            style={size ? { width: size.width * zoom, height: size.height * zoom, left: `max(0px, calc(50% - ${(size.width * zoom) / 2}px))` } : { visibility: 'hidden' }}
          />
        </div>
      </div>
    </Modal>
  )
}
