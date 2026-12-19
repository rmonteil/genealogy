import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { loadTree, signedUrls } from './api'
import { buildIndex, type FamilyIndex } from './family'
import type { DocumentRow, TreeData } from './types'

interface TreeCtx {
  data: TreeData
  index: FamilyIndex
  canEdit: boolean
  reload: () => Promise<void>
  /** photo de profil d'une personne (document) */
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
    return {
      data,
      index,
      canEdit: data.role !== 'viewer',
      reload,
      photoOf: (id) => {
        const p = index.byId.get(id)
        return p?.photo_document_id ? docById.get(p.photo_document_id) : undefined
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

/** Charge des URLs signées pour une liste de chemins du stockage. */
export function useSignedUrls(paths: string[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const key = paths.join('|')
  useEffect(() => {
    let cancelled = false
    const list = key ? key.split('|') : []
    if (!list.length) return
    signedUrls(list)
      .then((u) => !cancelled && setUrls(u))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [key])
  return urls
}
