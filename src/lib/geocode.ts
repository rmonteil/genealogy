import type { Place, PlaceHit, PlacePrecision } from './api'
import { COUNTRY_BY_NAME, PREFIX, REGIONS, plain, segmentsOf, type Territory } from './countries'

/**
 * Où se trouve un lieu écrit librement dans l'arbre ? Le texte est découpé (hameau, commune, région, pays),
 * puis cherché du plus précis au plus large, toujours dans le pays et la région écrits : un hameau introuvable
 * se place sur sa commune, jamais sur un homonyme de l'autre bout du monde.
 * Les recherches elles-mêmes et leur cache sont dans src-tauri/src/places.rs.
 */

/** À augmenter quand la recherche s'améliore : les positions automatiques douteuses sont alors cherchées de nouveau. */
export const GEOCODE_METHOD = 1

export interface ParsedPlace {
  /** communes possibles, dans l'ordre du texte */
  towns: string[]
  /** hameau, lieu-dit ou adresse à l'intérieur de la commune */
  spots: string[]
  /** département, province ou région (« lot », « turin ») */
  region: string | null
  /** codes des pays possibles (« it ») ; vide si le texte n'en dit rien */
  countries: string[]
}

const TERRITORY_CODE: Partial<Record<Territory, string>> = {
  fr: 'fr', am: 'fr', sav: 'fr', alg: 'dz', it: 'it', lu: 'lu', be: 'be', de: 'de', ch: 'ch', es: 'es', pt: 'pt', pl: 'pl', ant: 'fr', ca: 'ca', gb: 'gb',
}

/** Pays rangés sous « autre » dans countries.ts, et anciens États. */
const OTHER_CODES: Record<string, string> = {
  prusse: 'de,pl', angleterre: 'gb', 'royaume uni': 'gb', 'grande bretagne': 'gb', ecosse: 'gb', irlande: 'ie,gb', 'pays bas': 'nl',
  hollande: 'nl', autriche: 'at', hongrie: 'hu', tchequie: 'cz', tchecoslovaquie: 'cz,sk', slovaquie: 'sk', slovenie: 'si', croatie: 'hr',
  serbie: 'rs', yougoslavie: 'rs,hr,si,ba,mk,me', roumanie: 'ro', bulgarie: 'bg', grece: 'gr', turquie: 'tr', russie: 'ru', ukraine: 'ua',
  bielorussie: 'by', lituanie: 'lt', lettonie: 'lv', estonie: 'ee', suede: 'se', norvege: 'no', danemark: 'dk', finlande: 'fi', malte: 'mt',
  'etats unis': 'us', usa: 'us', canada: 'ca', quebec: 'ca', mexique: 'mx', bresil: 'br', argentine: 'ar', chili: 'cl', uruguay: 'uy',
  perou: 'pe', colombie: 'co', maroc: 'ma', tunisie: 'tn', egypte: 'eg', liban: 'lb', syrie: 'sy', armenie: 'am', israel: 'il',
  senegal: 'sn', cameroun: 'cm', madagascar: 'mg', vietnam: 'vn', 'viet nam': 'vn', cambodge: 'kh', laos: 'la', chine: 'cn', japon: 'jp',
  inde: 'in', australie: 'au',
}

function countryCodes(name: string): string[] | null {
  const t = COUNTRY_BY_NAME.get(name)
  if (!t) return null
  const codes = OTHER_CODES[name] ?? TERRITORY_CODE[t]
  return codes ? codes.split(',') : []
}

/** Provinces historiques et abréviations : situent en France, sans pouvoir être vérifiées sur une carte d'aujourd'hui. */
const FRENCH_WORDS = new Set(
  `lorraine, lor, f, quercy, rouergue, gascogne, guyenne, bretagne, normandie, picardie, champagne, bourgogne, franche comte, auvergne,
  limousin, perigord, poitou, anjou, touraine, berry, languedoc, roussillon, provence, dauphine, artois, flandre, bearn, ile de france,
  occitanie, grand est, hauts de france, nouvelle aquitaine, aquitaine, midi pyrenees, centre val de loire, pays de la loire`
    .split(',')
    .map((s) => s.trim().replace(/\s+/g, ' ')),
)

