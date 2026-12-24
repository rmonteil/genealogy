// Langue d'un acte transcrit : sert à proposer sa traduction. Tout se fait ici, sans réseau.

/** Petits mots très fréquents, et mots d'actes, propres à chaque langue (sans accents ni majuscules). */
const WORDS: Record<string, string> = {
  français:
    'le la les de du des et à a au aux un une est que qui par pour dans en sur ou ce cette ces son sa ses nous été ete ont fils fille femme épouse né née jour mois mil acte devant pardevant avec leur dit ladite dudit âgé agé feu',
  latin:
    'et in ad ex cum per est sunt fuit fuere die anno anni mensis hac hujus huius ejus ejusdem eodem eadem ut qui quae filius filia filii fili uxor uxore quondam natus nata baptizatus baptisatus baptizata baptisata baptizavi conjugum coniugum jugalium legitimus legitima patrini patrinus matrina susceptoribus testibus ecclesia parochus vicarius obiit sepultus sepulta ambo ego infrascripto subscripto dictus vero',
  italien:
    "il lo la gli di del della dello dei delle da dal nel nella e ed è a al alla alle alli li con per un una anno d' che si stato stata sono figlio figlia fu nato nata moglie marito giorno mese ore anni comune parrocchia mille ottocento morto morta questa",
  allemand:
    'der die das den dem des und zu zum zur von vom am im ein eine einer eines ist war wurde worden dass sich mit auf für bei geboren geborene geborenen wohnhaft sohn tochter ehefrau heute jahres jahr uhr vor nach alt gestorben getauft kind religion anzeigte zeigte an',
  anglais: 'the of and in to at on was is his her by with son daughter wife husband born died married day year aged this that from county parish',
  espagnol: 'el la los las de del y en que un una por con su se hijo hija día dia mes año ano años anos nació nacio legítimo legitimo dicho esta iglesia mil ochocientos vecino natural esposa',
  portugais: 'o a os as de do da dos das e em no na que um uma por com seu sua filho filha dia mez mês ano anno annos nasceu desta freguezia freguesia igreja legitimo mil oitocentos natural mulher',
  néerlandais: 'de het een en van den der te is zijn in op met voor dat door zoon dochter vrouw jaar jaren maand geboren overleden wonende heeft ons echtgenoot dag',
  polonais: 'w i z na do się sie roku dnia lat syn córka corka żona zona jego jej urodzony ochrzczony że ze oraz miesiąca godzinie świadków',
}
const SETS = Object.entries(WORDS).map(([name, words]) => [name, new Set(words.split(' '))] as const)

/** Une langue écrite dans une fiche (« Transcription (latin) ») ; « allemande » et « en Latin » vont aussi. */
const NAMED = /\b(latin|italien|allemand|anglais|espagnol|portugais|néerlandais|polonais)(?:e?s?)\b/i

/** « Acte en latin », « Acte dans une autre langue » : pour l'écran. */
export const inLanguage = (language: string) => (language === 'autre' ? 'dans une autre langue que le français' : `en ${language}`)

/**
 * Langue d'un texte s'il n'est pas en français, sinon `null` (aussi quand il est trop court pour le dire).
 * « autre » : ni du français, ni une langue connue ici. `label` : ce que la fiche en dit, s'il y a lieu.
 */
export function foreignLanguage(text: string, label = ''): string | null {
  const named = NAMED.exec(label)?.[1].toLowerCase()
  if (named) return named
  const words = text
    .replace(/\[[^\]]*\]/g, ' ')
    .toLowerCase()
    .match(/[\p{L}]+/gu)
  if (!words || words.length < 8) return null
  const scores = SETS.map(([name, set]) => ({ name, part: words.filter((w) => set.has(w)).length / words.length }))
  const [best, second] = [...scores].sort((a, b) => b.part - a.part)
  const french = scores[0].part
  // du français d'autrefois, ou une liste de noms : ne rien annoncer sans en être sûr
  if (best.name === 'français' && french >= 0.05) return null
  if (best.part >= 0.12 && best.part >= french * 1.3 && best.part > second.part) return best.name
  return words.length >= 40 && french < 0.05 ? 'autre' : null
}
