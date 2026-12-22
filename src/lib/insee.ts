/**
 * Fichier des décès de l'INSEE (via matchID) : recherche depuis une fiche, puis proposition
 * des changements à apporter. Rien n'est écrit sans l'aperçu validé par la personne.
 */
import { familyName } from './family'
import { parseDate } from './dates'
import type { Person, PersonInput } from './types'

export interface InseeDeath {
  id: string
  first_names: string
  last_name: string
  sex: string
  birth_date: string
  birth_place: string
  death_date: string
  death_place: string
  age: number | null
  url: string
  score: number | null
}

export interface InseeQuery {
  last_name: string
  first_names: string
  sex: string
  birth_year: number | null
  birth_place: string
  fuzzy: boolean
}

/** Inscription au fichier des décès (le jeton reste côté Rust). */
export interface InseeAccount {
  email: string
  /** secondes depuis 1970 */
  expires_at: number
}

/** Erreur du cœur Rust qui demande de s'inscrire (même préfixe que online::NEEDS_ACCOUNT). */
export const NEEDS_ACCOUNT = '[inscription] '

/** Le fichier commence en 1970 : pas la peine de chercher quelqu'un mort avant. */
export const INSEE_FIRST_YEAR = 1970

/** Requête pré-remplie avec ce que la fiche sait déjà. */
export function queryFor(p: Person): InseeQuery {
  return {
    last_name: familyName(p),
    first_names: p.first_names.trim(),
    sex: p.sex === 'M' || p.sex === 'F' ? p.sex : '',
    birth_year: parseDate(p.birth_date).year,
    birth_place: p.birth_place.trim(),
    fuzzy: true,
  }
}

/** Faut-il proposer la recherche ? Oui si la personne a pu mourir depuis 1970. */
export function worthSearching(p: Person, thisYear = new Date().getFullYear()): boolean {
  const death = parseDate(p.death_date).year
  if (death) return death >= INSEE_FIRST_YEAR
  const birth = parseDate(p.birth_date).year
  if (!birth) return true
  // né il y a plus de 110 ans sans date de décès : très probablement mort avant 1970
  return birth > INSEE_FIRST_YEAR - 110 && (p.is_deceased || thisYear - birth > 40)
}

export type ChangeField = 'birth_date' | 'birth_place' | 'death_date' | 'death_place' | 'is_deceased' | 'notes'

export interface ProposedChange {
  field: ChangeField
  label: string
  before: string
  after: string
  /** coché d'office : la fiche était vide ou moins précise */
  suggested: boolean
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Nombre de parties connues d'une date (année, mois, jour), 0 si vide. */
function precision(raw: string): number {
  const d = parseDate(raw)
  if (!d.year) return 0
  return d.approx ? 0.5 : d.day ? 3 : d.month ? 2 : 1
}

/** Même date, à la précision près (« 1910 » et « 25/02/1910 » sont compatibles). */
function sameDate(a: string, b: string): boolean {
  const x = parseDate(a)
  const y = parseDate(b)
  if (!x.year || !y.year || x.year !== y.year) return false
  if (x.month && y.month && x.month !== y.month) return false
  if (x.day && y.day && x.day !== y.day) return false
  return true
}

/** Même lieu : l'un commence par l'autre une fois nettoyé (« Cardaillac » / « Cardaillac (46) »). */
function samePlace(a: string, b: string): boolean {
  const x = norm(a)
  const y = norm(b)
  return !!x && !!y && (x.startsWith(y) || y.startsWith(x))
}

/** Ligne ajoutée à « Son histoire » pour garder la source. */
export function sourceNote(r: InseeDeath): string {
  return `Source : fichier des décès de l’INSEE (${r.first_names} ${r.last_name}, décès le ${r.death_date}${r.death_place ? ` à ${r.death_place}` : ''}). ${r.url}`
}

/** Les changements que l'acte apporterait à la fiche. */
export function proposeChanges(p: Person, r: InseeDeath): ProposedChange[] {
  const out: ProposedChange[] = []
  const date = (field: 'birth_date' | 'death_date', label: string, value: string) => {
    if (!value || (sameDate(p[field], value) && precision(p[field]) >= precision(value))) return
    const compatible = !p[field] || sameDate(p[field], value)
    out.push({ field, label, before: p[field], after: value, suggested: compatible })
  }
  const place = (field: 'birth_place' | 'death_place', label: string, value: string) => {
    if (!value || norm(p[field]) === norm(value)) return
    // un lieu déjà saisi, même plus court, n'est pas remplacé d'office
    const suggested = !p[field].trim()
    if (!suggested && samePlace(p[field], value)) return
    out.push({ field, label, before: p[field], after: value, suggested })
  }
  date('birth_date', 'Date de naissance', r.birth_date)
  place('birth_place', 'Lieu de naissance', r.birth_place)
  date('death_date', 'Date de décès', r.death_date)
  place('death_place', 'Lieu de décès', r.death_place)
  if (!p.is_deceased) out.push({ field: 'is_deceased', label: 'Décédé(e)', before: 'Non', after: 'Oui', suggested: true })
  if (!p.notes.includes(r.url)) {
    const note = sourceNote(r)
    out.push({ field: 'notes', label: 'Source ajoutée à son histoire', before: '', after: note, suggested: true })
  }
  return out
}

/** Valeurs à enregistrer pour les changements retenus. */
export function valuesFor(p: Person, changes: ProposedChange[]): Partial<PersonInput> {
  const v: Partial<PersonInput> = {}
  for (const c of changes) {
    if (c.field === 'is_deceased') v.is_deceased = true
    else if (c.field === 'notes') v.notes = p.notes.trim() ? `${p.notes.trimEnd()}\n\n${c.after}` : c.after
    else v[c.field] = c.after
  }
  if (v.death_date || v.death_place) v.is_deceased = true
  return v
}

/** Ce résultat ressemble-t-il à la personne ? (pour mettre en avant les meilleurs) */
export function looksLike(p: Person, r: InseeDeath): boolean {
  const first = norm(p.first_names).split(' ')[0]
  if (first && !norm(r.first_names).split(' ').includes(first)) return false
  if (p.birth_date && r.birth_date && !sameDate(p.birth_date, r.birth_date)) return false
  if (p.death_date && r.death_date && !sameDate(p.death_date, r.death_date)) return false
  return true
}
