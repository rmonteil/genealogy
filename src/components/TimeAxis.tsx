import { useEffect, useRef, type RefObject } from 'react'

export interface TimeMark {
  year: number
  /** hauteur dans le dessin, zoom compris */
  y: number
}

/** Colonne des années à gauche de l'arbre : elle suit le défilement vertical et reste visible sur les côtés. */
export default function TimeAxis({ marks, scroller }: { marks: TimeMark[]; scroller: RefObject<HTMLElement | null> }) {
  const inner = useRef<HTMLDivElement>(null)
  // useEffect, pas useLayoutEffect : au premier affichage, la zone qui défile vient après l'axe et n'existe pas encore
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const follow = () => {
      if (inner.current) inner.current.style.transform = `translateY(${-el.scrollTop}px)`
    }
    follow()
    el.addEventListener('scroll', follow, { passive: true })
    return () => el.removeEventListener('scroll', follow)
  }, [marks, scroller])
  return (
    <div className="time-axis" aria-hidden>
      <div ref={inner}>
        {marks.map((m) => (
          <span key={m.year} className={m.year % 100 === 0 ? 'is-century' : ''} style={{ top: m.y }}>
            {m.year}
          </span>
        ))}
      </div>
    </div>
  )
}

/** Lignes horizontales derrière les cartes, une par année écrite sur l'axe. */
export function TimeLines({ marks }: { marks: TimeMark[] }) {
  return (
    <div className="time-lines" aria-hidden>
      {marks.map((m) => (
        <span key={m.year} className={m.year % 100 === 0 ? 'is-century' : ''} style={{ top: m.y }} />
      ))}
    </div>
  )
}
