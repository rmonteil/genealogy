import { parseDate } from './dates'
import { tradesOf } from './occupations'
import { ageAtDeath } from './stats'
import type { Highlight, Person, TreeData } from './types'

/**
 * Personnes remarquables : qui mettre en avant, et pourquoi.
 *
 * L'application repère d'elle-même ce qui est écrit clairement sur les fiches ; rien n'est enregistré. Un indice
 * moins clair (« ancien maire » au milieu d'une note, un métier que personne d'autre n'exerce) n'est qu'une
 * proposition. Ce que l'on ajoute ou retire à la main (`Highlight`, src-tauri/src/highlights.rs) l'emporte toujours.
 *
 * Un nom ne prouve rien (« de », « Lemaire ») : seuls le métier, les dates, le lien Wikipédia et les notes comptent.
 */
export type ReasonKey = 'combat' | 'charge' | 'metier' | 'connu' | 'longevite' | 'destin'

export interface Reason {
  key: ReasonKey
  label: string
  /** ce que l'on y trouve, pour choisir */
  help: string
}

/** Dans l'ordre de l'écran. Une nouvelle raison s'ajoute ici, et son icône dans RemarkablePage. */
export const REASONS: Reason[] = [
  { key: 'combat', label: 'Soldats et combattants', help: 'A fait une guerre, ou a été militaire' },
  { key: 'charge', label: 'Maires et notables', help: 'Maire, échevin, notaire, noble, élu…' },
  { key: 'metier', label: 'Métiers hors du commun', help: 'Chirurgien, artiste, journaliste…' },
  { key: 'connu', label: 'Personnes célèbres', help: 'A une page Wikipédia, ou a laissé un nom' },
  { key: 'longevite', label: 'Vies très longues', help: 'A vécu 95 ans ou plus' },
  { key: 'destin', label: 'Destins particuliers', help: 'Une aventure, un départ, un exploit…' },
]

export const reasonLabel = (key: string) => REASONS.find((r) => r.key === key)?.label ?? 'Autres raisons'

/** Ce que dit la fiche elle-même de la preuve : un souvenir, ou un acte pas encore relu. */
export type Certainty = '' | 'famille' | 'a-verifier'

export interface Finding {
  person: Person
  reason: string
  /** pourquoi, en une phrase */
  text: string
  certainty: Certainty
  /** ce que l'application trouve elle-même sur la fiche ; vide si la personne n'est là que par un choix */
  detected: string
}

export interface Remarkable extends Finding {
  /** choisie ou réécrite à la main */
  manual: boolean
}

export interface Remarkables {
  shown: Remarkable[]
  /** indices à confirmer */
  suggestions: Finding[]
  /** retirées à la main */
  hidden: Finding[]
}

export const LONG_LIFE = 95
/** En dessous, « le seul à exercer ce métier » ne veut rien dire. */
const ENOUGH_TRADES = 30

const words = (list: string) => list.split(',').map((w) => w.trim())
const starts = (list: string) => new RegExp(`^(?:${words(list).join('|')})(?= |$)`)

const SOLDIER = starts(
  'soldat, militaire, grenadier, canonnier, artilleur, hussard, cuirassier, fantassin, tirailleur, zouave, voltigeur, mousquetaire, caporal, sergent-major, adjudant, lieutenant, capitaine, colonel, general, amiral, marechal des logis, marechal de france, marechal de camp, garde des consuls, garde imperial, garde du corps, resistant',
)
/** « Capitaine de navire », « lieutenant de louveterie » : pas des soldats. */
const NOT_SOLDIER = /^(?:capitaine|lieutenant)s? (?:de navire|de bateau|de peche|au long cours|marin|de louveterie|du bailliage|criminel|civil|particulier)/
const NOTABLE = starts(
  "maire, adjoint au maire, echevin, maitre echevin, consul, syndic, depute, senateur, ministre, prefet, sous-prefet, conseiller municipal, conseiller general, conseiller du roi, conseiller d'etat, juge, magistrat, procureur, bailli, viguier, seigneur, ecuyer, chevalier, duc, marquis, comte, vicomte, baron, notaire, ambassadeur, eveque, chanoine",
)
const UNCOMMON = starts(
  "chirurgien, medecin, docteur, officier de sante, apothicaire, pharmacien, sage-femme, avocat, avoue, geometre, expert geometre, arpenteur, feudiste, architecte, ingenieur, artiste, sculpteur, artiste peintre, musicien, compositeur, comedien, acteur, danseur, chanteur, ecrivain, poete, journaliste, photographe, imprimeur, libraire, orfevre, luthier, facteur d'orgues, armurier, astronome, professeur, explorateur, navigateur, corsaire, capitaine de navire, capitaine au long cours, aviateur, pilote, bourreau, pretre, cure, missionnaire, religieux, verrier",
)
/** Métiers de tous les jours : même exercés par une seule personne de l'arbre, ils ne sont pas proposés. */
const EVERYDAY = starts(
  'cultivateur, agriculteur, laboureur, paysan, journalier, manouvrier, manoeuvre, brassier, travailleur, fermier, metayer, proprietaire, bourgeois, rentier, marchand, negociant, commercant, epicier, tisserand, fileur, meunier, sabotier, cordonnier, couturier, linger, lingere, blanchisseur, menuisier, charpentier, macon, tailleur, forgeron, marechal, marechal-ferrant, bucheron, vigneron, jardinier, aubergiste, cabaretier, boulanger, boucher, domestique, servant, valet, berger, ouvrier, employe, commis, garcon, comptable, cuisinier, vitrier, mineur, menagere, fromager, charretier, roulier, tonnelier, couvreur, platrier, peintre, serrurier, mecanicien, electricien, machiniste, chauffeur, secretaire, vendeur, retraite, buraliste, facteur, instituteur, infirmier, garde',
)

