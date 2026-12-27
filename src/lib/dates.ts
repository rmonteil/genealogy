/**
 * Lecture des dates libres saisies en français (« 12/03/1921 », « 1er mars 1921 », « vers 1850 »).
 * Même tolérance que src-tauri/src/dates.rs, côté interface.
 */

export const MOIS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
]

export interface ParsedDate {
  year: number | null
  /** 1 à 12 */
  month: number | null
  day: number | null
  /** « vers », « avant », « entre »…, ou une période (« de 1904 à 1910 », « depuis 1898 ») */
  approx: boolean
}

const strip = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

function monthFromWord(word: string): number | null {
  const w = strip(word).replace(/\.$/, '')
  if (w.length < 3) return null
  const i = MOIS.findIndex((m) => strip(m).startsWith(w))
  return i >= 0 ? i + 1 : null
}

const valid = (d: number, m: number) => d >= 1 && d <= 31 && m >= 1 && m <= 12

export function parseDate(raw: string): ParsedDate {
  const s = raw.trim()
  const empty: ParsedDate = { year: null, month: null, day: null, approx: false }
  if (!s) return empty
  const approx = /\b(vers|env|environ|avant|apres|après|entre|ca|circa|av|ap|depuis|jusqu)\b|~|\?/i.test(s) || /\d{4}\D+\d{4}/.test(s)
  // 12/03/1921, 12-03-1921, 12.03.1921
  let m = s.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/)
  if (m && valid(+m[1], +m[2])) return { year: +m[3], month: +m[2], day: +m[1], approx }
  // 1921-03-12
  m = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/)
  if (m && valid(+m[3], +m[2])) return { year: +m[1], month: +m[2], day: +m[3], approx }
  // 1er mars 1921, 3 mars 1921
  m = s.match(/\b(\d{1,2})(?:er)?\s+([\p{L}.]+)\s+(\d{4})\b/u)
  if (m) {
    const month = monthFromWord(m[2])
    if (month && valid(+m[1], month)) return { year: +m[3], month, day: +m[1], approx }
  }
  // mars 1921, 03/1921
  m = s.match(/\b([\p{L}.]+)\s+(\d{4})\b/u)
  if (m) {
    const month = monthFromWord(m[1])
    if (month) return { year: +m[2], month, day: null, approx }
  }
  m = s.match(/\b(\d{1,2})\/(\d{4})\b/)
  if (m && +m[1] >= 1 && +m[1] <= 12) return { year: +m[2], month: +m[1], day: null, approx }
  m = s.match(/(\d{4})/)
  if (m) return { year: +m[1], month: null, day: null, approx }
  return { ...empty, approx }
}

/** « 3 mars 1921 », « mars 1921 », « vers 1850 » : la date telle qu'on la dirait. */
export function formatDate(raw: string): string {
  const d = parseDate(raw)
  if (!d.year) return raw.trim()
  if (d.approx) return raw.trim()
  if (d.day && d.month) return `${d.day === 1 ? '1er' : d.day} ${MOIS[d.month - 1]} ${d.year}`
  if (d.month) return `${MOIS[d.month - 1]} ${d.year}`
  return String(d.year)
}

/** Âge entier entre deux dates connues (au jour près quand c'est possible). */
export function ageBetween(from: ParsedDate, to: ParsedDate): number | null {
  if (!from.year || !to.year) return null
  let age = to.year - from.year
  if (from.month && to.month) {
    if (to.month < from.month || (to.month === from.month && from.day && to.day && to.day < from.day)) age -= 1
  }
  return age >= 0 ? age : null
}
