// Texte d'un acte lu : découpé en lignes et en mots, avec leur place sur l'image quand elle est connue.
// Chaque mot garde sa position dans le texte d'origine : corriger un mot ne touche à rien d'autre.
import { foreignLanguage } from './language'

/** Place d'une ligne, en fractions de l'image (0 à 1). Écrite par src-tauri/src/placement.rs. */
export interface PlacedLine {
  /** x1, y1, x2, y2 : la ligne d'écriture ; puis la hauteur de l'écriture */
  at: [number, number, number, number, number]
  /** bords gauche et droit de chaque mot (séparés par des espaces), `null` si la place n'est pas sûre */
  words: Array<[number, number] | null>
}
export type Layout = Array<PlacedLine | null>

export interface Word {
  text: string
  /** position dans le texte d'origine */
  start: number
  end: number
  /** lecture incertaine (« Ritier [?] ») ou impossible (« [illisible] ») */
  doubt: 'incertain' | 'illisible' | null
  /** rang du premier et du dernier morceau séparé par des espaces : « Ritier [?] » en couvre deux */
  first: number
  last: number
}

export interface Line {
  words: Word[]
  start: number
  end: number
}

/** Un passage transcrit : « Transcription », « En marge », « Signatures »… */
export interface Passage {
  label: string
  lines: Line[]
}

export interface ActText {
  passages: Passage[]
  /** l'acte réécrit en français d'aujourd'hui (ou traduit) */
  modern: string
  /** résumé */
  clear: string
  /** langue de l'acte s'il n'est pas en français (« latin », « italien »…, « autre ») */
  language: string | null
}

const doubtOf = (t: string): Word['doubt'] => (/\[[^\]]*illisible[^\]]*\]/i.test(t) ? 'illisible' : /\[[^\]]*\?[^\]]*\]/.test(t) ? 'incertain' : null)

/** Découpe une ligne ; « [Fillon ou Tillon ?] » et « Ritier [?] » ne font chacun qu'un mot. */
export function wordsOf(source: string, start: number, end: number): Word[] {
  const pieces = [...source.slice(start, end).matchAll(/\S+/g)].map((m) => ({ text: m[0], at: start + m.index }))
  const out: Word[] = []
  for (let i = 0; i < pieces.length; i++) {
    let j = i
    // un crochet ouvert va jusqu'au crochet qui le ferme, s'il n'est pas trop loin
    const open = (t: string) => t.lastIndexOf('[') > t.lastIndexOf(']')
    if (open(pieces[i].text)) {
      const close = pieces.findIndex((p, k) => k > i && k <= i + 12 && p.text.includes(']'))
      if (close > 0) j = close
    }
    const from = pieces[i].at
    const to = pieces[j].at + pieces[j].text.length
    const text = source.slice(from, to)
    const before = out[out.length - 1]
    if (before && /^\[\?\]\W*$/.test(text) && before.doubt !== 'illisible') {
      before.end = to
      before.last = j
      before.text = source.slice(before.start, to)
      before.doubt = 'incertain'
    } else out.push({ text, start: from, end: to, doubt: doubtOf(text), first: i, last: j })
    i = j
  }
  return out
}

function linesOf(source: string, start: number, end: number): Line[] {
  const out: Line[] = []
  for (const m of source.slice(start, end).matchAll(/[^\n]+/g)) {
    const from = start + m.index
    const words = wordsOf(source, from, from + m[0].length)
    if (words.length) out.push({ words, start: from, end: from + m[0].length })
  }
  return out
}

/** Texte d'une lecture par Claude : TRANSCRIPTION, FRANÇAIS COURANT (depuis la 0.13.0), EN CLAIR. */
export function parseReading(text: string): ActText {
  const found = [...text.matchAll(/^(TRANSCRIPTION|FRANÇAIS COURANT|EN CLAIR)[ :]*$/gm)]
  const part = (name: string): [number, number] | null => {
    const i = found.findIndex((m) => m[1] === name)
    return i < 0 ? null : [found[i].index + found[i][0].length, found[i + 1]?.index ?? text.length]
  }
  const original = part('TRANSCRIPTION') ?? [0, found[0]?.index ?? text.length]
  const read = (name: string) => {
    const p = part(name)
    return p ? text.slice(...p).trim() : ''
  }
  const lines = linesOf(text, ...original)
  return {
    passages: lines.length ? [{ label: '', lines }] : [],
    modern: read('FRANÇAIS COURANT'),
    clear: read('EN CLAIR'),
    language: foreignLanguage(text.slice(...original)),
  }
}