const WAR =
  /^\s*((?:(?:premi[èe]re|seconde|deuxi[èe]me|grande)\s+guerre(?:\s+mondiale)?|guerres?\s+(?:de|d['’]|des|du|franco)[^:.,(]*|arm[ée]es?\s+(?:de\s+napol[ée]on|imp[ée]riale|fran[çc]aise)|campagnes?\s+(?:de|d['’]|des|du)[^:.,(]*)(?:\s*\([^)]*\))?)\s*((?:,[^:.]*)?)\s*[:.]\s*(.*)$/i
const SERVICE = /^\s*(service militaire)\s*((?:,[^:.]*)?)\s*[:.]\s*(.*)$/i
/** Il n'y est pas allé, ou on ne sait pas. */
const NOT_THERE = /^inconnue?\b|exempt[ée]|r[ée]form[ée]\b|n['’](?:a|y a|est|y est) (?:pas|jamais) (?:fait|combattu|été|particip|all|parti)|\baucune? (?:trace|preuve|service)/i
const TOO_YOUNG = /trop (?:jeune|âgée?|vieux|vieille)/i

/** Indices en plein texte : ils peuvent parler d'un témoin ou d'un parent, donc proposés seulement. */
const CLUES: Array<[ReasonKey, RegExp]> = [
  ['combat', /\bmort(?:e)? pour la france\b|\bcroix de guerre\b|\bm[ée]daille militaire\b|\bancien (?:soldat|militaire|combattant|officier d['’ea])|\bprisonni[eè]re? de guerre\b|\ba fait la guerre\b|\br[ée]sistante?\b|\bd[ée]port[ée]e?\b/i],
  ['charge', /\bl[ée]gion d['’]honneur\b|\bancien(?:ne)? (?:maire|notaire|juge|[ée]chevin|syndic)\b|\b(?:fut|est|[ée]t[ée]|[ée]tait|[ée]lue?|devenue?|devient) (?:le |la )?(?:maire|notaire|d[ée]put[ée]e?|consul|syndic)\b|\banobli/i],
]

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** « Sépulture PROUVÉE : mort à… » : l'état de la preuve est déjà montré à part. */
const withoutStatus = (s: string) => capitalize(s.replace(/^[^:«]{0,60}\bPROUV[ÉE]+S?(?![\p{L}])[^:«]{0,30}:\s*/u, ''))
/** Première phrase ; « J. Martin » et « 1914. » en fin de texte ne coupent pas mal. */
const firstSentence = (s: string) => (/^(.*?[^\s\p{Lu}])\.(?=\s+[«\p{Lu}]|\s*$)/u.exec(s)?.[1] ?? s).trim()

/** Coupe à un mot entier : une phrase doit tenir sur une carte. */
export function shorten(s: string, max = 260): string {
  const t = s.trim()
  if (t.length <= max) return t
  return `${t.slice(0, t.lastIndexOf(' ', max)).replace(/[\s,;:]+$/, '')}…`
}

function certaintyOf(line: string, qualifier: string): Certainty {
  if (/selon la famille|selon la l[ée]gende|t[ée]moignage|d['’]apr[èe]s la famille/i.test(qualifier)) return 'famille'
  if (/lu par (?:claude|l['’]ia)[^.]*v[ée]rifier|probable|suppos/i.test(`${qualifier} ${line}`)) return 'a-verifier'
  return ''
}

interface Clue {
  reason: ReasonKey
  text: string
  certainty: Certainty
  sure: boolean
}

/** Guerres et charges écrites dans les notes. */
function fromNotes(notes: string): Clue[] {
  const found: Clue[] = []
  const lines = notes.split('\n')
  for (const line of lines) {
    const war = WAR.exec(line)
    const m = war ?? SERVICE.exec(line)
    if (!m) continue
    const [, heading, qualifier, rest] = m
    const detail = firstSentence(rest)
    if (NOT_THERE.test(detail) || (war && TOO_YOUNG.test(detail))) continue
    // « Guerre d'Algérie, selon la famille. Né en 1940… » : la suite ne raconte pas la guerre
    const told = line.slice(line.indexOf(qualifier) + qualifier.length).trimStart().startsWith(':')
    const text = shorten(told && detail ? `${heading.trim()} : ${detail}` : heading.trim())
    found.push({ reason: 'combat', text: capitalize(text), certainty: certaintyOf(line, qualifier), sure: Boolean(war) })
  }
  for (const [reason, clue] of CLUES) {
    if (found.some((f) => f.reason === reason)) continue
    const line = lines.find((l) => clue.test(l) && !NOT_THERE.test(l))
    if (!line) continue
    const at = clue.exec(line)!.index
    // la phrase qui contient l'indice
    const from = Math.max(line.lastIndexOf('. ', at) + 1, at - 120, 0)
    const start = from > 0 && line[from - 1] !== '.' ? line.indexOf(' ', from) + 1 : from
    found.push({ reason, text: `${start > 0 && line[start - 1] !== '.' ? '…' : ''}${shorten(firstSentence(start > 0 ? line.slice(start).trim() : withoutStatus(line.trim())))}`, certainty: certaintyOf(line, ''), sure: false })
  }
  return found
}

function fromTrade(person: Person, holders: Map<string, number>, enough: boolean): Clue[] {
  const text = shorten(capitalize(person.occupation.trim().replace(/\s+/g, ' ')))
  const keys = tradesOf(person.occupation).map((t) => t.key)
  const found: Clue[] = []
  const add = (reason: ReasonKey, sure: boolean) => found.push({ reason, text, certainty: '', sure })
  if (keys.some((k) => SOLDIER.test(k) && !NOT_SOLDIER.test(k))) add('combat', true)
  if (keys.some((k) => NOTABLE.test(k))) add('charge', true)
  if (keys.some((k) => UNCOMMON.test(k))) add('metier', true)
  else if (!found.length && enough && keys.some((k) => holders.get(k) === 1 && !EVERYDAY.test(k))) add('metier', false)
  return found
}

function fromDates(person: Person): Clue[] {
  const age = ageAtDeath(person)
  if (age === null || age < LONG_LIFE) return []
  const [b, d] = [parseDate(person.birth_date), parseDate(person.death_date)]
  // une année incertaine peut ajouter dix ans
  if (b.approx || d.approx) return []
  return [{ reason: 'longevite', text: `A vécu ${age} ans, de ${b.year} à ${d.year}`, certainty: '', sure: true }]
}

export function findRemarkables(data: Pick<TreeData, 'persons' | 'highlights'>): Remarkables {
  const holders = new Map<string, number>()
  let withTrade = 0
  for (const p of data.persons) {
    const trades = tradesOf(p.occupation)
    if (trades.length) withTrade += 1
    for (const t of trades) holders.set(t.key, (holders.get(t.key) ?? 0) + 1)
  }
  const choices = new Map<string, Highlight[]>()
  for (const h of data.highlights ?? []) choices.set(h.person_id, [...(choices.get(h.person_id) ?? []), h])

  const out: Remarkables = { shown: [], suggestions: [], hidden: [] }
  for (const person of data.persons) {
    const clues = [
      ...fromNotes(person.notes),
      ...fromTrade(person, holders, withTrade >= ENOUGH_TRADES),
      ...fromDates(person),
      ...(person.wikipedia_url.trim() ? [{ reason: 'connu' as const, text: capitalize(person.occupation.trim()) || 'A une page Wikipédia', certainty: '' as const, sure: true }] : []),
    ]
    // plusieurs indices pour une même raison (deux guerres, un métier et une note) : une seule carte
    const byReason = new Map<string, Clue>()
    for (const c of clues) {
      const known = byReason.get(c.reason)
      if (!known || (c.sure && !known.sure)) byReason.set(c.reason, c)
      else if (c.sure && known.sure) byReason.set(c.reason, { ...known, text: shorten(`${known.text}. ${c.text}`, 320), certainty: known.certainty || c.certainty })
    }
    const mine = choices.get(person.id) ?? []
    for (const h of mine) {
      const clue = byReason.get(h.reason)
      const finding = { person, reason: h.reason, text: h.text || clue?.text || '', certainty: clue?.certainty ?? '', detected: clue?.text ?? '' }
      if (h.hidden) out.hidden.push(finding)
      else out.shown.push({ ...finding, manual: true })
    }
    for (const c of byReason.values()) {
      if (mine.some((h) => h.reason === c.reason)) continue
      const finding = { person, reason: c.reason, text: c.text, certainty: c.certainty, detected: c.text }
      if (c.sure) out.shown.push({ ...finding, manual: false })
      else out.suggestions.push(finding)
    }
  }
  const year = (f: Finding) => parseDate(f.person.birth_date).year ?? parseDate(f.person.death_date).year ?? 9999
  const oldestFirst = (a: Finding, b: Finding) => year(a) - year(b)
  out.shown.sort(oldestFirst)
  out.suggestions.sort(oldestFirst)
  out.hidden.sort(oldestFirst)
  return out
}
