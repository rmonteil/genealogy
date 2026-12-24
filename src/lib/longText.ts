// Mise en forme des longs textes (« Son histoire », descriptions, pistes…) : titres, paragraphes, listes, citations.
// Rien n'est réécrit ni enregistré : on ne fait que découper le texte pour l'afficher. Chaque mot du texte
// d'origine se retrouve dans le résultat, dans le même ordre sauf `facts` (longText.test.ts le vérifie).

export interface Part {
  /** `strong` : début de phrase à faire ressortir ; `check` : « Lu par Claude, à vérifier (…) » */
  kind: 'text' | 'strong' | 'url' | 'check'
  text: string
}

export type Block =
  /** `meta` : « Statut : … », « Source : … » */
  | { type: 'p'; parts: Part[]; meta?: boolean }
  | { type: 'heading'; text: string }
  /** texte entre guillemets assez long pour être mis à part, avec son étiquette (« Transcription ») */
  | { type: 'quote'; label: string; text: string }
  /** `mark` : le numéro écrit dans le texte, vide pour un tiret */
  | { type: 'item'; mark: string; blocks: Block[] }

export interface Section {
  title: string
  blocks: Block[]
  /** nombre de caractères du texte d'origine */
  size: number
}

export interface LongText {
  /** ce qui vient avant le premier titre */
  intro: Block[]
  /** « Autres orthographes », « Numéro Sosa » : ils parlent de la personne, pas de la partie où ils sont écrits */
  facts: Block[]
  sections: Section[]
}

/** au-delà, une citation a son propre bloc */
const QUOTE_MIN = 160
/** au-delà, un paragraphe est coupé entre deux phrases */
const PARAGRAPH_MAX = 420
const PARAGRAPH_MIN = 220
/** plus court, un texte garde ses titres sans être découpé en parties */
const SECTIONS_FROM = 1500
const SECTION_MIN = 160
const TITLE_MAX = 130