const LABEL = /(?:^|[.;:)»\n]\s*|\s)((?:Transcription|Extraits?|Mentions? (?:en marge|marginales?)|En marge|Marge|Signatures?|Tampon en marge)[^«».;\n]{0,80}?)\s*:?\s*$/

/** « Traduction (faite par Claude, à vérifier) : « … » », ou « Traduction : … » jusqu'au bout de la ligne. */
const TRANSLATED = /(?:^|[.;)»\n]\s*)(Traduction\b[^«».;:\n]{0,80}?)\s*:?\s*$/
const TRANSLATED_LINE = /^Traduction\b[^«»:\n]{0,80}:[ \t]*(?!«)(\S.*)$/m

/** Textes entre guillemets, début et fin sans les guillemets ; « … « … » … » n'en fait qu'un. */
function quoted(text: string): Array<[number, number]> {
  const out: Array<[number, number]> = []
  const open: number[] = []
  for (const m of text.matchAll(/[«»]/g)) {
    if (m[0] === '«') open.push(m.index)
    else if (open.length) {
      const start = open.pop()!
      // ceux qu'il contient sont dedans
      while (out.length && out[out.length - 1][0] > start) out.pop()
      out.push([start + 1, m.index])
    }
  }
  return out
}

/** Passages entre guillemets de la description d'un document : « Transcription : « … » ». Le reste n'est pas l'acte. */
export function parseDescription(text: string): ActText {
  const passages: Passage[] = []
  let modern = ''
  const quotes = quoted(text)
  // « Transcription complète » : l'extrait et sa traduction, écrits avant elle, feraient double emploi
  const whole = quotes.findIndex(([start]) => LABEL.exec(text.slice(0, start - 1))?.[1].startsWith('Transcription complète'))
  for (const [start, end] of quotes.slice(Math.max(whole, 0))) {
    const before = text.slice(0, start - 1)
    if (TRANSLATED.test(before)) {
      modern = [modern, text.slice(start, end).trim()].filter(Boolean).join('\n\n')
      continue
    }
    const label = LABEL.exec(before)?.[1]
    if (!label) continue
    const lines = linesOf(text, start, end)
    if (lines.length) passages.push({ label: label.trim(), lines })
  }
  // une signature seule n'est pas une transcription à lire face à l'image
  const main = passages.filter((p) => /^(Transcription|Extrait)/.test(p.label))
  if (!main.length) return { passages: [], modern: '', clear: '', language: null }
  const act = main.map((p) => text.slice(p.lines[0].start, p.lines[p.lines.length - 1].end)).join('\n')
  const language = foreignLanguage(act, main[0].label)
  return { passages, modern: modern || (TRANSLATED_LINE.exec(text)?.[1].trim() ?? ''), clear: '', language }
}

const TRANSLATION_LABEL = 'Traduction (faite par Claude, à vérifier)'
/** des guillemets à l'intérieur brouilleraient la relecture de la fiche */
const inQuotes = (t: string) => t.trim().replace(/«\s*/g, '“').replace(/\s*»/g, '”')

/** Ajoute une traduction à la description du document, sans toucher à ce qui y est déjà. */
export function withTranslation(description: string, translation: string): string {
  return `${description.trimEnd()}\n\n${TRANSLATION_LABEL} : « ${inQuotes(translation)} »`
}

/** Met une traduction dans une lecture qui n'en a pas, juste après la transcription. */
export function translateReading(text: string, translation: string): string {
  const at = /^(FRANÇAIS COURANT|EN CLAIR)[ :]*$/m.exec(text)?.index ?? text.length
  const rest = text.slice(at).replace(/^FRANÇAIS COURANT[ :]*\n*/, '')
  return [text.slice(0, at).trimEnd(), `FRANÇAIS COURANT\n${translation.trim()}`, rest].filter(Boolean).join('\n')
}

