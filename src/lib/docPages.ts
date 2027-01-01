import type { DocumentRow } from './types'

const PAGE = /^(.*)\(page (\d+) sur (\d+)\)\s*$/i

/**
 * Les pages d'un même acte, rangées : plusieurs documents au même titre, à « (page 2 sur 3) » près. Vide si le
 * document est seul, ou si deux documents se disent la même page (on ne saurait pas laquelle montrer).
 */
export function pagesOf(doc: DocumentRow, documents: readonly DocumentRow[]): DocumentRow[] {
  const mine = PAGE.exec(doc.title)
  if (!mine) return []
  const found = new Map<number, DocumentRow>()
  for (const d of documents) {
    const m = PAGE.exec(d.title)
    if (!m || m[1].trim() !== mine[1].trim() || m[3] !== mine[3]) continue
    if (found.has(Number(m[2]))) return []
    found.set(Number(m[2]), d)
  }
  return found.size > 1 ? [...found].sort(([a], [b]) => a - b).map(([, d]) => d) : []
}

/** « Page 2 sur 3 », comme dans le titre, même s'il manque une page. */
export function pageLabel(doc: DocumentRow): string {
  const m = PAGE.exec(doc.title)
  return m ? `Page ${m[2]} sur ${m[3]}` : ''
}
