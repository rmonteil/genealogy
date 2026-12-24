import { listen } from '@tauri-apps/api/event'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUi } from '../components/ui'
import { isDesktop, isMobile } from './api'
import { listResearch, type ResearchRun } from './research'
import { useTree } from './TreeContext'

/** L'IA est un programme de l'ordinateur : rien de tout cela sur téléphone ni dans le site familial. */
export const researchAvailable = isDesktop && !isMobile

interface ResearchCtx {
  runs: ResearchRun[]
  running: number
  /** ajoute ou remplace une recherche sans attendre la relecture */
  put: (run: ResearchRun) => void
  reload: () => Promise<void>
}

const Ctx = createContext<ResearchCtx>({ runs: [], running: 0, put: () => {}, reload: async () => {} })
export const useResearch = () => useContext(Ctx)

/** Suit les recherches de l'arbre où que l'on soit dans l'application, et prévient quand l'une se termine. */
export function ResearchProvider({ children }: { children: ReactNode }) {
  const { data } = useTree()
  const { snackbar } = useUi()
  const navigate = useNavigate()
  const treeId = data.tree.id
  const [runs, setRuns] = useState<ResearchRun[]>([])
  /** recherches finies : une étape arrivée en retard ne les relance pas à l'écran */
  const ended = useRef(new Set<string>())

  const put = useCallback((run: ResearchRun) => {
    if (run.status !== 'en-cours') ended.current.add(run.id)
    else if (ended.current.has(run.id)) return
    setRuns((list) => (list.some((r) => r.id === run.id) ? list.map((r) => (r.id === run.id ? run : r)) : [run, ...list]))
  }, [])

  const reload = useCallback(async () => {
    if (!researchAvailable) return
    try {
      setRuns(await listResearch(treeId))
    } catch {
      setRuns([])
    }
  }, [treeId])

  const tell = useRef<(run: ResearchRun) => void>(() => {})
  useEffect(() => {
    tell.current = (run) => {
      const text = run.status === 'terminee' ? `Recherche terminée : ${run.title}` : run.status === 'erreur' ? `La recherche n’a pas abouti : ${run.title}` : ''
      if (text) snackbar(text, { label: 'Voir', run: () => navigate(`/arbre/${treeId}/recherches?onglet=ia`) })
    }
  })

  useEffect(() => {
    if (!researchAvailable) return
    void reload()
    const stop = listen<ResearchRun>('recherche-ia', ({ payload }) => {
      if (payload.tree_id !== treeId) return
      put(payload)
      tell.current(payload)
    })
    return () => void stop.then((f) => f())
  }, [treeId, reload, put])

  const value = useMemo(() => ({ runs, running: runs.filter((r) => r.status === 'en-cours').length, put, reload }), [runs, put, reload])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
