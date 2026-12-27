import { parseDate } from './dates'
import { partners, type FamilyIndex } from './family'

/**
 * Pays où une personne a vécu, d'après les lieux écrits dans l'arbre (naissance, mariages, naissances des
 * enfants, décès). Rien n'est demandé en ligne et rien n'est enregistré : c'est une déduction pour l'affichage.
 */

/** Un pays, ou un territoire français qui a longtemps relevé d'un autre pays. */
export type Territory =
  | 'fr'
  /** Moselle, Bas-Rhin et Haut-Rhin : allemands de 1871 à 1918, annexés de 1940 à 1944-1945 */
  | 'am'
  /** Savoie et pays niçois : au roi de Sardaigne jusqu'en 1860 */
  | 'sav'
  /** Algérie : française jusqu'en 1962 */
  | 'alg'
  | 'it'
  | 'lu'
  | 'be'
  | 'de'
  | 'ch'
  | 'es'
  | 'pt'
  | 'pl'
  /** Guadeloupe et Martinique */
  | 'ant'
  | 'ca'
  | 'gb'
  /** reconnu comme étranger, sans repères propres : seulement les repères mondiaux */
  | 'autre'

export const TERRITORY_LABEL: Record<Territory, string> = {
  fr: 'France',
  am: 'Alsace-Moselle',
  sav: 'Savoie et Nice',
  alg: 'Algérie',
  it: 'Italie',
  lu: 'Luxembourg',
  be: 'Belgique',
  de: 'Allemagne',
  ch: 'Suisse',
  es: 'Espagne',
  pt: 'Portugal',
  pl: 'Pologne',
  ant: 'Guadeloupe et Martinique',
  ca: 'Canada',
  gb: 'Royaume-Uni',
  autre: 'Étranger',
}

const IN_TERRITORY: Record<Territory, string> = {
  fr: 'en France',
  am: 'en Alsace-Moselle',
  sav: 'en Savoie ou dans le pays niçois',
  alg: 'en Algérie',
  it: 'en Italie',
  lu: 'au Luxembourg',
  be: 'en Belgique',
  de: 'en Allemagne',
  ch: 'en Suisse',
  es: 'en Espagne',
  pt: 'au Portugal',
  pl: 'en Pologne',
  ant: 'en Guadeloupe ou en Martinique',
  ca: 'au Canada',
  gb: 'au Royaume-Uni',
  autre: 'à l’étranger',
}

const names = (territory: Territory, list: string) => list.split(',').map((n) => [n.trim(), territory] as const)

/** Noms de pays : reconnus aussi à la fin d'un morceau (« Grevenmacher LUXEMBOURG »). */
const COUNTRIES = new Map<string, Territory>([
  ...names('fr', 'france, fra, fr'),
  ...names('it', 'italie, italia, italy'),
  ...names('lu', 'luxembourg, luxemburg, letzebuerg'),
  ...names('be', 'belgique, belgie, belgium'),
  ...names('de', 'allemagne, deutschland, germany, prusse'),
  ...names('ch', 'suisse, schweiz, svizzera, switzerland'),
  ...names('es', 'espagne, espana, spain'),
  ...names('pt', 'portugal'),
  ...names('pl', 'pologne, polska, poland'),
  ...names('alg', 'algerie'),
  ...names('ca', 'canada, quebec'),
  ...names('gb', 'angleterre, royaume-uni, grande-bretagne, ecosse'),
  ...names(
    'autre',
    `irlande, pays-bas, hollande, autriche, hongrie, tchequie,
    tchecoslovaquie, slovaquie, slovenie, croatie, serbie, yougoslavie, roumanie, bulgarie, grece, turquie, russie, urss,
    ukraine, bielorussie, lituanie, lettonie, estonie, suede, norvege, danemark, finlande, malte, etats-unis, usa,
    mexique, bresil, argentine, chili, uruguay, perou, colombie, maroc, tunisie, egypte, liban, syrie,
    armenie, israel, senegal, cameroun, madagascar, vietnam, viet nam, cambodge, laos, chine, japon, inde, australie`,
  ),
])

