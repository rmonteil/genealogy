/**
 * Recherches avec l'IA (src-tauri/src/research.rs, docs/RECHERCHE-IA.md) : ce que l'écran en montre, et ce
 * qu'on peut en garder. Rien n'entre dans l'arbre sans l'aperçu habituel.
 */
import { invoke } from '@tauri-apps/api/core'
import type { Op, RowChange } from './changes'
import { fullName, orderedParents, yearOf, type FamilyIndex } from './family'
import type { Person, PersonInput, Sex, TreeData } from './types'

export type ResearchGoal = 'parents' | 'conjoint' | 'vie'
export type ResearchDepth = 'rapide' | 'approfondie'
export type RunStatus = 'en-cours' | 'terminee' | 'arretee' | 'interrompue' | 'erreur'
/** L'IA a-t-elle vraiment lu cette adresse ? */
export type AddressCheck = 'ouverte' | 'apercue' | 'inconnue'

export interface ResearchStep {
  kind: 'cherche' | 'ouvre' | 'enqueteur' | 'insee'
  text: string
  /** enquêteur qui la fait ; vide : la recherche elle-même */
  agent: string
  /** null : en cours */
  ok: boolean | null
}

export interface WebSource {
  title: string
  url: string
  kind: 'acte' | 'releve' | 'arbre' | 'livre' | 'autre'
  extract: string
  check: AddressCheck
}

export interface FoundPerson {
  relation: 'pere' | 'mere' | 'conjoint'
  first_names: string
  last_name: string
  sex: Sex
  birth_date: string
  birth_place: string
  death_date: string
  death_place: string
  why: string
  doubts: string
  sources: WebSource[]
}

export type FactField = 'birth_date' | 'birth_place' | 'death_date' | 'death_place' | 'occupation'
export interface FoundFact {
  field: FactField
  value: string
  why: string
  sources: WebSource[]
}

export interface Findings {
  summary: string
  persons: FoundPerson[]
  facts: FoundFact[]
  to_open: Array<{ title: string; url: string; why: string; check: AddressCheck }>
  dead_ends: string[]
  living_hidden: number
}

export interface ResearchRun {
  id: string
  tree_id: string
  person_id: string
  engine: string
  goal: ResearchGoal
  depth: ResearchDepth
  title: string
  sent: string
  status: RunStatus
  error: string
  steps: ResearchStep[]
  findings: Findings | null
  usage: { searches: number; pages: number; tokens: number; plan_used: number | null; plan_window: string; plan_resets: number | null }
  kept: string[]
  created_at: string
  ended_at: string
}

export interface Dossier {
  title: string
  text: string
  living_hidden: number
  insee: boolean
}

/** Recherches en même temps (research::MAX_RUNNING). */
export const MAX_RUNNING = 3

async function call<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args)
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : (e as Error)?.message ?? String(e))
  }
}

export const previewResearch = (treeId: string, personId: string, goal: ResearchGoal): Promise<Dossier> =>
  call('preview_research', { tree_id: treeId, person_id: personId, goal })

/** `sent` : le texte montré à la personne ; s'il a changé depuis, rien ne part. */
export const startResearch = (treeId: string, personId: string, goal: ResearchGoal, depth: ResearchDepth, sent: string, extra: string): Promise<ResearchRun> =>
  call('start_research', { tree_id: treeId, person_id: personId, goal, depth, sent, extra })

export const stopResearch = (id: string): Promise<void> => call('stop_research', { id })
export const listResearch = (treeId: string): Promise<ResearchRun[]> => call('list_research', { tree_id: treeId })
export const deleteResearch = (id: string): Promise<void> => call('delete_research', { id })
export const previewKeepPerson = (id: string, index: number): Promise<RowChange[]> => call('preview_keep_research_person', { id, index })
export const keepPerson = (id: string, index: number): Promise<void> => call('keep_research_person', { id, index })
export const markKept = (id: string, key: string): Promise<ResearchRun> => call('mark_research_kept', { id, key })

// ---------------------------------------------------------------------
// Qui chercher ?
// ---------------------------------------------------------------------

/** Peut-être en vie : même règle que le cœur Rust (site::is_probably_living), qui a le dernier mot. */
export function maybeLiving(p: Person, index: FamilyIndex, thisYear = new Date().getFullYear()): boolean {
  if (p.is_deceased || p.death_date.trim()) return false
  const born = yearOf(p.birth_date)
  if (born) return thisYear - born < 100
  return !(index.childrenOf.get(p.id) ?? []).some((id) => {
    const y = yearOf(index.byId.get(id)?.birth_date ?? '')
    return y !== null && thisYear - y >= 85
  })
}

/** Ancêtres décédés à qui il manque un parent, les plus proches d'abord : là où une recherche fait remonter l'arbre. */
export function suggestions(data: TreeData, index: FamilyIndex, runs: Pick<ResearchRun, 'person_id' | 'goal'>[], limit = 6): Person[] {
  const start = (data.tree.root_person_id && index.byId.get(data.tree.root_person_id)?.id) || data.persons[0]?.id
  if (!start) return []
  const done = new Set(runs.filter((r) => r.goal === 'parents').map((r) => r.person_id))
  const seen = new Set([start])
  const out: Person[] = []
  let generation = [start]
  while (generation.length && out.length < limit) {
    const next: string[] = []
    for (const id of generation) {
      const p = index.byId.get(id)!
      const parents = orderedParents(index, id)
      if (parents.includes(null) && !done.has(id) && (p.birth_name || p.last_name).trim() && !maybeLiving(p, index)) out.push(p)
      for (const parent of parents) {
        if (!parent || seen.has(parent)) continue
        seen.add(parent)
        next.push(parent)
      }
    }
    generation = next
  }
  return out.slice(0, limit)
}