/** Noms d'aujourd'hui des régions renommées, découpées ou écrites dans une autre langue. */
const REGION_NOW: Record<string, string[]> = {
  seine: ['paris', 'hauts de seine', 'seine saint denis', 'val de marne'],
  'seine et oise': ['yvelines', "val d'oise", 'essonne', 'hauts de seine', 'seine saint denis', 'val de marne'],
  meurthe: ['meurthe et moselle', 'moselle'],
  'seine inferieure': ['seine maritime'],
  'loire inferieure': ['loire atlantique'],
  'charente inferieure': ['charente maritime'],
  'basses alpes': ['alpes de haute provence'],
  'basses pyrenees': ['pyrenees atlantiques'],
  'cotes du nord': ["cotes d'armor"],
  corse: ['corse', 'corse du sud', 'haute corse'],
  rhone: ['rhone', 'metropole de lyon'],
  alsace: ['bas rhin', 'haut rhin'],
  'alsace moselle': ['bas rhin', 'haut rhin', 'moselle'],
  savoie: ['savoie', 'haute savoie'],
  reunion: ['la reunion'],
}
for (const pair of [
  'piemont/piemonte', 'lombardie/lombardia', 'ligurie/liguria', 'venetie/veneto', 'toscane/toscana', 'ombrie/umbria', 'latium/lazio',
  'emilie romagne/emilia romagna', 'abruzzes/abruzzo', 'campanie/campania', 'pouilles/puglia', 'basilicate/basilicata',
  'calabre/calabria', 'sicile/sicilia', 'sardaigne/sardegna', 'turin/torino', 'verceil/vercelli', 'novare/novara', 'coni/cuneo',
  'milan/milano', 'bergame/bergamo', 'genes/genova', 'venise/venezia', 'naples/napoli', 'rome/roma',
  "val d'aoste/vallee d'aoste", 'baviere/bayern', 'sarre/saarland', 'catalogne/cataluna', 'andalousie/andalucia',
]) {
  const names = pair.split('/')
  for (const n of names) REGION_NOW[n] = names
}