/** Places enregistrées, si elles vont bien avec ce texte (sinon rien : un repère faux est pire que pas de repère). */
export function parseLayout(json: string | undefined, lines: Line[]): Layout {
  if (!json) return []
  try {
    const l = JSON.parse(json) as Layout
    if (!Array.isArray(l) || l.length !== lines.length) return []
    return l.map((p, i) => (p && p.at?.length === 5 ? { at: p.at, words: p.words?.length === pieceCount(lines[i]) ? p.words : [] } : null))
  } catch {
    return []
  }
}

const pieceCount = (l: Line) => (l.words.length ? l.words[l.words.length - 1].last + 1 : 0)

/** Bords d'un mot sur l'image, ou `null` si sa place n'est pas sûre. */
export function wordSpan(line: PlacedLine | null | undefined, w: Word): [number, number] | null {
  const spans = (line?.words.slice(w.first, w.last + 1) ?? []).filter((s) => s !== null)
  return spans.length ? [Math.min(...spans.map((s) => s[0])), Math.max(...spans.map((s) => s[1]))] : null
}

/** Coins d'une partie de ligne (toute la ligne sans `span`), en fractions de l'image, pour un polygone SVG. */
export function lineShape(line: PlacedLine, span?: [number, number]): Array<[number, number]> {
  const [x1, y1, x2, y2, h] = line.at
  const [a, b] = span ?? [x1, x2]
  const y = (x: number) => y1 + ((y2 - y1) * (x - x1)) / (x2 - x1 || 1)
  return [[a, y(a) - h], [b, y(b) - h], [b, y(b) + h * 0.3], [a, y(a) + h * 0.3]]
}

/** Lectures possibles d'un mot incertain : « Ritier [?] » donne Ritier, « [Fillon ou Tillon ?] » donne les deux. */
export function proposals(w: Word): string[] {
  if (w.doubt !== 'incertain') return []
  const inner = w.text.replace(/\s*\[\?\]/g, '').replace(/\[([^\]]*?)\s*\?\s*\]/g, '[$1]')
  const alone = /^\[([^\]]*)\]([.,;:]*)$/.exec(inner)
  if (!alone) return inner.trim() ? [inner.replace(/[[\]]/g, '').trim()] : []
  return alone[1].split(/\s+ou\s+/).map((t) => t.trim() + alone[2]).filter((t) => /\w/.test(t))
}

/** Remplace un mot et rend le nouveau texte. */
export function replaceWord(source: string, w: Word, by: string): string {
  return source.slice(0, w.start) + by.trim().replace(/\s+/g, ' ') + source.slice(w.end)
}

/**
 * Corrige un mot dans une lecture ou dans la fiche. Le même mot marqué incertain dans la traduction, le français
 * courant et le résumé (« Ritier [?] ») suit : sinon ils garderaient l'ancien nom.
 */
export function replaceInReading(text: string, w: Word, by: string): string {
  const next = replaceWord(text, w, by)
  const core = /^.*\[\?\]/.exec(w.text)?.[0]
  const from = /^(?:FRANÇAIS COURANT|EN CLAIR)[ :]*$|^Traduction\b[^«»:\n]{0,80}:/m.exec(next)?.index
  if (!core || from === undefined || from < w.start) return next
  return next.slice(0, from) + next.slice(from).split(core).join(by.trim().replace(/[.,;:]+$/, ''))
}

/** Places à garder après la correction du mot `w` de la ligne `index` : seule celle du mot corrigé peut changer. */
export function correctedLayout(layout: Layout, index: number, w: Word, by: string): string {
  if (!layout.some(Boolean)) return ''
  const count = by.trim().split(/\s+/).length
  return JSON.stringify(
    layout.map((l, i) => {
      if (i !== index || !l || !l.words.length) return l
      const span = wordSpan(l, w)
      const middle = Array.from({ length: count }, () => (count === 1 ? span : null))
      return { ...l, words: [...l.words.slice(0, w.first), ...middle, ...l.words.slice(w.last + 1)] }
    }),
  )
}