/** Régions, provinces et départements : reconnus seulement s'ils forment tout le morceau (« (Piémont) »). */
export const REGIONS = new Map<string, Territory>([
  ...names('am', 'moselle, bas-rhin, haut-rhin, alsace, alsace-moselle'),
  ...names('sav', 'savoie, haute-savoie, nice'),
  ...names('alg', 'alger, oran, constantine'),
  ...names('ant', 'guadeloupe, martinique'),
  ...names(
    'it',
    `piemont, piemonte, lombardie, lombardia, ligurie, liguria, venetie, veneto, frioul, toscane, toscana, emilie-romagne,
    emilia-romagna, ombrie, umbria, marches, latium, lazio, abruzzes, abruzzo, campanie, campania, pouilles, puglia,
    basilicate, basilicata, calabre, calabria, sicile, sicilia, sardaigne, sardegna, val d'aoste, vallee d'aoste, turin,
    torino, verceil, vercelli, novare, novara, coni, cuneo, milan, milano, bergame, bergamo, genes, genova, venise,
    venezia, naples, napoli, rome, roma`,
  ),
  ...names('de', 'baviere, bayern, sarre, saarland, bade, wurtemberg, rhenanie, hesse, saxe, westphalie, palatinat'),
  ...names('es', 'catalogne, cataluna, andalousie, andalucia, aragon, asturies, galice, navarre, pays basque espagnol'),
  ...names('be', 'wallonie, province de luxembourg, prov de luxembourg'),
  ...names(
    'fr',
    `ain, aisne, allier, alpes-de-haute-provence, basses-alpes, hautes-alpes, alpes-maritimes, ardeche, ardennes, ariege,
    aube, aude, aveyron, bouches-du-rhone, calvados, cantal, charente, charente-maritime, charente-inferieure, cher,
    correze, corse, corse-du-sud, haute-corse, cote-d'or, cotes-d'armor, cotes-du-nord, creuse, dordogne, doubs, drome,
    eure, eure-et-loir, finistere, gard, haute-garonne, gers, gironde, herault, ille-et-vilaine, indre, indre-et-loire,
    isere, jura, landes, loir-et-cher, loire, haute-loire, loire-atlantique, loire-inferieure, loiret, lot,
    lot-et-garonne, lozere, maine-et-loire, manche, marne, haute-marne, mayenne, meurthe-et-moselle, meurthe, meuse,
    morbihan, nievre, nord, oise, orne, pas-de-calais, puy-de-dome, pyrenees-atlantiques, basses-pyrenees,
    hautes-pyrenees, pyrenees-orientales, rhone, haute-saone, saone-et-loire, sarthe, paris, seine, seine-maritime,
    seine-inferieure, seine-et-marne, yvelines, seine-et-oise, deux-sevres, somme, tarn, tarn-et-garonne, var, vaucluse,
    vendee, vienne, haute-vienne, vosges, yonne, territoire de belfort, essonne, hauts-de-seine, seine-saint-denis,
    val-de-marne, val-d'oise, guyane, reunion, la reunion, mayotte`,
  ),
].map(([name, t]) => [name.replace(/\s+/g, ' ').replace(/-/g, ' '), t]))

export const PREFIX = /^(?:province|prov|region|royaume|grand duche|canton|republique|empire|departement) (?:de la |de l'|du |des |de |d'|di )/
/** « place d'Italie », « rue de Belgique » : le pays n'est qu'un nom de rue. */
const PREPOSITION = /(?:^|\s)(?:de|du|des|la|l|d|en)$|(?:d'|l')$/

