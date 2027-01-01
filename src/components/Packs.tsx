import type { ReactNode } from 'react'

/** assez pour remplir un écran, assez peu pour que l'ouverture reste immédiate */
const PACK = 20

interface Props<T> {
  /** toute la liste, y compris ce qu'une recherche ou un filtre écarte : une ligne reste dans le même paquet pendant qu'on tape */
  items: T[]
  shown: (item: T) => boolean
  className: string
  /** hauteur habituelle d'une ligne (rem), pour la barre de défilement tant qu'un paquet n'a pas été affiché */
  height: number
  /** rend une ligne (`<li key=…>`) */
  children: (item: T) => ReactNode
}

/**
 * Longue liste d'une seule colonne, rangée par paquets : le moteur saute d'un coup les paquets hors de l'écran.
 * Sous WebKitGTK (application Linux), lui faire sauter des centaines de lignes une à une ralentit chaque image du défilement.
 */
export default function Packs<T>({ items, shown, className, height, children }: Props<T>) {
  const packs: ReactNode[] = []
  for (let i = 0; i < items.length; i += PACK) {
    const pack = items.slice(i, i + PACK).filter(shown)
    if (!pack.length) continue
    packs.push(
      <ul key={i} className={className} style={{ containIntrinsicHeight: `auto ${pack.length * height}rem` }}>
        {pack.map((item) => children(item))}
      </ul>,
    )
  }
  return <div className={`${className} packs`}>{packs}</div>
}