/** « hameau Bosco », « lieu-dit Lafon », « village des Tilleuls » : le mot générique empêche de trouver le lieu. */
const SPOT_WORD = /^(?:hameau|lieu ?dit|village|quartier|ecart)s? (?:de la |de l'|du |des |de |d')?(?=.)/
/** Lieux-dits qui gardent leur nom entier, et adresses. */
const SPOT = /^(?:(?:moulin|ferme|chateau|mas|domaine|abbaye) (?:de|du|des|d'|la|neuf)|\d+ ?(?:bis|ter)?,? |(?:rue|avenue|boulevard|place|impasse|chemin|route|faubourg|quai) )/
/** « Paris 5e », « Paris-IVème » */
const PARIS = /^paris (\d{1,2}|[ivx]+) ?(?:er|e|eme)?(?: arrondissement| arr)?$/
const ROMAN = 'i,ii,iii,iv,v,vi,vii,viii,ix,x,xi,xii,xiii,xiv,xv,xvi,xvii,xviii,xix,xx'.split(',')
const PARISH = /^paroisse\b/
/** Remarques qui ne sont pas des lieux : « en maison de retraite », « son domicile ». */
const REMARK = /^(?:en|son|sa|chez|natif|native|domicile|a son|au domicile|inconnu|lieu inconnu|auj|aujourd'hui)\b/

export function parsePlace(name: string): ParsedPlace {
  const out: ParsedPlace = { towns: [], spots: [], region: null, countries: [] }
  const text = name
    .replace(/\[[^\]]*\]/g, ' ') // « [?] », « [natif de…] »
    .replace(/(\S)\(-/g, '$1-') // « Saint-Martin(-Labouval) »
    .replace(/[«»"?]/g, ' ')
  let regionCodes: string[] | null = null
  const setRegion = (region: string) => {
    if (out.region) return
    out.region = region.replace(PREFIX, '')
    const code = TERRITORY_CODE[REGIONS.get(region)!]
    regionCodes = code ? [code] : null
  }
  const setCountry = (codes: string[]) => {
    if (!out.countries.length) out.countries = codes
  }
  segmentsOf(text).forEach((raw, i) => {
    let seg = raw
    // numéro de département ou code postal : « Toul 54 »
    const digits = seg.match(/^(.*\D) (\d{2}|\d{5})$/)
    if (digits) {
      seg = digits[1].trim()
      setCountry(['fr'])
    }
    if (i > 0) {
      const auj = seg.match(/^auj(?:ourd'hui)? (.*)$/)
      if (auj && REGIONS.has(auj[1])) {
        out.region = null
        return setRegion(auj[1])
      }
      if (REMARK.test(seg) || /^(?:canton|arrondissement|district) /.test(seg)) return
      const bare = seg.replace(PREFIX, '')
      const region = REGIONS.has(seg) ? seg : REGIONS.has(bare) ? bare : null
      if (region) return setRegion(region)
      if (FRENCH_WORDS.has(seg)) return setCountry(['fr'])
    }
    const whole = countryCodes(seg)
    if (whole) return setCountry(whole)
    // « echternach luxembourg », « luxembourg ville », « belgique w »
    const words = seg.split(' ')
    for (const n of [1, 2]) {
      if (words.length <= n) break
      const end = words.slice(-n).join(' ')
      const codes = end.length > 3 ? countryCodes(end) : null
      if (codes && !/(?:^|\s)(?:de|du|des|la|l|d|en|rue|place|avenue)$/.test(words.slice(0, -n).join(' '))) {
        setCountry(codes)
        seg = words.slice(0, -n).join(' ')
        break
      }
    }
    if (words.length === 2 && countryCodes(words[0]) && words[0].length > 3 && words[1].length <= 5) {
      setCountry(countryCodes(words[0])!)
      if (words[1] !== 'ville') return
      seg = words[0]
    }
    if (PARISH.test(seg)) return // la commune suffit
    const district = seg.match(PARIS)
    if (district) {
      const n = /^\d/.test(district[1]) ? Number(district[1]) : ROMAN.indexOf(district[1]) + 1
      setCountry(['fr'])
      out.towns.push('paris')
      if (n > 0) out.spots.push(`paris ${n}${n === 1 ? 'er' : 'e'} arrondissement`)
      return
    }
    if (SPOT_WORD.test(seg)) out.spots.push(seg.replace(SPOT_WORD, ''))
    else if (SPOT.test(seg)) out.spots.push(seg)
    else out.towns.push(...seg.split(' ou '))
  })
  // « Château-du-Loir (Sarthe) » : sans autre commune, c'en est une
  if (!out.towns.length) [out.towns, out.spots] = [out.spots, []]
  // « Moselle », « Piémont » tout court : au moins le pays est sûr
  const alone = !regionCodes && out.towns.length === 1 && !out.countries.length && REGIONS.get(out.towns[0])
  if (alone && TERRITORY_CODE[alone]) out.countries = [TERRITORY_CODE[alone]]
  // la région l'emporte sur le pays : « Metz (Moselle, Allemagne) » est en France aujourd'hui
  if (regionCodes) out.countries = regionCodes
  return out
}

const partsOf = (label: string) => label.split(/[,/]/).map(plain)

function inRegion(label: string, region: string | null): boolean {
  if (!region) return true
  const now = REGION_NOW[region] ?? [region]
  // le premier morceau est le lieu lui-même : « Luxembourg, … » n'est pas dans la province de Luxembourg
  return partsOf(label).slice(1).some((p) => now.includes(p.replace(PREFIX, '')))
}

const inCountry = (hit: PlaceHit, countries: string[]) => !countries.length || countries.includes(hit.country)
const isPlace = (hit: PlaceHit) => hit.category === 'boundary' || hit.category === 'place'
/** Commune, par opposition à un hameau, un quartier ou un département. */
const isTown = (hit: PlaceHit) => isPlace(hit) && /^(?:city|town|village|municipality)$/.test(hit.kind)
const isArea = (hit: PlaceHit) => /^(?:country|state|region|province|county|state_district)$/.test(hit.kind)

export type Search = (query: string, countries: string) => Promise<PlaceHit[]>
export interface Located {
  hit: PlaceHit
  precision: PlacePrecision
}

/**
 * Position d'un lieu, ou null si rien de sûr n'est trouvé.
 * `usual` : pays où vit la famille de l'arbre, essayés d'abord quand le texte ne dit pas le pays.
 */
export async function locate(place: ParsedPlace, search: Search, usual: string[] = []): Promise<Located | null> {
  const { towns, spots, region, countries } = place
  const codes = countries.join(',')
  const found = async (words: string[], where = codes) => (await search(words.join(', '), where)).filter((h) => inCountry(h, countries))
  const regionWord = region ? [region] : []
  const good = (hits: PlaceHit[]) => hits.filter((h) => inRegion(h.label, region))

  if (!towns.length) {
    // seulement une région ou un pays : son centre
    if (!region && !countries.length) return null
    const label = region ?? [...COUNTRY_BY_NAME.keys()].find((n) => countryCodes(n)?.join() === codes && n.length > 3)
    const hit = label && (await found([label])).find((h) => isPlace(h) && isArea(h))
    return hit ? { hit, precision: '' } : null
  }

  const last = towns[towns.length - 1]
  // 1. le hameau dans sa commune : les deux noms doivent figurer dans le résultat
  const precise = spots.length ? [spots[0], last] : towns.length > 1 ? towns : null
  if (precise) {
    // « commune, hameau » s'écrit aussi, mais le service ne comprend que « hameau, commune »
    const orders = spots.length || towns.length > 2 ? [precise] : [precise, [...precise].reverse()]
    for (const words of orders) {
      const hit = good(await found([...words, ...regionWord])).find((h) => {
        const parts = partsOf(h.label)
        return words.every((w) => parts.includes(w))
      })
      if (hit) return { hit, precision: '' }
    }
  }
  const less: PlacePrecision = precise ? 'commune' : ''

  // 2. la commune, en commençant par la fin (« hameau, commune »)
  // sans pays écrit : d'abord ceux de la famille, puis le monde entier
  const areas = countries.length || !usual.length ? [codes] : [usual.join(','), '']
  for (const area of areas) {
    let minor: PlaceHit | undefined
    for (const town of [...towns].reverse()) {
      const hits = good(await found([town, ...regionWord], area)).filter((h) => isPlace(h) && !isArea(h))
      const same = (h: PlaceHit) => plain(h.name) === town
      const hit = hits.find((h) => isTown(h) && same(h)) ?? hits.find(isTown)
      if (hit) return { hit, precision: less }
      minor ??= hits.find(same) ?? hits[0]
    }
    if (minor) return { hit: minor, precision: less }
  }
  if (towns.length === 1 && REGIONS.has(towns[0])) {
    const hit = (await found(towns)).find((h) => isPlace(h) && isArea(h))
    if (hit) return { hit, precision: '' }
  }

  // 3. « Saint-Martin-Labouval » s'appelle seulement « Saint-Martin » sur la carte : dans la même région, sans la fin du nom
  if (region) {
    for (const town of [...towns].reverse()) {
      const short = town.replace(/^(\S+ .*?\S)(?: (?:en|sur|sous|les|le|la|de|du|des|et))? \S+$/, '$1')
      if (short === town || short.split(' ').length < 2) continue
      const hit = good(await found([short, region])).find((h) => isTown(h) && plain(h.name) === short)
      if (hit) return { hit, precision: 'a-verifier' }
    }
  }

  // 4. commune du bon pays mais hors de la région écrite (limites déplacées) : seulement si elle est seule de ce nom
  if (region) {
    for (const town of [...towns].reverse()) {
      const hits = (await found([town])).filter((h) => isTown(h) && plain(h.name) === town)
      // le même lieu revient souvent deux fois (sa limite et son centre)
      if (hits.length && hits.every((h) => Math.abs(h.lat - hits[0].lat) < 0.2 && Math.abs(h.lon - hits[0].lon) < 0.3)) {
        return { hit: hits[0], precision: 'a-verifier' }
      }
    }
  }
  return null
}

/** « Gramat » tout court est dans le Lot si l'arbre écrit ailleurs « Gramat (Lot) » (et nulle part autre chose). */
export function parseWithTree(name: string, others: Iterable<ParsedPlace>): ParsedPlace {
  const p = parsePlace(name)
  if (p.region || p.countries.length || !p.towns.length) return p
  const same = [...others].filter((o) => o.countries.length && o.towns.some((t) => p.towns.includes(t)))
  if (!same.length) return p
  const countries = new Set(same.map((o) => o.countries.join()))
  if (countries.size > 1) return p
  const regions = new Set(same.map((o) => o.region).filter(Boolean))
  return { ...p, countries: same[0].countries, region: regions.size === 1 ? [...regions][0]! : null }
}

/** Pays écrits dans l'arbre, du plus fréquent au plus rare (au plus cinq). */
export function usualCountries(places: Iterable<ParsedPlace>): string[] {
  const counts = new Map<string, number>()
  for (const p of places) if (p.countries.length === 1) counts.set(p.countries[0], (counts.get(p.countries[0]) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c]) => c)
}

/**
 * Faut-il chercher de nouveau ce lieu ? Une position trouvée par une ancienne version est gardée si son nom complet
 * confirme la commune, la région et le pays écrits : inutile de tout redemander en ligne.
 */
export function isStale(place: Place, parsed: ParsedPlace): boolean {
  if (place.status === 'manuel' || place.method >= GEOCODE_METHOD) return false
  if (place.status === 'introuvable' || !parsed.countries.length || !parsed.towns.length) return true
  // un hameau placé sur sa commune mérite une nouvelle recherche
  if (parsed.spots.length) return true
  const parts = partsOf(place.label)
  const codes = countryCodes(parts[parts.length - 1])
  return !(codes?.some((c) => parsed.countries.includes(c)) && parsed.towns.includes(parts[0]) && inRegion(place.label, parsed.region))
}

/** Propositions pour corriger un lieu à la main : le texte tel quel, puis sa commune. */
export async function suggest(query: string, search: Search): Promise<PlaceHit[]> {
  const p = parsePlace(query)
  const town = p.towns[p.towns.length - 1]
  const tries: Array<[string, string]> = [[query, '']]
  if (town) {
    if (p.region) tries.push([`${town}, ${p.region}`, p.countries.join(',')])
    tries.push([town, p.countries.join(',')])
  }
  const out = new Map<string, PlaceHit>()
  for (const [q, countries] of tries) {
    for (const h of await search(q, countries)) if (!out.has(h.label)) out.set(h.label, h)
    if (out.size) break
  }
  return [...out.values()]
}