/** Minuscules, sans accents, tirets rendus par des espaces (la liste des pays est comparée de la même façon). */
export const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc`´]/g, "'")
    .replace(/[-\u2010-\u2015.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export const COUNTRY_BY_NAME = new Map([...COUNTRIES].map(([name, t]) => [plain(name), t]))

export function segmentsOf(place: string): string[] {
  return place
    .split(/[,;()[\]/]|\s[-\u2010-\u2015]\s/)
    .flatMap((s) => {
      // écriture de certains arbres en ligne : « Buchy-Moselle-Lorraine-France »
      const parts = s.trim().split('-')
      const last = COUNTRY_BY_NAME.get(plain(parts[parts.length - 1]))
      return parts.length > 2 && last && !PREPOSITION.test(plain(parts[parts.length - 2])) ? parts : [s]
    })
    .map(plain)
    .filter(Boolean)
}

function segmentTerritory(segment: string): Territory | null {
  const whole = REGIONS.get(segment) ?? COUNTRY_BY_NAME.get(segment)
  if (whole) return whole
  if (/^paris \S+$/.test(segment)) return 'fr'
  const bare = segment.replace(PREFIX, '')
  if (bare !== segment) return REGIONS.get(bare) ?? COUNTRY_BY_NAME.get(bare) ?? null
  const words = segment.split(' ')
  for (const n of [1, 2]) {
    if (words.length <= n) break
    const before = words.slice(0, -n).join(' ')
    const end = words.slice(-n).join(' ')
    // « fr » et « fra » trop courts pour être cherchés dans une phrase ; « d'italie » reste d'un seul tenant
    const t = end.length > 3 ? COUNTRY_BY_NAME.get(end) : undefined
    if (t && !PREPOSITION.test(before)) return t
  }
  // « Luxembourg ville », « Belgique W »
  if (words.length === 2 && words[1].length <= 5 && words[0].length > 3) return COUNTRY_BY_NAME.get(words[0]) ?? null
  return null
}

/** Pays écrit dans un nom de lieu, ou null si le texte ne permet pas de le dire. */
export function territoryOf(place: string): Territory | null {
  const segments = segmentsOf(place)
  // une ville seule en tête (« Rome (Lot) ») ne l'emporte pas sur la précision qui la suit
  const found = segments.map(segmentTerritory)
  const tail = found.slice(1).filter((t): t is Territory => t !== null)
  const all = tail.length ? tail : found.filter((t): t is Territory => t !== null)
  if (!all.length) return null
  const foreign = all.filter((t) => t !== 'fr' && t !== 'am' && t !== 'sav' && t !== 'ant')
  if (all.includes('am') && foreign.every((t) => t === 'de')) return 'am'
  if (all.includes('sav') && foreign.every((t) => t === 'it')) return 'sav'
  if (all.includes('ant') && !foreign.length) return 'ant'
  if (found[0] === 'sav' && all.every((t) => t === 'fr')) return 'sav'
  return foreign[foreign.length - 1] ?? all[0]
}

const learnedCache = new WeakMap<FamilyIndex, Map<string, Territory | null>>()

/** « Grevenmacher » tout court est au Luxembourg si l'arbre écrit ailleurs « Grevenmacher (Luxembourg) ». */
function learned(index: FamilyIndex): Map<string, Territory | null> {
  let map = learnedCache.get(index)
  if (map) return map
  map = new Map()
  const places = new Set<string>()
  for (const p of index.byId.values()) places.add(p.birth_place).add(p.death_place)
  for (const list of index.unionsOf.values()) for (const u of list) places.add(u.place)
  for (const list of index.homesOf.values()) for (const r of list) places.add(r.place)
  for (const place of places) {
    const t = territoryOf(place)
    const town = segmentsOf(place)[0]
    if (!t || !town) continue
    // même nom dans deux pays : on ne tranche pas
    map.set(town, map.has(town) && map.get(town) !== t ? null : t)
  }
  learnedCache.set(index, map)
  return map
}

/** Période de la vie passée dans un pays ; deux pays quand la date du départ n'est pas connue. */
export interface Stay {
  from: number
  to: number
  territories: Territory[]
}

/** Remplace un territoire par le pays dont il relève quand la vie se passe entièrement avant ou après le changement. */
function simplify(t: Territory, from: number, to: number): Territory {
  if (t === 'am' && (to < 1871 || from > 1945)) return 'fr'
  if (t === 'sav' && from > 1860) return 'fr'
  if (t === 'alg' && to <= 1962) return 'fr'
  return t
}

/** Pays successifs d'une personne entre deux années (toute la vie en France si aucun lieu ne dit le contraire). */
export function staysOf(index: FamilyIndex, personId: string, from: number, to: number): Stay[] {
  const towns = learned(index)
  const resolve = (place: string) => territoryOf(place) ?? towns.get(segmentsOf(place)[0] ?? '') ?? null

  const pointsOf = (id: string) => {
    const points: Array<{ year: number; order: number; territory: Territory }> = []
    const add = (date: string, place: string, fallback: number | null = null) => {
      const territory = resolve(place)
      const d = parseDate(date)
      const year = d.year ?? fallback
      if (!territory || year === null || year < from || year > to) return
      points.push({ year, order: (d.month ?? 0) * 40 + (d.day ?? 0), territory: simplify(territory, from, to) })
    }
    const p = index.byId.get(id)
    if (!p) return points
    add(p.birth_date, p.birth_place, from)
    for (const u of index.unionsOf.get(id) ?? []) add(u.date, u.place)
    for (const c of index.childrenOf.get(id) ?? []) {
      const child = index.byId.get(c)
      if (child) add(child.birth_date, child.birth_place)
    }
    for (const r of index.homesOf.get(id) ?? []) add(r.date, r.place)
    add(p.death_date, p.death_place)
    // décès sans date : le lieu ne sert que si c'est le seul connu (sinon il ferait croire à un départ daté)
    if (!points.length) add('', p.death_place, to)
    // arrivée en Alsace-Moselle après 1945 : plus rien ne la distingue du reste de la France
    if (points.every((x) => x.territory !== 'am' || x.year > 1945)) for (const x of points) if (x.territory === 'am') x.territory = 'fr'
    return points.sort((a, b) => a.year - b.year || a.order - b.order)
  }

  let points = pointsOf(personId)
  // aucun lieu pour cette personne : ceux de ses parents, puis de ses conjoints, pendant sa vie
  if (!points.length) points = (index.parentsOf.get(personId) ?? []).flatMap(pointsOf).sort((a, b) => a.year - b.year)
  if (!points.length) points = partners(index, personId).flatMap(pointsOf).sort((a, b) => a.year - b.year)
  if (!points.length) return [{ from, to, territories: ['fr'] }]

  const stays: Stay[] = []
  let current: Stay = { from, to, territories: [points[0].territory] }
  let last = points[0].year
  for (const pt of points) {
    if (pt.territory !== current.territories[0]) {
      current.to = last
      stays.push(current)
      if (pt.year - last > 1) stays.push({ from: last + 1, to: pt.year - 1, territories: [current.territories[0], pt.territory] })
      current = { from: pt.year, to, territories: [pt.territory] }
    }
    last = pt.year
  }
  stays.push(current)
  return stays
}

/** Phrase qui explique le choix des repères ; vide quand toute la vie se passe en France. */
export function describeStays(stays: Stay[]): string {
  const sure = stays.filter((s) => s.territories.length === 1)
  const distinct = [...new Set(sure.map((s) => s.territories[0]))]
  if (distinct.every((t) => t === 'fr')) return ''
  const intro = 'Événements choisis d’après les lieux connus de sa vie : '
  if (sure.length === 1) return `${intro}${IN_TERRITORY[distinct[0]]}.`
  const both = stays.some((s) => s.territories.length > 1)
  const unsure = both ? ' Date du départ inconnue : entre-temps, les événements des deux sont affichés.' : ''
  if (sure.length > 3) return `${intro}${distinct.map((t) => IN_TERRITORY[t]).join(', ')}.${unsure}`
  const steps = sure.map((s, i) =>
    i === sure.length - 1
      ? `${IN_TERRITORY[s.territories[0]]} à partir de ${s.from}`
      : `${IN_TERRITORY[s.territories[0]]} ${i === 0 ? `jusqu’en ${s.to}` : s.from === s.to ? `en ${s.from}` : `de ${s.from} à ${s.to}`}`,
  )
  return `${intro}${steps.join(', puis ')}.${unsure}`
}
