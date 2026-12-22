import type { Count } from './stats'

/**
 * Regrouper les métiers pour les compter : « Cultivatrice », « cultivateurs » et « Cultivateur propriétaire » sont un seul
 * métier. Les fiches ne changent jamais : elles gardent ce qui est écrit dans les documents, et chaque groupe
 * garde la liste des formes d'origine. Deux métiers voisins (laboureur, fermier, cultivateur) restent distincts.
 */

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const words = (list: string) => new Set(list.split(',').map((w) => w.trim()))

/** Féminins que les terminaisons ne donnent pas bien ; `null` : le mot n'a pas de masculin équivalent. */
const SPECIAL: Record<string, string | null> = {
  ménagère: null, nourrice: null, religieuse: 'religieux', maîtresse: 'maître', contadina: 'paysan', contadino: 'paysan',
}

const ENDINGS: Array<[RegExp, string]> = [
  [/trice$/, 'teur'], [/euse$/, 'eur'], [/ière$/, 'ier'], [/ère$/, 'er'], [/ande$/, 'and'], [/ante$/, 'ant'], [/ienne$/, 'ien'],
  [/onne$/, 'on'], [/anne$/, 'an'], [/oise$/, 'ois'], [/ée$/, 'é'],
]

const singular = (w: string) => w.replace(/(eur|er|and|ant|on|ien|an|é|e)s$/, '$1')

function masculine(word: string): string {
  if (word in SPECIAL) return SPECIAL[word] ?? word
  const rule = ENDINGS.find(([end]) => end.test(word))
  return rule ? word.replace(rule[0], rule[1]) : word
}

/** Précisions sur le statut, sans effet sur le métier (« notaire royal », « ancien maçon »). */
const DETAILS = words('royal, royale, temporel, spirituel, temporelle, spirituelle, ancien, ancienne')
/** « Maître cordonnier » est cordonnier ; mais le « maître échevin » est une autre charge que l'échevin, et le « maître d'école » un métier entier. */
const RANK = /^(?:maître|maîtresse) (?!échevin|d['’]|(?:de|des|du|en|à|au|aux) )/
/** Compte seulement s'il est écrit seul : « cultivateur propriétaire » est cultivateur. */
const OWNER = 'proprietaire'
const NOT_A_TRADE = words('sans profession, sans, neant, inconnu, inconnue, sire')
/** Métiers souvent écrits à la suite sans rien entre eux : « Brassier Cultivateur ». */
const SIDE_BY_SIDE = words(
  'agriculteur, bourgeois, brassier, cultivateur, fermier, journalier, laboureur, manouvrier, notaire, proprietaire, tisserand, travailleur, vigneron',
)

export interface Trade {
  key: string
  /** au masculin singulier : « cultivateur » */
  name: string
  /** tel qu'écrit, sans les précisions : « cultivatrice » */
  written: string
}

/** Métiers distincts écrits sur une fiche (« Charpentier, puis garde champêtre » en compte deux). */
export function tradesOf(text: string): Trade[] {
  const found = new Map<string, Trade>()
  const add = (raw: string[]) => {
    let written = raw.filter((w) => !DETAILS.has(fold(w))).join(' ')
    written = written.replace(RANK, '')
    if (!/\p{L}/u.test(written) || NOT_A_TRADE.has(fold(written))) return
    const [head, ...rest] = written.split(' ')
    const name = [singular(head), ...rest]
    const male = masculine(name[0])
    // l'adjectif s'accorde : « marchande fruitière » → « marchand fruitier »
    if (male !== name[0] && rest.length === 1) name[1] = masculine(singular(rest[0]))
    name[0] = male
    const key = fold(name.join(' '))
    if (!found.has(key)) found.set(key, { key, name: name.join(' '), written: [singular(head), ...rest].join(' ') })
  }
  const segments = text
    .replace(/\([^)]*\)/g, ' ') // « (1904) », « (?) »
    .split(/[,;/]|\s-\s*|\s(?:puis|et)\s/i)
  for (const segment of segments) {
    const ws = segment
      .trim()
      .replace(/^(?:puis|et)\s+/i, '')
      // le lieu et l'année : « à Cahors », « au Moulin de… », « de Cahors », « en 1569 »
      .replace(/\s(?:(?:à|au|aux|en|dans|chez|de|du)\s(?:la\s|le\s|les\s|l['’])?|d['’])(?=[\p{Lu}\d]).*$/u, '')
      .toLowerCase()
      .replace(/’/g, "'")
      .split(/\s+/)
      .filter(Boolean)
    // « échevin de justice », « échevin d'église »
    if (ws[0] === 'échevin') ws.length = 1
    let current: string[] = []
    ws.forEach((w, i) => {
      const alone = i > 0 && SIDE_BY_SIDE.has(fold(masculine(singular(w)))) && !/^(?:de|des|du|en|à|au|aux|maître|garçon|valet|marchand|marchande|ouvrier|ouvrière|aide|ancien|ancienne)$/.test(ws[i - 1])
      if (alone) {
        add(current)
        current = []
      }
      current.push(w)
    })
    add(current)
  }
  if (found.size > 1) found.delete(OWNER)
  return [...found.values()]
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Métiers les plus fréquents ; une personne compte une fois dans chacun des siens. `forms` : ce qui est écrit sur les fiches. */
export function countTrades(occupations: string[], limit = 10): Count[] {
  interface Group {
    name: string
    count: number
    written: Map<string, number>
    forms: Map<string, Count>
  }
  const groups = new Map<string, Group>()
  for (const raw of occupations) {
    const text = raw.trim().replace(/\s+/g, ' ')
    for (const t of tradesOf(text)) {
      let g = groups.get(t.key)
      if (!g) groups.set(t.key, (g = { name: t.name, count: 0, written: new Map(), forms: new Map() }))
      g.count += 1
      g.written.set(t.written, (g.written.get(t.written) ?? 0) + 1)
      const form = g.forms.get(fold(text)) ?? { label: capitalize(text), count: 0 }
      form.count += 1
      g.forms.set(fold(text), form)
    }
  }
  const byCount = (a: Count, b: Count) => b.count - a.count || a.label.localeCompare(b.label, 'fr')
  return [...groups.values()]
    .map((g) => {
      // un seul mot écrit partout : on le garde (« Lingère », pas « Linger ») ; sinon le masculin, commun à tous
      const label = capitalize(g.written.size === 1 ? [...g.written.keys()][0] : g.name)
      return { label, count: g.count, forms: [...g.forms.values()].sort(byCount) }
    })
    .sort(byCount)
    .slice(0, limit)
}
