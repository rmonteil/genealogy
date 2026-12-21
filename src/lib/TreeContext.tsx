import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { documentUrl, isSite, loadTree } from './api'
import { buildIndex, type FamilyIndex } from './family'
import type { DocumentRow, TreeData } from './types'

interface TreeCtx {
  data: TreeData
  index: FamilyIndex
  canEdit: boolean
  reload: () => Promise<void>
  /** photo de profil d'une personne : celle choisie, sinon son premier portrait (photo où elle est seule) */
  photoOf: (personId: string) => DocumentRow | undefined
  documentsOf: (personId: string) => DocumentRow[]
}

const Ctx = createContext<TreeCtx | null>(null)

export function TreeProvider({ treeId, children }: { treeId: string; children: ReactNode }) {
  const [data, setData] = useState<TreeData | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setData(await loadTree(treeId))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [treeId])

  useEffect(() => {
    setData(null)
    void reload()
  }, [reload])

  const value = useMemo<TreeCtx | null>(() => {
    if (!data) return null
    const index = buildIndex(data)
    const docById = new Map(data.documents.map((d) => [d.id, d]))
    const docsByPerson = new Map<string, DocumentRow[]>()
    for (const dp of data.documentPersons) {
      const d = docById.get(dp.document_id)
      if (!d) continue
      docsByPerson.set(dp.person_id, [...(docsByPerson.get(dp.person_id) ?? []), d])
    }
    // sans photo de profil choisie : la première photo où la personne apparaît seule
    const peopleOnDoc = new Map<string, number>()
    for (const dp of data.documentPersons) peopleOnDoc.set(dp.document_id, (peopleOnDoc.get(dp.document_id) ?? 0) + 1)
    const portraitOf = new Map<string, DocumentRow>()
    for (const [personId, docs] of docsByPerson) {
      const portrait = docs.find((d) => d.kind === 'photo' && d.mime_type.startsWith('image/') && peopleOnDoc.get(d.id) === 1)
      if (portrait) portraitOf.set(personId, portrait)
    }
    return {
      data,
      index,
      // site familial : lecture seule
      canEdit: !isSite,
      reload,
      photoOf: (id) => {
        const p = index.byId.get(id)
        const chosen = p?.photo_document_id ? docById.get(p.photo_document_id) : undefined
        return chosen ?? portraitOf.get(id)
      },
      documentsOf: (id) => docsByPerson.get(id) ?? [],
    }
  }, [data, reload])

  if (error) return <div className="page"><p className="error-text">Impossible de charger l’arbre : {error}</p></div>
  if (!value) return <div className="page loading">Chargement de l’arbre…</div>
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useTree(): TreeCtx {
  const v = useContext(Ctx)
  if (!v) throw new Error('useTree hors de TreeProvider')
  return v
}

/** Adresses locales des fichiers de documents (servis par l'application). */
export function useDocumentUrls(paths: string[]): Record<string, string> {
  const key = paths.join('|')
  return useMemo(() => Object.fromEntries((key ? key.split('|') : []).map((p) => [p, documentUrl(p)])), [key])
}
