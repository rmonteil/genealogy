import { useCallback, useEffect, useLayoutEffect, useMemo } from 'react'
import { useLocation, useNavigate, useNavigationType, type Location } from 'react-router-dom'
import { isDesktop } from './api'
import type { FamilyIndex } from './family'

/** Y a-t-il un écran précédent dans l'application ? (numéro tenu par react-router dans l'historique de la page) */
const canGoBack = () => ((history.state as { idx?: number } | null)?.idx ?? 0) > 0

/** Retour à l'écran d'où l'on vient ; `fallback` si l'application s'est ouverte directement ici. */
export function useGoBack(fallback: string): () => void {
  const navigate = useNavigate()
  return useCallback(() => {
    if (canGoBack()) navigate(-1)
    else navigate(fallback)
  }, [navigate, fallback])
}

/**
 * Comportement d'un navigateur, que la fenêtre de l'application n'a pas : Alt + flèches et boutons « précédent »
 * et « suivant » de la souris, page en haut quand on ouvre un écran, à sa place quand on y revient.
 */
export function useBrowserNavigation() {
  const location = useLocation()
  const type = useNavigationType()

  useEffect(() => {
    if (!isDesktop) return
    const move = (e: Event, delta: number) => {
      e.preventDefault()
      // une fenêtre est ouverte : la fermer d'abord, pour ne pas perdre une saisie
      if (!document.querySelector('dialog[open]')) history.go(delta)
    }
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key === 'ArrowLeft') move(e, -1)
      else if (e.key === 'ArrowRight') move(e, 1)
    }
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3) move(e, -1)
      else if (e.button === 4) move(e, 1)
    }
    addEventListener('keydown', onKey)
    addEventListener('mouseup', onMouse)
    return () => {
      removeEventListener('keydown', onKey)
      removeEventListener('mouseup', onMouse)
    }
  }, [])

  const { key, pathname } = location
  useLayoutEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
    scrollTo(0, type === 'POP' ? (places.get(key) ?? 0) : 0)
    const keep = () => places.set(key, scrollY)
    addEventListener('scroll', keep, { passive: true })
    return () => removeEventListener('scroll', keep)
    // `key` seule ne suffit pas à changer d'écran : les filtres d'un même écran gardent leur place
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])
}
/** défilement de chaque écran visité */
const places = new Map<string, number>()

/** Personnes mises au centre l'une après l'autre (la plus récente en dernier), gardées dans l'historique de la page. */
interface TrailState {
  trail?: string[]
}

const trailOf = (location: Location) => (location.state as TrailState | null)?.trail ?? []

/** État d'une étape de plus vers `id`, qui garde le chemin parcouru. */
export function trailTo(location: Location, focusId: string | undefined, id: string): TrailState {
  const trail = trailOf(location)
  return { trail: focusId && focusId !== id ? [...trail, focusId] : trail }
}

/** Pour mettre `id` au centre à la place de `focusId` : l'état de la nouvelle étape, ou revenir en arrière. */
export function trailStep(location: Location, focusId: string | undefined, id: string): TrailState | 'back' {
  // retour sur la personne d'avant : on revient en arrière plutôt que d'allonger le chemin
  if (trailOf(location).at(-1) === id) return 'back'
  return trailTo(location, focusId, id)
}

/**
 * Personnes vues avant celle du centre, dans l'arbre et les lignées. Chaque personne choisie est une étape de
 * l'historique : le bouton « Revenir à… », Alt + ← et le bouton retour du téléphone font la même chose.
 */
export function useTrail(index: FamilyIndex, focusId: string | undefined) {
  const location = useLocation()
  const navigate = useNavigate()
  const trail = trailOf(location)
  /** Va à `to` (adresse ou recherche) en se souvenant de la personne quittée. */
  const visit = (id: string, search: string) => {
    if (id === focusId) return
    const step = trailStep(location, focusId, id)
    if (step === 'back') navigate(-1)
    else navigate({ search }, { state: step })
  }
  const steps = useMemo(
    () =>
      trail
        .map((id, i) => ({ id, back: trail.length - i }))
        .reverse()
        // une personne supprimée depuis, ou déjà dans la liste, n'est pas proposée
        .filter((s, i, all) => s.id !== focusId && index.byId.has(s.id) && all.findIndex((o) => o.id === s.id) === i),
    [trail, index, focusId],
  )
  return { steps, visit, goBack: (n: number) => navigate(-n), state: location.state as TrailState | null }
}