// ---------------------------------------------------------------------
// Ce qu'on montre
// ---------------------------------------------------------------------

export const STATUS_LABELS: Record<RunStatus, string> = {
  'en-cours': 'En cours',
  terminee: 'Terminée',
  arretee: 'Arrêtée',
  interrompue: 'Interrompue : l’application a été fermée',
  erreur: 'N’a pas abouti',
}

export const CHECK_LABELS: Record<AddressCheck, string> = {
  ouverte: 'Page ouverte par l’IA',
  apercue: 'Vue dans des résultats de recherche, pas ouverte',
  inconnue: 'Adresse que l’IA n’a pas ouverte : elle peut être fausse',
}

export const KIND_LABELS: Record<WebSource['kind'], string> = {
  acte: 'Page d’un acte',
  releve: 'Relevé',
  arbre: 'Arbre ou témoignage',
  livre: 'Livre ou journal',
  autre: 'Page web',
}

export const FACT_LABELS: Record<FactField, string> = {
  birth_date: 'Date de naissance',
  birth_place: 'Lieu de naissance',
  death_date: 'Date du décès',
  death_place: 'Lieu du décès',
  occupation: 'Métier',
}

/** « 12 recherches, 1 page ouverte, 120 000 jetons » */
export function usageText(u: ResearchRun['usage']): string {
  const n = (count: number, one: string, many: string) => count > 0 && `${count.toLocaleString('fr-FR')} ${count > 1 ? many : one}`
  return [
    n(u.searches, 'recherche', 'recherches'),
    n(u.pages, 'page ouverte', 'pages ouvertes'),
    // arrondi : c'est un ordre de grandeur
    u.tokens > 0 && n(Math.max(1000, Math.round(u.tokens / 1000) * 1000), 'jeton', 'jetons'),
  ]
    .filter(Boolean)
    .join(', ')
}

/** « 94 % de la limite de la semaine utilisés, remise à zéro vendredi à 07:00 », ou rien si ce n'est plus vrai. */
export function planText(u: ResearchRun['usage'], now = Date.now()): string {
  if (u.plan_used === null || !u.plan_resets || u.plan_resets * 1000 <= now) return ''
  const limit = u.plan_window === 'five_hour' ? 'de la limite des 5 heures' : u.plan_window.startsWith('seven_day') ? 'de la limite de la semaine' : 'de votre limite'
  const when = new Date(u.plan_resets * 1000).toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' }).replace(/,? (?=\d)/, ' à ')
  return `${Math.round(u.plan_used * 100)} % ${limit} déjà utilisés, remise à zéro ${when}`
}

/** « 3 min », « moins d'une minute » */
export function duration(from: string, to: string | number): string {
  const min = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000)
  return min < 1 ? 'moins d’une minute' : `${min} min`
}

/** Nom de site lisible : « archives.lot.fr ». */
export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function stepText(s: ResearchStep): string {
  switch (s.kind) {
    case 'cherche':
      return `Recherche « ${s.text} »`
    case 'ouvre':
      return `${s.ok === false ? 'Page refusée ou absente' : 'Page'} : ${siteOf(s.text)}`
    case 'insee':
      return s.ok ? 'Fichier des décès de l’INSEE consulté' : 'Le fichier des décès de l’INSEE n’a pas répondu'
    default:
      return `Enquêteur : ${s.text}`
  }
}

/** Ce que chacun fait en ce moment : la dernière étape de la recherche et de chaque enquêteur encore au travail. */
export function currentSteps(steps: ResearchStep[]): Array<{ agent: string; step?: ResearchStep }> {
  const agents = steps.filter((s) => s.kind === 'enqueteur' && s.ok === null)
  if (agents.length) return agents.map((a) => ({ agent: a.text, step: steps.filter((s) => s.agent === a.text).at(-1) }))
  return steps.length ? [{ agent: '', step: steps.at(-1) }] : []
}

// ---------------------------------------------------------------------
// Garder un renseignement
// ---------------------------------------------------------------------

/** Ce que la fiche dit déjà de la même façon n'est pas un renseignement. */
export const newFacts = (f: Findings, p: Person) =>
  f.facts.map((fact, i) => ({ fact, key: `f${i}` })).filter(({ fact }) => String(p[fact.field]).trim().toLowerCase() !== fact.value.trim().toLowerCase())

/** Met un renseignement sur la fiche, avec sa source dans les notes (reprise ensuite par l'écran Sources). */
export function factOps(p: Person, f: FoundFact): Op[] {
  const lines = f.sources.map((s) => {
    const extract = s.extract.replace(/\s+/g, ' ').trim()
    return `Source : ${s.title.trim()} (${KIND_LABELS[s.kind].toLowerCase()}), ${s.url}${s.check === 'inconnue' ? ' (adresse non vérifiée)' : ''}${extract && ` : « ${extract} »`}`
  })
  const before = String(p[f.field]).trim()
  const kept = before && before !== f.value ? ` Avant, la fiche disait : ${before}.` : ''
  const note = [`${FACT_LABELS[f.field]} : ${f.value}. Trouvé par l’IA, à vérifier.${kept}`, ...lines].join('\n')
  const values: Partial<PersonInput> = { [f.field]: f.value, notes: [p.notes.trimEnd(), note].filter(Boolean).join('\n\n') }
  if (f.field === 'death_date' || f.field === 'death_place') values.is_deceased = true
  return [{ op: 'update_person', id: p.id, values }]
}

export const foundName = (p: FoundPerson) => fullName({ first_names: p.first_names, last_name: p.last_name })
