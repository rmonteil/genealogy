// Petit lexique des actes anciens : mots et abréviations qui arrêtent le lecteur d'aujourd'hui.
// Écrit à la main, sans rien demander en ligne. On n'y met que ce qui est sûr quel que soit l'acte ;
// un mot dont le sens dépend du contexte le dit.

export interface GlossaryEntry {
  /** formes telles qu'on les lit dans les actes, sans accents ni majuscules */
  forms: string
  meaning: string
  lang?: 'latin' | 'italien'
}

export const GLOSSARY: GlossaryEntry[] = [
  // --- dates ---
  { forms: '7bre 7bris 7ber 7e_bre', meaning: 'Septembre (« sept »-embre), et non juillet.' },
  { forms: '8bre 8bris 8ber 8e_bre', meaning: 'Octobre (« octo » = huit), et non août.' },
  { forms: '9bre 9bris 9ber 9e_bre', meaning: 'Novembre (« novem » = neuf), et non septembre.' },
  { forms: 'xbre xbris xber 10bre 10bris 10ber', meaning: 'Décembre (« X » = dix en chiffres romains, « decem » en latin).' },
  { forms: 'vendemiaire', meaning: 'Premier mois du calendrier républicain : de fin septembre à fin octobre.' },
  { forms: 'brumaire', meaning: 'Mois du calendrier républicain : de fin octobre à fin novembre.' },
  { forms: 'frimaire', meaning: 'Mois du calendrier républicain : de fin novembre à fin décembre.' },
  { forms: 'nivose', meaning: 'Mois du calendrier républicain : de fin décembre à fin janvier.' },
  { forms: 'pluviose', meaning: 'Mois du calendrier républicain : de fin janvier à fin février.' },
  { forms: 'ventose', meaning: 'Mois du calendrier républicain : de fin février à fin mars.' },
  { forms: 'germinal', meaning: 'Mois du calendrier républicain : de fin mars à fin avril.' },
  { forms: 'floreal', meaning: 'Mois du calendrier républicain : de fin avril à fin mai.' },
  { forms: 'prairial', meaning: 'Mois du calendrier républicain : de fin mai à fin juin.' },
  { forms: 'messidor', meaning: 'Mois du calendrier républicain : de fin juin à fin juillet.' },
  { forms: 'thermidor', meaning: 'Mois du calendrier républicain : de fin juillet à fin août.' },
  { forms: 'fructidor', meaning: 'Mois du calendrier républicain : de fin août à fin septembre.' },
  { forms: 'septante', meaning: 'Soixante-dix.' },
  { forms: 'octante huitante', meaning: 'Quatre-vingts.' },
  { forms: 'nonante', meaning: 'Quatre-vingt-dix.' },
  { forms: 'jourdhuy jourdhui', meaning: 'Aujourd’hui : « ce jourd’hui » est le jour où l’acte est écrit.' },
  // --- personnes ---
  { forms: 'feu feue feus feux', meaning: 'Devant un nom : déjà mort au moment de l’acte. « Fils de feu Jean » : Jean est décédé.' },
  { forms: 'defunt defunte deffunt deffunte deft', meaning: 'Déjà mort au moment de l’acte.' },
  { forms: 'ledit ledt led ledict', meaning: '« Ledit » : celui dont on vient de parler.' },
  { forms: 'ladite ladte lad ladicte', meaning: '« Ladite » : celle dont on vient de parler.' },
  { forms: 'lesdits lesdites lesd lesdt', meaning: '« Lesdits », « lesdites » : ceux ou celles dont on vient de parler.' },
  { forms: 'dudit dudt dud', meaning: '« Dudit » : de celui dont on vient de parler.' },
  { forms: 'audit audt aud', meaning: '« Audit » : à celui, ou à cet endroit, dont on vient de parler.' },
  { forms: 'susdit susdite susdits susdites susd susdt', meaning: 'Nommé plus haut dans l’acte.' },
  { forms: 'icelui iceluy icelle iceux icelles', meaning: 'Celui-ci, celle-ci, ceux-ci.' },
  { forms: 'parrin parain parin', meaning: 'Parrain.' },
  { forms: 'mareine maraine marreine marrine mareinne', meaning: 'Marraine.' },
  { forms: 'pnts pns prnts presens', meaning: 'Présents : les témoins de l’acte.' },
  { forms: 'pnt pnte', meaning: 'Présent, présente.' },
  { forms: 'sr', meaning: 'Sieur : monsieur.' },
  { forms: 'sieur', meaning: 'Monsieur, pour une personne considérée. Ce n’est pas un titre de noblesse.' },
  { forms: 'puine puinee', meaning: 'Né après un autre enfant de la famille.' },
  { forms: 'consors consorts', meaning: 'Les personnes qui ont les mêmes intérêts, souvent mari et femme ou héritiers.' },
  // --- actes et formules ---
  { forms: 'pbre pbtre prbre ptre', meaning: 'Prêtre.' },
  { forms: 'vicaire', meaning: 'Prêtre qui aide ou remplace le curé.' },
  { forms: 'desservant', meaning: 'Prêtre qui s’occupe de la paroisse.' },
  { forms: 'ondoye ondoyee', meaning: 'Baptisé en urgence, sans cérémonie, parce qu’on craignait pour sa vie.' },
  { forms: 'bans ban bannies bannis', meaning: 'Annonces du mariage, lues à l’église avant la cérémonie.' },
  { forms: 'fiancailles', meaning: 'Promesse de mariage, faite devant le prêtre.' },
  { forms: 'sceu scu seu', meaning: 'Su : « n’ayant su signer ».' },
  { forms: 'scavoir', meaning: 'Savoir. « À scavoir » : c’est-à-dire.' },
  { forms: 'feut fust feust', meaning: 'Fut.' },
  { forms: 'estoit estoient', meaning: 'Était, étaient.' },
  { forms: 'este', meaning: 'Été : « a esté baptisé » = a été baptisé.' },
  { forms: 'aoust', meaning: 'Août.' },
  { forms: 'paroisse parroisse', meaning: 'Le village ou le quartier autour d’une église, avant les communes.' },
  { forms: 'signe', meaning: '« Signé » devant un nom, dans une copie : la signature était sur l’original.' },
  { forms: 'paraphe parafe paraphes', meaning: 'Petite signature mise en marge ou en bas de page.' },
  { forms: 'inhume inhumee', meaning: 'Enterré.' },
  // --- métiers ---
  { forms: 'laboureur', meaning: 'Paysan qui possède au moins une charrue et des bêtes : plutôt aisé.' },
  { forms: 'manouvrier manouvriere manoeuvre manoeuvrier', meaning: 'Ouvrier à la journée, sans métier particulier, souvent aux champs.' },
  { forms: 'journalier journaliere', meaning: 'Ouvrier payé à la journée.' },
  { forms: 'brassier brassiere brassiers', meaning: 'Dans le Sud-Ouest : ouvrier agricole qui n’a que ses bras, payé à la journée.' },
  { forms: 'menager', meaning: 'Selon la région : paysan qui a un petit bien. Au féminin, qui tient sa maison.' },
  { forms: 'tisseran tissier tixier tisserand', meaning: 'Tisserand : fabrique de la toile ou du drap.' },
  { forms: 'marechal', meaning: 'Le plus souvent maréchal-ferrant : ferre les chevaux et travaille le fer.' },
  { forms: 'chirurgien chireurchien', meaning: 'Chirurgien d’autrefois : soigne, saigne et souvent rase. Ce n’est pas un médecin.' },
  { forms: 'charron', meaning: 'Fabrique les roues et les charrettes.' },
  // --- latin ---
  { forms: 'filius filii filio', lang: 'latin', meaning: 'Fils.' },
  { forms: 'filia filiae filiam', lang: 'latin', meaning: 'Fille.' },
  { forms: 'natus nata', lang: 'latin', meaning: 'Né, née.' },
  { forms: 'quondam qdam qm condam', lang: 'latin', meaning: '« Autrefois ». Devant un nom : déjà mort, comme « feu » en français.' },
  { forms: 'jugalium jugales jugalibus coniugum conjugum', lang: 'latin', meaning: 'Mari et femme (« des époux »).' },
  { forms: 'uxor uxore uxoris', lang: 'latin', meaning: 'Épouse.' },
  { forms: 'ortae orta', lang: 'latin', meaning: 'Née de : le nom qui suit est celui de son père, ou de sa famille de naissance.' },
  { forms: 'susceptoribus susceptores susceptor', lang: 'latin', meaning: 'Les parrains : parrain et marraine.' },
  { forms: 'patrinus patrini patrino', lang: 'latin', meaning: 'Parrain.' },
  { forms: 'matrina matrinae', lang: 'latin', meaning: 'Marraine.' },
  { forms: 'baptisatus baptizatus baptisata baptizata baptisavi baptizavi', lang: 'latin', meaning: 'Baptisé, baptisée (« baptisavi » : j’ai baptisé).' },
  { forms: 'ablutus abluta', lang: 'latin', meaning: 'Baptisé, baptisée (« lavé »).' },
  { forms: 'infrascripto infrascriptus infrascripti', lang: 'latin', meaning: 'Soussigné : celui qui signe plus bas.' },
  { forms: 'eademque eademqe', lang: 'latin', meaning: '« Et le même » : « eademque die », et le même jour.' },
  { forms: 'dieque', lang: 'latin', meaning: '« Et le jour » : « dieque sequenti », et le jour suivant.' },
  { forms: 'sequenti', lang: 'latin', meaning: 'Suivant.' },
  { forms: 'pridie', lang: 'latin', meaning: 'La veille.' },
  { forms: 'heri', lang: 'latin', meaning: 'Hier.' },
  { forms: 'obiit', lang: 'latin', meaning: 'Est mort, est morte.' },
  { forms: 'sepultus sepulta', lang: 'latin', meaning: 'Enterré, enterrée.' },
  { forms: 'aetatis', lang: 'latin', meaning: '« De l’âge de » : l’âge suit.' },
  { forms: 'circiter', lang: 'latin', meaning: 'Environ.' },
  { forms: 'eiusdem ejusdem', lang: 'latin', meaning: 'Du même, de la même.' },
  { forms: 'relicta', lang: 'latin', meaning: 'Veuve (« laissée par »).' },
  { forms: 'viduus vidua', lang: 'latin', meaning: 'Veuf, veuve.' },
  { forms: 'maii maij', lang: 'latin', meaning: 'De mai.' },
  { forms: 'millesimi millesimo', lang: 'latin', meaning: 'Mil (année).' },
  { forms: 'septingentesimi septingentesimo', lang: 'latin', meaning: 'Sept cents : une année du dix-huitième siècle.' },
  { forms: 'octogentesimi octogentesimo octingentesimi octingentesimo', lang: 'latin', meaning: 'Huit cents : une année du dix-neuvième siècle.' },
  { forms: 'joannis joannes ioannis johannes johannis', lang: 'latin', meaning: 'Jean (« Joannis » : de Jean).' },
  // --- italien ---
  { forms: 'fu', lang: 'italien', meaning: 'Dans un acte italien, devant un nom : déjà mort, comme « feu » en français.' },
  { forms: 'figlio figlia', lang: 'italien', meaning: 'Fils, fille.' },
  { forms: 'moglie', lang: 'italien', meaning: 'Épouse.' },
  { forms: 'vedova vedovo', lang: 'italien', meaning: 'Veuve, veuf.' },
  { forms: 'nativo nativa', lang: 'italien', meaning: 'Né ici, originaire de.' },
  { forms: 'sepolto sepolta', lang: 'italien', meaning: 'Enterré, enterrée.' },
  { forms: 'contadino contadina', lang: 'italien', meaning: 'Paysan, paysanne.' },
]

/** « d’Aoust, » et « Jo[ann]is » deviennent « aoust » et « joannis ». */
export function fold(word: string): string {
  return word
    .replace(/\[\s*\?\s*\]/g, '')
    .replace(/ſ/g, 's')
    .replace(/œ/gi, 'oe')
    .replace(/æ/gi, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^.*?\b[dlnsqc]['’](?=\w{3})/, '')
    .replace(/[^a-z0-9]/g, '')
}

const byForm = new Map(GLOSSARY.flatMap((e) => e.forms.split(' ').map((f) => [f.replace(/_/g, ''), e] as const)))

/** Explication d'un mot lu dans un acte, s'il est dans le lexique. */
export function explain(word: string): GlossaryEntry | null {
  return byForm.get(fold(word)) ?? null
}
