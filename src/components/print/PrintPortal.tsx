import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'
import '../../styles/print.css'

/**
 * Le document à imprimer, rendu hors de l'application : à l'impression, seul ce bloc
 * apparaît (voir src/styles/print.css), sur fond blanc, quelle que soit l'apparence choisie.
 */
export default function PrintPortal({ children }: { children: ReactNode }) {
  return createPortal(<div className="print-portal">{children}</div>, document.body)
}