const UPPER = 'A-ZÀ-ÖØ-ÞŒŸ'
const BULLET = /^\s*[-–—•]\s+/
const META = /^(?:Statut|Sources?|Autres? sources?|Adresse|Autres orthographes|Numéro Sosa[^:]{0,40}|Image|Fiche)\s?:\s/
const ACT = '(?:Mariage|Baptême|Naissance|Décès|Sépulture|Inhumation|Publications?|Contrat|Acte|Jugement|Recensement|Reconnaissance)'
const ACT_LEAD = new RegExp(`^${ACT}\\b[^(:«»]{5,${TITLE_MAX}}?(?=\\s?[(:]|\\.\\s)`)
/** des étiquettes d'un passage, pas des titres */
const NOT_TITLE = /^(?:Transcription|Traduction|Extrait|En marge|Marge|Mentions?|Signatures?|Signent|Tampon|Témoins?|Page|Image|Vues?|Lu par|Archives|Registres?|AD |https?)\b/i
const QUOTE_LABEL = /(?:^|[\s.;:)»])((?:Transcription|Traduction|Extraits?|Mentions? (?:en marge|marginales?)|En marge|Marge)[^«».;\n]{0,80}?)\s*:?\s*$/
const CHECK = /Lu par (?:Claude|l[’']IA), à vérifier(?: \(lecture faite par une IA,[^()]*\))?/g
const URL = /https?:\/\/[^\s<>«»]+/g

const compact = (s: string) => s.replace(/\s+/g, ' ').trim()

/** Débuts et fins des textes entre guillemets, guillemets compris ; « … « … » … » n'en fait qu'un. */
function quotes(text: string): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let depth = 0
  let start = 0
  for (const m of text.matchAll(/[«»]/g)) {
    if (m[0] === '«') {
      if (depth++ === 0) start = m.index
    } else if (depth > 0 && --depth === 0) out.push([start, m.index + 1])
  }
  return out
}

const unclosed = (s: string) => (s.match(/«/g)?.length ?? 0) > (s.match(/»/g)?.length ?? 0)

/** Lignes du texte, en recollant celles coupées à largeur fixe (« …les conjoints de⏎ces ancêtres… »). */
function logicalLines(text: string): string[] {
  const raw = text.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  for (let i = 0; i < raw.length; i++) {
    let line = raw[i].trimEnd()
    let last = line
    while (i + 1 < raw.length) {
      const next = raw[i + 1].trimEnd()
      if (unclosed(line)) {
        // une citation sur plusieurs lignes garde ses retours à la ligne
        const close = raw.findIndex((l, k) => k > i && k <= i + 60 && l.includes('»'))
        if (close < 0) break
        line += `${last.length >= 90 && last.length <= 170 ? ' ' : '\n'}${next}`
      } else if (next.trim() && !BULLET.test(next) && last.length >= 90 && last.length <= 170 && !/[.!?:…]["”»)]*$/.test(last)) line += ` ${next.trim()}`
      else break
      last = next
      i++
    }
    out.push(line)
  }
  return out
}

/** Le « . » qui finit à `at` est-il celui d'une abréviation ou d'une initiale (« M. », « p. », « B. et P. ») ? */
function abbreviation(text: string, at: number): boolean {
  const word = /([\p{L}’']+)\.$/u.exec(text.slice(Math.max(0, at - 14), at))?.[1] ?? ''
  return /^(?:\p{L}{1,2}|Mme|Mlle|Mgr|vol|art|env|cf|fol|vues?|chap|coll|arr|dép|reg|Jr|etc)$/iu.test(word) && !/^(?:an|il|sa|se|on|né|lu|vu|II|IV|VI|IX|XI)$/i.test(word)
}

/** Phrases du texte, sans couper dans une parenthèse ni dans une citation. */
function sentences(text: string): string[] {
  const inside = quotes(text)
  // parenthèses qui se ferment bien ; une parenthèse oubliée ne bloque pas la suite
  const open: number[] = []
  for (const m of text.matchAll(/[()]/g)) {
    if (m[0] === '(') open.push(m.index)
    else if (open.length) inside.push([open.pop()!, m.index + 1])
  }
  const out: string[] = []
  let from = 0
  for (const m of text.matchAll(new RegExp(`[.!?…]["”»)]*\\s+(?=[${UPPER}0-9«(])`, 'gu'))) {
    const end = m.index + m[0].length
    if (inside.some(([a, b]) => m.index > a && end <= b)) continue
    if (m[0][0] === '.' && abbreviation(text, m.index + 1)) continue
    out.push(text.slice(from, end))
    from = end
  }
  out.push(text.slice(from))
  return out.filter((s) => s.trim())
}

/** Début en capitales : « PISTES RESTANTES », « PROUVÉ ». Vide si ce n'est qu'un sigle ou un nom propre isolé. */
function capsRun(text: string): string {
  const run = new RegExp(`^[${UPPER}][${UPPER}0-9'’,\\-/ ]*(?![\\p{Ll}])`, 'u').exec(text)?.[0] ?? ''
  // « SON BAPTÊME A » : le dernier mot peut être le début d'un mot en minuscules
  const cut = /[\p{Ll}]/u.test(text[run.length] ?? '') ? run.replace(/\S*$/, '') : run
  return cut.replace(/[\s,\-/]+$/, '')
}

const letters = (s: string) => s.replace(/[^\p{L}]/gu, '').length
const isCapsTitle = (run: string) => run.split(/\s+/).length >= 2 && letters(run) >= 11
const isCapsLead = (run: string) => isCapsTitle(run) || /^(?:PROUVÉE?S?|PROBABLES?|IDENTIFIÉE?|CONTRADICTION|ATTENTION|HYPOTHÈSES?|MANQUENT|FAITS|SUPPOSITION)(?!\p{L})/u.test(run)

/** Première ponctuation qui peut fermer un titre, hors parenthèses. */
function titleEnd(text: string): number {
  let depth = 0
  for (let i = 0; i < Math.min(text.length, TITLE_MAX + 1); i++) {
    const c = text[i]
    if (c === '(') depth++
    else if (c === ')') depth = Math.max(0, depth - 1)
    else if (c === '«' || text.startsWith('http', i)) return -1
    else if (depth) continue
    else if (c === '?') {
      // « … la particule ? (question du 3 mars) » : la parenthèse fait partie du titre
      const note = /^\?\s*\([^()]{1,60}\)/.exec(text.slice(i))
      return i + (note ? note[0].length : 1)
    } else if ((c === ':' || c === '.' || c === '!') && /^$|\s/.test(text[i + 1] ?? '') && !(c === '.' && abbreviation(text, i + 1))) return i
  }
  return text.length <= TITLE_MAX && depth === 0 ? text.length : -1
}

/** Titre en tête de ligne, ou `null`. `after` : ce qui suit sur les lignes d'après. */
function splitTitle(line: string, after: boolean): { title: string; rest: string } | null {
  if (META.test(line) || NOT_TITLE.test(line) || !new RegExp(`^[${UPPER}]`).test(line)) return null
  const cut = (at: number) => ({ title: line.slice(0, at).trim(), rest: line.slice(at).replace(/^\s*[:.!]?\s*/, '').replace(/^\p{Ll}/u, (c) => c.toUpperCase()) })
  const act = ACT_LEAD.exec(line)?.[0]
  if (act && /\d{4}/.test(act) && line.length - act.length > 200) return cut(act.length)
  const end = titleEnd(line)
  if (end < 0) return null
  const found = cut(end)
  if (!found.rest && !after) return null
  const run = capsRun(line)
  // « DIVORCE : … » suffit ; « PROUVÉ : … » dit la qualité de ce qui suit, pas son sujet
  if (isCapsTitle(run) || (run === found.title && line[end] === ':' && letters(run) >= 6 && !isCapsLead(run))) return found
  // « Histoire du nom (21/12/2026) : … », « A-t-il perdu la particule ? Non, … »
  const strong = line[end] === ':' || /[?)]$/.test(found.title)
  const wordy = found.title.split(/\s+/).length >= 3
  return strong && wordy && (found.rest.length > 200 || (!found.rest && line.trimEnd().endsWith(':'))) ? found : null
}

/** Adresses et mentions « à vérifier » à l'intérieur d'un paragraphe. */
function inline(text: string): Part[] {
  const marks: Array<{ at: number; end: number; kind: 'url' | 'check' }> = []
  for (const m of text.matchAll(CHECK)) marks.push({ at: m.index, end: m.index + m[0].length, kind: 'check' })
  for (const m of text.matchAll(URL)) {
    let url = m[0].replace(/[.,;:!?'"]+$/, '')
    while (url.endsWith(')') && !url.includes('(')) url = url.slice(0, -1).replace(/[.,;:!?]+$/, '')
    marks.push({ at: m.index, end: m.index + url.length, kind: 'url' })
  }
  marks.sort((a, b) => a.at - b.at)
  const out: Part[] = []
  let from = 0
  for (const k of marks) {
    if (k.at > from) out.push({ kind: 'text', text: text.slice(from, k.at) })
    out.push({ kind: k.kind, text: text.slice(k.at, k.end) })
    from = k.end
    // « … à vérifier (…). : née le » : la ponctuation restée seule derrière l'étiquette gêne plus qu'elle n'aide
    if (k.kind === 'check') from += /^\s*[.:;](?:\s*[.:;])*(?=\s|$)/.exec(text.slice(from))?.[0].length ?? 0
  }
  if (from < text.length) out.push({ kind: 'text', text: text.slice(from) })
  return out
}

const SOURCE_NOTE = /^\((?:[^()]|\([^()]*\))*\)[\s.]*$/

/** `first` : le passage commence une ligne du texte, son étiquette (« En marge : ») ressort */
function paragraph(text: string, first = true): Block {
  const t = text.trim()
  // la source d'un acte, seule entre parenthèses sous son titre
  if (SOURCE_NOTE.test(t.replace(CHECK, ''))) return { type: 'p', parts: inline(t), meta: true }
  const meta = META.exec(t)?.[0]
  let lead = meta?.trimEnd() ?? ''
  if (!lead) {
    const run = capsRun(t)
    if (isCapsLead(run)) lead = run
    else {
      const act = ACT_LEAD.exec(t)?.[0]
      if (act && /\d{4}/.test(act)) lead = act
      else if (first && /^[A-ZÀ-Þ]/.test(t)) {
        // « Naissance prouvée : … », court et en tête
        const label = /^[^:.«»()?!]{3,60}\s:(?=\s)/.exec(t)?.[0]
        if (label) lead = label
      }
    }
  }
  const parts = inline(t.slice(lead.length))
  return { type: 'p', parts: lead ? [{ kind: 'strong', text: lead }, ...parts] : parts, ...(meta && { meta: true }) }
}

/** « (1) … (2) … » dans une même phrase : une ligne par numéro. */
function numbered(text: string): string[] {
  const at: number[] = []
  for (const m of text.matchAll(/(?:^|\s)\((\d{1,2})\)\s/g)) if (Number(m[1]) === at.length + 1) at.push(m.index)
  if (at.length < 2) return [text]
  return [text.slice(0, at[0]), ...at.map((a, i) => text.slice(a, at[i + 1]))].filter((s) => s.trim())
}

/** Un passage sans citation longue : coupé en paragraphes de quelques phrases. */
function paragraphs(text: string): Block[] {
  const out: Block[] = []
  for (const piece of numbered(text)) {
    const mark = /^\s*(\(\d{1,2}\))\s/.exec(piece)
    const body = mark ? piece.slice(mark[0].length) : piece
    const blocks: Block[] = []
    let current = ''
    const flush = () => {
      if (current.trim()) blocks.push(paragraph(current, !blocks.length))
      current = ''
    }
    if (body.length <= PARAGRAPH_MAX) current = body
    else
      for (const s of sentences(body)) {
        const act = ACT_LEAD.exec(s)?.[0]
        const starts = isCapsLead(capsRun(s)) || (!!act && /\d{4}/.test(act))
        // pas de paragraphe d'une demi-ligne pour la mention « à vérifier »
        const tail = s.trim().length < 60 || s.startsWith('Lu par ')
        if (current && (starts || (!tail && (current.length >= PARAGRAPH_MIN || current.length + s.length > PARAGRAPH_MAX)))) flush()
        current += s
      }
    flush()
    if (mark) {
      // « (4) … PISTES RESTANTES : … » : un nouveau sujet ne fait plus partie du dernier numéro
      const next = blocks.findIndex((b, i) => i > 0 && b.type === 'p' && b.parts[0].kind === 'strong' && isCapsTitle(b.parts[0].text))
      out.push({ type: 'item', mark: mark[1], blocks: next < 0 ? blocks : blocks.slice(0, next) }, ...(next < 0 ? [] : blocks.slice(next)))
    }
    else out.push(...blocks)
  }
  return out
}

/** Une ligne du texte : les citations longues sont mises à part. */
function lineBlocks(line: string): Block[] {
  if (META.test(line) && line.length <= PARAGRAPH_MAX) return [paragraph(line)]
  const out: Block[] = []
  let from = 0
  const before = (to: number) => {
    let t = line.slice(from, to)
    // « … » ; signé Lombard : la ponctuation qui suivait la citation ne commence pas un paragraphe
    if (from > 0) t = t.replace(/^\s*[.;,:]+(?=\s|$)/, '').trimStart().replace(/^\p{Ll}/u, (c) => c.toUpperCase())
    return t
  }
  for (const [a, b] of quotes(line)) {
    if (b - a < QUOTE_MIN) continue
    let t = before(a)
    const label = QUOTE_LABEL.exec(t)?.[1] ?? ''
    if (label) t = t.slice(0, t.lastIndexOf(label))
    if (t.trim()) out.push(...paragraphs(t))
    out.push({ type: 'quote', label: label.trim(), text: line.slice(a, b) })
    from = b
  }
  const rest = before(line.length)
  if (/[\p{L}\p{N}]/u.test(rest) || !out.length) out.push(...paragraphs(rest))
  return out
}

export function formatText(source: string): LongText {
  const text = source.trim()
  const lines = logicalLines(text)
  const sectioned = text.length > SECTIONS_FROM
  const all: Section[] = [{ title: '', blocks: [], size: 0 }]
  /** les lignes courtes à la suite (adresse, poème, liste sans tirets) restent ensemble */
  let short: string[] = []
  const facts: Block[] = []
  const last = () => all[all.length - 1]
  const flush = () => {
    if (short.length) last().blocks.push(...(short.length > 1 ? [{ type: 'p' as const, parts: inline(short.join('\n')) }] : lineBlocks(short[0])))
    short = []
  }
  lines.forEach((line, i) => {
    const t = line.trim()
    if (!t) return flush()
    if (sectioned && /^(?:Autres orthographes|Numéro Sosa)/.test(t) && META.test(t)) return void facts.push(paragraph(t))
    const bullet = BULLET.exec(line)
    if (bullet) {
      flush()
      last().blocks.push({ type: 'item', mark: '', blocks: lineBlocks(line.slice(bullet[0].length)) })
    } else {
      const titled = sectioned ? splitTitle(t, i + 1 < lines.length) : null
      if (titled) {
        flush()
        all.push({ title: titled.title, blocks: titled.rest ? lineBlocks(titled.rest) : [], size: 0 })
      } else if (t.length < 80 && !META.test(t) && !/[«»]/.test(t)) short.push(t)
      else {
        flush()
        last().blocks.push(...lineBlocks(t))
      }
    }
    last().size += t.length
  })
  flush()

  // une partie de deux lignes ne mérite pas d'être ouverte à part : son titre reste dans la partie d'avant
  const kept: Section[] = [all[0]]
  for (const s of all.slice(1)) {
    if (s.size - s.title.length >= SECTION_MIN) kept.push(s)
    else {
      const into = kept[kept.length - 1]
      into.blocks.push({ type: 'heading', text: s.title }, ...s.blocks)
      into.size += s.size
    }
  }
  if (kept.length === 2) {
    kept[0].blocks.push({ type: 'heading', text: kept[1].title }, ...kept[1].blocks)
    kept.length = 1
  }
  return { intro: kept[0].blocks, facts, sections: kept.slice(1) }
}

/** Le texte d'un bloc, tel qu'il est écrit dans l'original. */
export function blockText(b: Block): string {
  if (b.type === 'p') return b.parts.map((p) => p.text).join('')
  if (b.type === 'heading') return b.text
  if (b.type === 'quote') return `${b.label} ${b.text}`
  return `${b.mark} ${b.blocks.map(blockText).join(' ')}`
}

/** Durée de lecture, en minutes (180 mots par minute : une lecture tranquille). */
export function readingMinutes(chars: number): number {
  return Math.max(1, Math.round(chars / 6 / 180))
}

/** Ce qu'on montre d'abord : des blocs entiers, jusqu'à environ `limit` caractères. Rend le nombre de blocs gardés. */
export function leadBlocks(blocks: Block[], limit: number): number {
  let size = 0
  for (let i = 0; i < blocks.length; i++) {
    size += compact(blockText(blocks[i])).length
    // un reste trop court ne vaut pas un bouton
    if (size >= limit) {
      const rest = blocks.slice(i + 1).reduce((n, b) => n + blockText(b).length, 0)
      return rest < limit / 2 ? blocks.length : i + 1
    }
  }
  return blocks.length
}

/** Espaces insécables du français : pas de « ; » ni de « » » en début de ligne. */
export function keepPunctuation(text: string): string {
  return text.replace(/ (?=[;:!?»])/g, '\u00a0').replace(/« /g, '«\u00a0')
}

/** Nom court d'une adresse : « archives.lot.fr ». */
export function siteName(url: string): string {
  return /^https?:\/\/(?:www\.)?([^/?#:]+)/.exec(url)?.[1] ?? url
}
