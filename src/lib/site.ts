// Site familial en lecture seule : la même interface que l'application, sans le cœur Rust.
// L'application exporte un dossier avec `index.html` (cette interface, en un seul fichier),
// `donnees.js` (`window.ARBRE = {…}`, voir src-tauri/src/site.rs) et les documents.
// Ici, les commandes de lecture répondent à partir de ces données ; toute écriture est refusée.
import type { DocumentReading, Place } from './api'
import { placeKey } from './places'
import type { SourcesData, TreeData } from './types'

/** Ce que les personnes vivantes laissent voir dans le site. */
export type LivingMode = 'nom' | 'anonyme' | 'tout'

/** Contenu de `donnees.js` (format 2). */
export interface SiteBundle {
  format: number
  /** date de création du site (AAAA-MM-JJ) */
  generated_at: string
  living: LivingMode
  tree: TreeData
  sources: SourcesData
  readings: DocumentReading[]
  places: Place[]
  /** personnes vivantes dont les détails ont été retirés */
  private: string[]
}

declare global {
  interface Window {
    ARBRE?: SiteBundle
  }
}

const bundle: SiteBundle | undefined =
  typeof window !== 'undefined' && window.ARBRE && typeof window.ARBRE === 'object' && 'tree' in window.ARBRE ? window.ARBRE : undefined

/** Vrai quand l'interface tourne comme site familial (ouvert dans un navigateur, en lecture seule). */
export const isSite = bundle !== undefined

export function siteBundle(): SiteBundle {
  if (!bundle) throw new Error('Données du site introuvables (donnees.js).')
  return bundle
}

const privateIds = new Set(bundle?.private ?? [])
/** Personne vivante dont le site ne montre que le nom. */
export const isPrivate = (personId: string) => privateIds.has(personId)

/** Adresse d'un document dans le dossier du site. */
export const siteFileUrl = (storagePath: string) => `documents/${storagePath.split('/').map(encodeURIComponent).join('/')}`


/** Réponse aux commandes de l'application, à partir des données du site. */
export async function siteCall<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const b = siteBundle()
  const answer = (v: unknown) => v as T
  switch (cmd) {
    case 'list_trees':
      return answer([{ ...b.tree.tree, person_count: b.tree.persons.length }])
    case 'load_tree':
      return answer(b.tree)
    case 'load_sources':
      return answer(b.sources)
    case 'list_document_readings':
      return answer(
        b.readings
          .filter((r) => r.document_id === args.document_id)
          .sort((x, y) => y.created_at.localeCompare(x.created_at)),
      )
    case 'list_places': {
      // lieux placés au moment de l'export ; les autres restent « introuvables » (pas de recherche depuis le site)
      const known = new Map(b.places.map((p) => [placeKey(p.name), p]))
      return answer(
        ((args.names as string[]) ?? []).map(
          (name): Place => ({
            status: 'introuvable',
            lat: null,
            lon: null,
            label: '',
            precision: '',
            method: 0,
            ...known.get(placeKey(name)),
            name,
          }),
        ),
      )
    }
    case 'load_workspace':
      return answer({ finds: [], hypotheses: [], candidates: [], dismissals: [] })
    case 'claude_status':
      return answer(null)
    default:
      throw new Error('Ce site est en lecture seule : les modifications se font dans l’application « Arbre de famille ».')
  }
}
