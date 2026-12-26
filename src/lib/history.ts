import type { Stay, Territory } from './countries'

/**
 * Grands événements de l'histoire, pays par pays, pour situer la vie de nos ancêtres.
 * Liste volontairement courte : ce qui a pu changer la vie quotidienne d'une famille
 * (guerres, régimes, lois, épidémies, hivers terribles, inventions).
 */
export interface HistoricalEvent {
  year: number
  /** année de fin pour une période (guerre…) */
  end?: number
  title: string
  detail: string
  /**
   * événement mondial raconté par ce pays (« 14-18 ») : remplace la version générale de WORLD
   */
  world?: WorldKey
  /** faux quand le pays n'a pas mobilisé (neutre, occupé) : ne pas dire « il avait l'âge d'être mobilisé » */
  drafted?: boolean
  /** repère secondaire : montré seulement quand on demande tous les événements */
  minor?: boolean
  /** propre à la France métropolitaine : pas repris pour la Guadeloupe et la Martinique */
  mainland?: boolean
}

type WorldKey = 'hiver1709' | 'ete1816' | '14-18' | 'grippe' | 'crise1929' | '39-45' | 'berlin' | 'crise2008' | 'covid'

/** D'où vient un repère : le monde, l'Europe, ou un pays. */
export type Origin = 'monde' | 'europe' | Territory

/** Repères communs, quel que soit le pays. */
const WORLD: HistoricalEvent[] = [
  { world: 'hiver1709', year: 1709, title: 'Le « Grand Hiver »', detail: 'Froid extrême dans toute l’Europe, récoltes perdues.' },
  { world: 'ete1816', year: 1816, title: 'L’« année sans été »', detail: 'Froid et pluie : mauvaises récoltes et disette.' },
  { year: 1873, end: 1896, title: 'Longue crise économique', detail: 'Elle commence par des faillites de banques en mai 1873, puis l’activité reste faible plus de vingt ans.' },
  { world: '14-18', year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: 'Près de dix millions de soldats tués.' },
  { world: 'grippe', year: 1918, end: 1919, title: 'Grippe espagnole', detail: 'Des dizaines de millions de morts dans le monde.' },
  { world: 'crise1929', year: 1929, title: 'Grande crise économique', detail: 'Le krach de Wall Street entraîne le chômage dans de nombreux pays.' },
  { world: '39-45', year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Le conflit le plus meurtrier de l’histoire.' },
  { year: 1945, title: 'Création de l’ONU', detail: '51 pays fondent les Nations unies pour préserver la paix.', minor: true },
  { year: 1957, title: 'Premier satellite', detail: 'L’Union soviétique lance Spoutnik le 4 octobre.', minor: true },
  { year: 1962, title: 'Crise des missiles de Cuba', detail: 'En octobre, le monde craint une guerre nucléaire entre Américains et Soviétiques.', minor: true },
  { year: 1968, end: 1970, title: 'Grippe de Hong Kong', detail: 'Un à quatre millions de morts dans le monde.', minor: true },
  { year: 1969, title: 'Premiers pas sur la Lune', detail: 'Neil Armstrong, le 21 juillet.' },
  { year: 1973, title: 'Premier choc pétrolier', detail: 'Le prix du pétrole est multiplié par quatre en quelques mois ; fin des années de forte croissance.' },
  { year: 1979, title: 'Deuxième choc pétrolier', detail: 'La révolution en Iran fait de nouveau flamber les prix.' },
  { year: 1987, title: 'Krach boursier d’octobre', detail: 'Les Bourses s’effondrent le 19 octobre.', minor: true },
  { world: 'berlin', year: 1989, title: 'Chute du mur de Berlin', detail: 'Le 9 novembre. Les régimes communistes d’Europe de l’Est tombent l’un après l’autre.' },
  { year: 1991, title: 'Fin de l’URSS', detail: 'L’Union soviétique disparaît le 26 décembre, et avec elle la guerre froide.' },
  { year: 1993, title: 'Le Web ouvert à tous', detail: 'Inventé au CERN, près de Genève ; Internet entre peu à peu dans les maisons.' },
  { year: 2001, title: 'Attentats du 11 septembre', detail: 'Près de 3 000 morts aux États-Unis.' },
  { year: 2004, title: 'Tsunami dans l’océan Indien', detail: 'Le 26 décembre, après un très fort séisme au large de Sumatra.', minor: true },
  { world: 'crise2008', year: 2008, title: 'Crise financière mondiale', detail: 'La banque américaine Lehman Brothers fait faillite le 15 septembre ; récession et chômage dans de nombreux pays.' },
  { year: 2015, title: 'Accord de Paris sur le climat', detail: 'Près de 200 pays s’engagent à limiter le réchauffement.', minor: true },
  { world: 'covid', year: 2020, title: 'Pandémie de Covid-19', detail: 'Confinements dans de nombreux pays.' },
  { drafted: false, year: 2022, title: 'Guerre en Ukraine', detail: 'L’armée russe envahit l’Ukraine le 24 février.' },
]

/** Repères partagés par plusieurs pays d'Europe : montrés une seule fois, même si la personne a vécu dans deux d'entre eux. */
const EUROPE: Array<HistoricalEvent & { in: Territory[] }> = [
  { in: ['fr', 'it', 'lu', 'be', 'de', 'gb', 'pt'], year: 1948, title: 'Plan Marshall', detail: 'Les États-Unis financent la reconstruction de l’Europe de l’Ouest.', minor: true },
  { in: ['fr', 'it', 'lu', 'be', 'de'], year: 1957, title: 'Traité de Rome', detail: 'L’Allemagne de l’Ouest, la Belgique, la France, l’Italie, le Luxembourg et les Pays-Bas créent la Communauté économique européenne.' },
  { in: ['fr', 'it', 'lu', 'be', 'de', 'ch', 'es', 'pt', 'pl', 'gb'], year: 1986, title: 'Catastrophe de Tchernobyl', detail: 'Le 26 avril, une centrale nucléaire explose en Ukraine ; le nuage radioactif traverse l’Europe.' },
  { in: ['fr', 'it', 'lu', 'be', 'de', 'es', 'pt', 'gb'], year: 1993, title: 'Union européenne', detail: 'Le traité de Maastricht entre en vigueur le 1er novembre et prépare la monnaie unique.' },
  { in: ['fr', 'lu', 'be', 'de', 'es', 'pt'], year: 1995, title: 'Espace Schengen', detail: 'Les contrôles aux frontières disparaissent entre sept pays.', minor: true },
  { in: ['fr', 'it', 'lu', 'be', 'de', 'es', 'pt'], year: 2010, title: 'Crise de la dette en Europe', detail: 'Plusieurs pays de la zone euro n’arrivent plus à emprunter ; économies et austérité.', minor: true },
]

const FRANCE: HistoricalEvent[] = [
  { year: 1539, title: 'Ordonnance de Villers-Cotterêts', detail: 'Les curés doivent tenir les registres de baptêmes, en français.' },
  { year: 1598, title: 'Édit de Nantes', detail: 'Henri IV accorde la liberté de culte aux protestants.' },
  { year: 1610, title: 'Assassinat d’Henri IV', detail: 'Louis XIII devient roi à 8 ans.' },
  { year: 1643, title: 'Début du règne de Louis XIV', detail: 'Le plus long règne de l’histoire de France (72 ans).' },
  { year: 1648, end: 1653, title: 'La Fronde', detail: 'Révoltes contre le pouvoir royal pendant l’enfance de Louis XIV.' },
  { year: 1667, title: 'Code Louis', detail: 'Les registres paroissiaux doivent être tenus en deux exemplaires.' },
  { year: 1685, title: 'Révocation de l’édit de Nantes', detail: 'De nombreux protestants fuient la France.' },
  { year: 1693, end: 1694, title: 'Grande famine', detail: 'Près d’1,3 million de morts en France.', mainland: true },
  { world: 'hiver1709', year: 1709, title: 'Le « Grand Hiver »', detail: 'Froid extrême, récoltes perdues et famine.' },
  { year: 1715, title: 'Mort de Louis XIV', detail: 'Son arrière-petit-fils Louis XV lui succède.' },
  { year: 1720, title: 'Faillite du système de Law', detail: 'Les billets de banque ne valent plus rien : des épargnants sont ruinés.' },
  { year: 1756, end: 1763, title: 'Guerre de Sept Ans', detail: 'La France perd le Canada et une partie de l’Inde.' },
  { year: 1774, title: 'Louis XVI devient roi', detail: '' },
  { year: 1775, title: 'Révoltes de la farine', detail: 'Le pain est trop cher ; émeutes en avril et mai, surtout dans le nord du royaume.', minor: true, mainland: true },
  { year: 1789, title: 'Révolution française', detail: 'Prise de la Bastille le 14 juillet, abolition des privilèges.' },
  { year: 1792, title: 'Première République et état civil', detail: 'Les mairies tiennent désormais les actes de naissance, mariage et décès.' },
  { year: 1793, end: 1794, title: 'La Terreur', detail: 'Exécution de Louis XVI ; guerre de Vendée.' },
  { year: 1795, title: 'Système métrique', detail: 'Le mètre et le kilogramme deviennent les mesures officielles.' },
  { year: 1804, title: 'Napoléon Ier empereur', detail: 'Création du Code civil.' },
  { year: 1812, title: 'Campagne de Russie', detail: 'La Grande Armée perd plus de 400 000 hommes.' },
  { year: 1815, title: 'Waterloo', detail: 'Fin de l’Empire, retour du roi Louis XVIII.' },
  { year: 1830, title: 'Révolution de Juillet', detail: 'Louis-Philippe devient roi des Français.' },
  { year: 1832, title: 'Épidémie de choléra', detail: 'Plus de 100 000 morts en France.', mainland: true },
  { year: 1837, title: 'Premier train de voyageurs à Paris', detail: 'La ligne va vers Saint-Germain-en-Laye.', minor: true, mainland: true },
  { year: 1846, end: 1847, title: 'Crise du pain', detail: 'Maladie de la pomme de terre et mauvaises récoltes.', mainland: true },
  { year: 1848, title: 'Deuxième République', detail: 'Suffrage universel masculin et abolition de l’esclavage.' },
  { year: 1852, title: 'Second Empire', detail: 'Napoléon III empereur ; essor du chemin de fer.' },
  { year: 1863, end: 1890, title: 'Phylloxéra', detail: 'Un insecte ravage les vignes françaises.', mainland: true },
  { year: 1870, end: 1871, title: 'Guerre franco-prussienne', detail: 'Défaite de Sedan ; l’Alsace et la Moselle deviennent allemandes.', mainland: true },
  { year: 1871, title: 'Troisième République et Commune de Paris', detail: '' },
  { year: 1882, title: 'École gratuite, laïque et obligatoire', detail: 'Lois Jules Ferry, de 6 à 13 ans.' },
  { year: 1882, title: 'Krach de l’Union générale', detail: 'La faillite de cette banque ruine de nombreux épargnants.', minor: true, mainland: true },
  { year: 1884, title: 'Le divorce rétabli', detail: 'Loi Naquet ; il était interdit depuis 1816.' },
  { year: 1889, title: 'Tour Eiffel', detail: 'Construite pour l’Exposition universelle de Paris.' },
  { year: 1894, end: 1906, title: 'Affaire Dreyfus', detail: 'La condamnation d’un officier innocent divise le pays pendant douze ans.' },
  { year: 1905, title: 'Séparation des Églises et de l’État', detail: '' },
  { year: 1906, title: 'Catastrophe de Courrières', detail: '1 099 morts dans les mines du Pas-de-Calais, le 10 mars.', minor: true, mainland: true },
  { year: 1910, title: 'Grande crue de la Seine', detail: 'Paris est inondé en janvier.', minor: true, mainland: true },
  { world: '14-18', year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: '1,4 million de soldats français tués.' },
  { year: 1914, title: 'Impôt sur le revenu', detail: 'Voté le 15 juillet, appliqué à partir de 1916.', minor: true },
  { year: 1916, title: 'Bataille de Verdun', detail: 'De février à décembre.', minor: true, mainland: true },
  { world: 'grippe', year: 1918, end: 1919, title: 'Grippe espagnole', detail: 'Environ 250 000 morts en France.' },
  { year: 1919, title: 'Retour de l’Alsace-Moselle à la France', detail: 'Traité de Versailles.' },
  { world: 'crise1929', year: 1929, title: 'Grande crise économique', detail: 'Le krach de Wall Street touche la France à partir de 1931.' },
  { year: 1936, title: 'Front populaire', detail: 'Premiers congés payés (deux semaines) et semaine de 40 heures.' },
  { world: '39-45', year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Défaite de 1940, Occupation, Libération en 1944.' },
  { year: 1940, title: 'Appel du 18 juin', detail: 'Depuis Londres, le général de Gaulle appelle à continuer le combat.', minor: true },
  { year: 1944, title: 'Droit de vote des femmes', detail: 'Elles votent pour la première fois en 1945.' },
  { year: 1945, title: 'Sécurité sociale', detail: 'Assurance maladie et retraites pour tous les salariés.' },
  { year: 1946, end: 1954, title: 'Guerre d’Indochine', detail: '' },
  { year: 1949, title: 'Fin des tickets de rationnement', detail: 'Le pain est resté rationné longtemps après la guerre.', mainland: true },
  { year: 1954, end: 1962, title: 'Guerre d’Algérie', detail: 'Plus d’un million et demi d’appelés du contingent.' },
  { year: 1954, title: 'Hiver très rigoureux', detail: 'L’abbé Pierre lance à la radio son appel pour les sans-abri.', mainland: true },
  { year: 1958, title: 'Cinquième République', detail: 'Le général de Gaulle président.' },
  { year: 1960, title: 'Le nouveau franc', detail: '100 anciens francs deviennent 1 franc.' },
  { year: 1965, title: 'Nouveaux droits des femmes mariées', detail: 'Elles peuvent travailler et ouvrir un compte en banque sans l’accord de leur mari.' },
  { year: 1967, title: 'La pilule autorisée', detail: 'Loi Neuwirth sur la contraception.' },
  { year: 1968, title: 'Mai 68', detail: 'Grèves et manifestations dans tout le pays.' },
  { year: 1974, title: 'Majorité à 18 ans', detail: 'Elle était à 21 ans.' },
  { year: 1975, title: 'Loi Veil', detail: 'L’interruption volontaire de grossesse devient légale.' },
  { year: 1981, title: 'Abolition de la peine de mort', detail: '' },
  { year: 1981, title: 'Élection de François Mitterrand', detail: 'Le 10 mai.', minor: true },
  { year: 1981, title: 'Premier TGV', detail: 'Entre Paris et Lyon, en septembre.', minor: true, mainland: true },
  { year: 1982, title: 'Cinquième semaine de congés payés', detail: '' },
  { year: 1988, title: 'Création du RMI', detail: 'Un revenu minimum pour les plus pauvres, remplacé par le RSA en 2009.', minor: true },
  { year: 1994, title: 'Tunnel sous la Manche', detail: 'Inauguré le 6 mai.', minor: true, mainland: true },
  { year: 1997, title: 'Fin du service militaire', detail: 'La loi du 28 octobre suspend l’appel des jeunes gens.' },
  { year: 1998, title: 'La France championne du monde de football', detail: 'Le 12 juillet, chez elle.', minor: true },
  { year: 1999, title: 'Grandes tempêtes', detail: 'Les 26, 27 et 28 décembre.', mainland: true },
  { year: 2000, title: 'Semaine de 35 heures', detail: 'Étendue à toutes les entreprises en 2002.', minor: true },
  { year: 2002, title: 'L’euro remplace le franc', detail: '1 euro = 6,56 francs.' },
  { year: 2003, title: 'Canicule', detail: 'En août, des milliers de morts, surtout des personnes âgées.', mainland: true },
  { year: 2013, title: 'Mariage ouvert aux couples de même sexe', detail: 'Loi du 17 mai.' },
  { year: 2015, title: 'Attentats de Paris', detail: 'En janvier contre Charlie Hebdo, puis le 13 novembre à Paris et Saint-Denis.' },
  { year: 2018, title: 'Mouvement des Gilets jaunes', detail: 'Ronds-points bloqués et manifestations à partir du 17 novembre.', minor: true },
  { year: 2019, title: 'Incendie de Notre-Dame de Paris', detail: 'Le 15 avril.', minor: true },
  { world: 'covid', year: 2020, title: 'Pandémie de Covid-19', detail: 'Premier confinement en mars.' },
]

/** Moselle, Bas-Rhin et Haut-Rhin : s'ajoute à la France, et la remplace de 1871 à 1918. */
const ALSACE_MOSELLE: HistoricalEvent[] = [
  { year: 1871, title: 'Annexion par l’Allemagne', detail: 'L’Alsace et la Moselle deviennent une terre d’Empire ; l’allemand s’impose dans les actes et à l’école.' },
  { year: 1872, title: 'Choix de la nationalité', detail: 'Ceux qui veulent rester français doivent opter avant le 1er octobre et partir.' },
  { year: 1883, end: 1889, title: 'Assurances sociales allemandes', detail: 'Maladie, accidents, vieillesse : l’origine du régime local d’aujourd’hui.' },
  { year: 1900, title: 'Code civil allemand', detail: 'Il s’applique en Alsace-Moselle à partir du 1er janvier.' },
  { world: '14-18', year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: 'Environ 380 000 hommes d’Alsace-Moselle sont mobilisés dans l’armée allemande.' },
  { world: '39-45', year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Évacuations en 1939, puis annexion de fait par l’Allemagne nazie dès 1940.' },
  { year: 1942, title: 'Les « malgré-nous »', detail: 'Environ 130 000 jeunes Alsaciens et Mosellans sont enrôlés de force dans l’armée allemande.' },
]

const ITALY: HistoricalEvent[] = [
  { year: 1563, title: 'Concile de Trente', detail: 'Les curés doivent tenir des registres de baptêmes et de mariages.' },
  { year: 1720, title: 'Royaume de Sardaigne', detail: 'Le duc de Savoie, maître du Piémont, devient roi de Sardaigne.' },
  { year: 1796, title: 'Campagne d’Italie', detail: 'Les armées de Bonaparte entrent dans le Piémont et en Lombardie.' },
  { year: 1802, end: 1814, title: 'Le Piémont rattaché à la France', detail: 'Il est découpé en départements français, avec le Code civil et la conscription.' },
  { year: 1815, title: 'Congrès de Vienne', detail: 'L’Italie reste divisée en plusieurs États ; le Piémont est revenu au roi de Sardaigne.' },
  { year: 1835, end: 1837, title: 'Épidémie de choléra', detail: 'La maladie gagne toute la péninsule.' },
  { year: 1848, end: 1849, title: 'Première guerre d’indépendance', detail: 'Le Piémont, doté d’une constitution, affronte l’Autriche et perd.' },
  { year: 1859, title: 'Deuxième guerre d’indépendance', detail: 'Avec l’aide de la France (Magenta, Solférino), la Lombardie est prise à l’Autriche.' },
  { year: 1861, title: 'Naissance du royaume d’Italie', detail: 'Victor-Emmanuel II devient roi ; Turin est la première capitale.' },
  { year: 1866, title: 'État civil italien', detail: 'Les communes tiennent désormais les actes de naissance, mariage et décès. La Vénétie devient italienne.' },
  { year: 1870, title: 'Prise de Rome', detail: 'Rome rejoint le royaume et devient sa capitale l’année suivante.' },
  { year: 1877, title: 'École obligatoire', detail: 'Loi Coppino, de 6 à 9 ans.' },
  { year: 1880, end: 1914, title: 'Grande émigration', detail: 'Des millions d’Italiens partent travailler à l’étranger, notamment en France et en Amérique.' },
  { year: 1900, title: 'Assassinat du roi Humbert Ier', detail: 'Victor-Emmanuel III lui succède.' },
  { year: 1908, title: 'Séisme de Messine', detail: 'Des dizaines de milliers de morts en Sicile et en Calabre.' },
  { year: 1911, end: 1912, title: 'Guerre de Libye', detail: 'L’Italie prend la Libye à l’Empire ottoman.' },
  { world: '14-18', year: 1915, end: 1918, title: 'Première Guerre mondiale', detail: 'L’Italie entre en guerre en mai 1915 ; environ 650 000 soldats italiens tués.' },
  { year: 1922, title: 'Mussolini au pouvoir', detail: 'La marche sur Rome ouvre vingt ans de fascisme ; des opposants s’exilent, souvent en France.' },
  { year: 1929, title: 'Accords du Latran', detail: 'L’Italie et le pape se réconcilient ; création de l’État du Vatican.' },
  { year: 1935, end: 1936, title: 'Guerre d’Éthiopie', detail: '' },
  { world: '39-45', year: 1940, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Entrée en guerre en juin 1940, armistice en septembre 1943, puis occupation allemande et Résistance.' },
  { year: 1946, title: 'République italienne', detail: 'Le référendum du 2 juin met fin à la royauté ; les femmes y votent.' },
  { year: 1956, title: 'Catastrophe de Marcinelle', detail: 'Dans une mine de Belgique, le 8 août : 262 morts, dont de nombreux Italiens.', minor: true },
  { year: 1958, end: 1963, title: 'Miracle économique', detail: 'L’industrie du Nord attire des millions d’Italiens des campagnes et du Sud.' },
  { year: 1966, title: 'Florence inondée', detail: 'L’Arno envahit la ville en novembre.', minor: true },
  { year: 1969, title: 'Début des « années de plomb »', detail: 'Attentats et violences politiques jusqu’au début des années 1980.' },
  { year: 1975, title: 'Majorité à 18 ans', detail: 'Elle était à 21 ans.' },
  { year: 1978, title: 'Assassinat d’Aldo Moro', detail: 'L’ancien chef du gouvernement est enlevé par les Brigades rouges.', minor: true },
  { year: 1980, title: 'Séisme en Campanie', detail: 'Plus de 2 700 morts le 23 novembre, près de Naples.' },
  { year: 1992, title: 'Opération « Mains propres »', detail: 'Des juges de Milan révèlent la corruption ; les grands partis disparaissent.' },
  { year: 2002, title: 'L’euro remplace la lire', detail: '1 euro = 1 936,27 lires.' },
  { year: 2009, title: 'Séisme de L’Aquila', detail: 'Le 6 avril, dans le centre du pays.', minor: true },
  { year: 2018, title: 'Effondrement du pont de Gênes', detail: 'Le 14 août.', minor: true },
]

const LUXEMBOURG: HistoricalEvent[] = [
  { year: 1684, title: 'Prise de Luxembourg par Louis XIV', detail: 'La ville reste française jusqu’en 1697.' },
  { year: 1714, title: 'Pays-Bas autrichiens', detail: 'Le duché de Luxembourg passe aux Habsbourg d’Autriche.' },
  { year: 1795, title: 'Rattachement à la France', detail: 'Le pays devient le département des Forêts ; l’état civil français suit.' },
  { year: 1798, title: 'Révolte paysanne du « Klëppelkrich »', detail: 'Soulèvement contre la conscription française.' },
  { year: 1815, title: 'Grand-Duché de Luxembourg', detail: 'Il est donné au roi des Pays-Bas ; les terres à l’est de la Moselle, de la Sûre et de l’Our deviennent prussiennes.' },
  { year: 1830, title: 'Révolution belge', detail: 'La plus grande partie du pays suit la Belgique jusqu’en 1839.' },
  { year: 1839, title: 'Partage et indépendance', detail: 'L’ouest devient une province belge ; le Grand-Duché prend ses frontières actuelles.' },
  { year: 1867, title: 'Neutralité du Luxembourg', detail: 'Traité de Londres ; la forteresse de la capitale est démantelée.' },
  { year: 1881, title: 'École obligatoire', detail: 'De 6 à 12 ans.' },
  { year: 1890, title: 'Le grand-duc Adolphe', detail: 'Le pays a désormais sa propre dynastie.' },
  { world: '14-18', drafted: false, year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: 'Le pays, neutre, est occupé par l’armée allemande.' },
  { year: 1919, title: 'Référendum et vote des femmes', detail: 'Les Luxembourgeois gardent la grande-duchesse Charlotte.' },
  { year: 1921, title: 'Union économique avec la Belgique', detail: '' },
  { world: '39-45', drafted: false, year: 1940, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Invasion en mai 1940, puis annexion de fait par l’Allemagne nazie.' },
  { year: 1942, title: 'Grève générale et enrôlement de force', detail: 'Les jeunes gens nés à partir de 1920 sont incorporés dans l’armée allemande.' },
  { year: 1952, title: 'L’Europe du charbon et de l’acier', detail: 'Ses institutions s’installent à Luxembourg.' },
  { year: 1964, title: 'Le grand-duc Jean', detail: 'Sa mère, la grande-duchesse Charlotte, lui laisse le trône.' },
  { year: 1975, end: 1985, title: 'Crise de l’acier', detail: 'La sidérurgie, première industrie du pays, perd près de la moitié de ses emplois.' },
  { year: 2000, title: 'Le grand-duc Henri', detail: 'Il succède à son père Jean.' },
  { year: 2002, title: 'L’euro remplace le franc luxembourgeois', detail: '1 euro = 40,34 francs.' },
  { year: 2025, title: 'Le grand-duc Guillaume', detail: 'Il succède à son père Henri le 3 octobre.' },
]

const BELGIUM: HistoricalEvent[] = [
  { year: 1714, title: 'Pays-Bas autrichiens', detail: 'Le pays passe des Habsbourg d’Espagne à ceux d’Autriche.' },
  { year: 1789, end: 1790, title: 'Révolution brabançonne', detail: 'Soulèvement contre l’empereur Joseph II.' },
  { year: 1795, title: 'Rattachement à la France', detail: 'Le pays est découpé en départements ; l’état civil français suit.' },
  { year: 1815, title: 'Waterloo et royaume des Pays-Bas', detail: 'La future Belgique est réunie à la Hollande.' },
  { year: 1830, title: 'Indépendance de la Belgique', detail: 'Léopold Ier devient roi en 1831.' },
  { year: 1845, end: 1847, title: 'Crise de la pomme de terre', detail: 'Disette, surtout en Flandre.' },
  { year: 1893, title: 'Suffrage universel masculin', detail: 'Avec plusieurs voix pour certains électeurs, jusqu’en 1919.' },
  { world: '14-18', year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: 'Presque tout le pays est occupé ; l’armée tient derrière l’Yser.' },
  { year: 1914, title: 'École obligatoire', detail: 'Votée en mai 1914, appliquée après la guerre.' },
  { world: '39-45', year: 1940, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Invasion en mai 1940, occupation, Libération à partir de septembre 1944.' },
  { year: 1948, title: 'Droit de vote des femmes', detail: 'Pour l’élection du Parlement.' },
  { year: 1950, title: 'Question royale', detail: 'Le retour du roi Léopold III provoque des troubles ; il cède la place à son fils.' },
  { year: 1951, title: 'Baudouin devient roi', detail: '' },
  { year: 1956, title: 'Catastrophe de Marcinelle', detail: '262 mineurs meurent au Bois du Cazier le 8 août.' },
  { year: 1960, title: 'Indépendance du Congo belge', detail: '' },
  { year: 1960, end: 1961, title: 'Grande grève de l’hiver', detail: 'Six semaines contre un plan d’économies, surtout en Wallonie.' },
  { year: 1993, title: 'La Belgique devient un État fédéral', detail: 'C’est inscrit dans la Constitution.' },
  { year: 1996, title: 'Affaire Dutroux', detail: 'Elle bouleverse le pays.', minor: true },
  { year: 2002, title: 'L’euro remplace le franc belge', detail: '1 euro = 40,34 francs.' },
  { year: 2013, title: 'Philippe devient roi', detail: 'Après l’abdication de son père Albert II, le 21 juillet.' },
  { year: 2016, title: 'Attentats de Bruxelles', detail: 'Le 22 mars, à l’aéroport et dans le métro.' },
]

const GERMANY: HistoricalEvent[] = [
  { year: 1618, end: 1648, title: 'Guerre de Trente Ans', detail: 'Des régions entières perdent une grande partie de leurs habitants.' },
  { year: 1756, end: 1763, title: 'Guerre de Sept Ans', detail: 'La Prusse de Frédéric II affronte l’Autriche, la France et la Russie.' },
  { year: 1806, title: 'Fin du Saint-Empire', detail: 'Napoléon réorganise les États allemands.' },
  { year: 1815, title: 'Confédération germanique', detail: 'Elle réunit une quarantaine d’États.' },
  { year: 1834, title: 'Union douanière', detail: 'Le Zollverein supprime les douanes entre de nombreux États allemands.' },
  { year: 1848, title: 'Révolutions de 1848', detail: 'Un premier parlement allemand siège à Francfort.' },
  { year: 1866, title: 'Guerre austro-prussienne', detail: 'La Prusse domine désormais l’Allemagne.' },
  { year: 1870, end: 1871, title: 'Guerre franco-allemande', detail: 'L’Empire allemand est proclamé à Versailles.' },
  { year: 1876, title: 'État civil allemand', detail: 'Les communes de tout l’Empire tiennent les actes à partir du 1er janvier.' },
  { year: 1883, end: 1889, title: 'Assurances sociales', detail: 'Bismarck crée l’assurance maladie, accidents et vieillesse.' },
  { world: '14-18', year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: 'Environ 2 millions de soldats allemands tués.' },
  { year: 1919, title: 'République de Weimar', detail: 'Les femmes votent pour la première fois.' },
  { year: 1923, title: 'Hyperinflation', detail: 'La monnaie ne vaut plus rien, les économies sont perdues.' },
  { year: 1933, title: 'Hitler au pouvoir', detail: 'Début de la dictature nazie et des persécutions.' },
  { year: 1938, title: 'Nuit de Cristal', detail: 'En novembre, synagogues et magasins juifs sont attaqués dans tout le pays.' },
  { world: '39-45', year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Bombardements, défaite, et des millions de réfugiés venus de l’Est.' },
  { year: 1948, title: 'Le Deutsche Mark et le blocus de Berlin', detail: 'Nouvelle monnaie à l’Ouest ; Berlin-Ouest est ravitaillé par avion jusqu’en 1949.' },
  { year: 1949, title: 'Deux Allemagnes', detail: 'République fédérale à l’Ouest, République démocratique à l’Est.' },
  { year: 1955, title: 'Appel aux travailleurs étrangers', detail: 'Un accord avec l’Italie, puis d’autres pays, jusqu’en 1973.' },
  { year: 1961, title: 'Construction du mur de Berlin', detail: '' },
  { year: 1990, title: 'Réunification', detail: 'Le 3 octobre.' },
  { year: 2002, title: 'L’euro remplace le mark', detail: '1 euro = 1,96 mark.' },
  { year: 2005, title: 'Angela Merkel chancelière', detail: 'Première femme à ce poste, jusqu’en 2021.', minor: true },
]

const SWITZERLAND: HistoricalEvent[] = [
  { year: 1798, title: 'République helvétique', detail: 'Les armées françaises mettent fin à l’ancienne Confédération.' },
  { year: 1815, title: 'Neutralité reconnue', detail: 'Le Valais, Neuchâtel et Genève rejoignent la Confédération.' },
  { year: 1847, title: 'Guerre du Sonderbund', detail: 'Brève guerre civile entre cantons.' },
  { year: 1848, title: 'État fédéral', detail: 'Première Constitution de la Suisse moderne.' },
  { year: 1876, title: 'État civil suisse', detail: 'Il devient civil et obligatoire dans tous les cantons.' },
  { year: 1882, title: 'Tunnel du Saint-Gothard', detail: 'Le train traverse les Alpes.' },
  { world: '14-18', drafted: false, year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: 'La Suisse reste neutre ; son armée garde les frontières.' },
  { year: 1918, title: 'Grève générale', detail: 'En novembre, dans tout le pays.' },
  { world: '39-45', drafted: false, year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'La Suisse reste neutre ; son armée est mobilisée aux frontières.' },
  { year: 1948, title: 'Assurance vieillesse (AVS)', detail: 'Première retraite pour tous.' },
  { year: 1970, title: 'Vote sur les étrangers', detail: 'L’initiative Schwarzenbach, qui voulait limiter leur nombre, est refusée le 7 juin.' },
  { year: 1971, title: 'Droit de vote des femmes', detail: 'Au niveau fédéral.' },
  { year: 1979, title: 'Canton du Jura', detail: 'Il se sépare du canton de Berne le 1er janvier.' },
  { year: 1992, title: 'Non à l’Espace économique européen', detail: 'Référendum du 6 décembre.' },
  { year: 2002, title: 'Entrée à l’ONU', detail: 'Le 10 septembre.' },
]

const SPAIN: HistoricalEvent[] = [
  { year: 1701, end: 1714, title: 'Guerre de Succession d’Espagne', detail: 'Philippe V, petit-fils de Louis XIV, garde la couronne.' },
  { year: 1808, end: 1814, title: 'Guerre d’indépendance', detail: 'Soulèvement contre les armées de Napoléon.' },
  { year: 1833, end: 1840, title: 'Première guerre carliste', detail: 'Guerre civile pour la succession au trône.' },
  { year: 1871, title: 'État civil espagnol', detail: 'Les actes sont tenus par des registres civils à partir du 1er janvier.' },
  { year: 1873, end: 1874, title: 'Première République', detail: '' },
  { year: 1898, title: 'Perte de Cuba et des Philippines', detail: 'Défaite face aux États-Unis.' },
  { world: '14-18', drafted: false, year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: 'L’Espagne reste neutre.' },
  { year: 1931, title: 'Seconde République', detail: 'Le roi part en exil ; les femmes obtiennent le droit de vote.' },
  { year: 1936, end: 1939, title: 'Guerre civile espagnole', detail: 'Au début de 1939, près d’un demi-million de réfugiés passent en France.' },
  { year: 1939, end: 1975, title: 'Dictature de Franco', detail: '' },
  { world: '39-45', drafted: false, year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'L’Espagne, ruinée par la guerre civile, n’entre pas officiellement en guerre.' },
  { year: 1975, title: 'Mort de Franco', detail: 'Juan Carlos Ier devient roi ; retour à la démocratie.' },
  { year: 1981, title: 'Coup d’État manqué', detail: 'Le 23 février, des gardes civils occupent le Parlement.' },
  { year: 1986, title: 'Entrée dans l’Europe', detail: 'Avec le Portugal.' },
  { year: 2002, title: 'L’euro remplace la peseta', detail: '1 euro = 166,39 pesetas.' },
  { year: 2004, title: 'Attentats de Madrid', detail: 'Dans des trains de banlieue, le 11 mars.' },
  { world: 'crise2008', year: 2008, title: 'Crise financière mondiale', detail: 'Les prix de l’immobilier s’effondrent en Espagne et le chômage s’envole.' },
  { year: 2018, title: 'Fin de l’organisation basque ETA', detail: 'Elle se dissout au début de mai.', minor: true },
]

const PORTUGAL: HistoricalEvent[] = [
  { year: 1755, title: 'Séisme de Lisbonne', detail: 'La capitale est détruite, des dizaines de milliers de morts.' },
  { year: 1807, end: 1811, title: 'Invasions françaises', detail: 'La famille royale se réfugie au Brésil.' },
  { year: 1822, title: 'Indépendance du Brésil', detail: '' },
  { year: 1910, title: 'République portugaise', detail: 'Fin de la monarchie.' },
  { year: 1911, title: 'État civil portugais', detail: 'Il devient obligatoire pour tous.' },
  { world: '14-18', year: 1916, end: 1918, title: 'Première Guerre mondiale', detail: 'Le Portugal entre en guerre en 1916 et envoie des troupes en France.' },
  { year: 1933, title: 'Dictature de Salazar', detail: 'L’« État nouveau » dure jusqu’en 1974.' },
  { world: '39-45', drafted: false, year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Le Portugal reste neutre.' },
  { year: 1961, end: 1974, title: 'Guerres coloniales', detail: 'Angola, Guinée, Mozambique ; beaucoup de jeunes partent en France, souvent en cachette.' },
  { year: 1966, title: 'Grand pont de Lisbonne', detail: 'Il s’appelle « pont du 25 Avril » depuis la révolution de 1974.', minor: true },
  { year: 1974, title: 'Révolution des Œillets', detail: 'Le 25 avril, retour à la liberté.' },
  { year: 1986, title: 'Entrée dans l’Europe', detail: 'Avec l’Espagne.' },
  { year: 1998, title: 'Exposition de Lisbonne', detail: '', minor: true },
  { year: 2002, title: 'L’euro remplace l’escudo', detail: '1 euro = 200,48 escudos.' },
  { year: 2011, title: 'Années d’austérité', detail: 'Le pays, trop endetté, reçoit une aide internationale contre de fortes économies.' },
]

const POLAND: HistoricalEvent[] = [
  { year: 1772, title: 'Premier partage de la Pologne', detail: 'La Russie, la Prusse et l’Autriche prennent une partie du pays.' },
  { year: 1795, title: 'La Pologne disparaît de la carte', detail: 'Troisième partage entre ses voisins, jusqu’en 1918.' },
  { year: 1807, title: 'Duché de Varsovie', detail: 'Créé par Napoléon.' },
  { year: 1830, end: 1831, title: 'Insurrection de Novembre', detail: 'Révolte contre la Russie ; de nombreux exilés gagnent la France.' },
  { year: 1863, end: 1864, title: 'Insurrection de Janvier', detail: 'Nouvelle révolte contre la Russie, écrasée.' },
  { world: '14-18', year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: 'Les Polonais servent dans les armées russe, allemande et autrichienne.' },
  { year: 1918, title: 'Indépendance de la Pologne', detail: 'Le 11 novembre, après 123 ans.' },
  { year: 1919, title: 'Départs vers la France', detail: 'Un accord organise l’embauche de Polonais, surtout dans les mines.' },
  { world: '39-45', year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Invasion en septembre 1939 ; près de 6 millions de morts, dont environ 3 millions de Juifs.' },
  { year: 1947, title: 'Régime communiste', detail: 'Les frontières du pays ont été déplacées vers l’ouest en 1945.' },
  { year: 1956, title: 'Révolte ouvrière de Poznań', detail: 'Le 28 juin ; l’armée intervient.' },
  { year: 1978, title: 'Un pape polonais', detail: 'L’archevêque de Cracovie devient Jean-Paul II le 16 octobre.' },
  { year: 1980, title: 'Solidarność', detail: 'Le syndicat de Lech Wałęsa naît à Gdańsk.' },
  { year: 1981, end: 1983, title: 'État de siège', detail: 'L’armée prend le contrôle du pays le 13 décembre 1981.' },
  { year: 1989, title: 'Fin du régime communiste', detail: 'Premières élections en partie libres en juin.' },
  { year: 2004, title: 'Entrée dans l’Union européenne', detail: '' },
  { year: 2010, title: 'Accident d’avion de Smolensk', detail: 'Le président Lech Kaczyński et 95 autres personnes meurent le 10 avril.' },
]

/** Guadeloupe et Martinique : s'ajoute à la France, sans les événements propres à la métropole. */
const ANTILLES: HistoricalEvent[] = [
  { year: 1635, title: 'Début de la colonisation française', detail: 'Des colons s’installent en Guadeloupe et en Martinique.' },
  { year: 1685, title: 'Code noir', detail: 'L’édit de Louis XIV fixe la condition des esclaves.' },
  { year: 1802, title: 'L’esclavage rétabli en Guadeloupe', detail: 'La révolte menée par Louis Delgrès est écrasée en mai.' },
  { year: 1843, title: 'Séisme de Guadeloupe', detail: 'Pointe-à-Pitre est détruite le 8 février.' },
  { year: 1848, title: 'Abolition de l’esclavage', detail: 'Décret du 27 avril. Les affranchis reçoivent un nom de famille, inscrit dans des registres.' },
  { year: 1854, title: 'Arrivée des travailleurs indiens', detail: 'Le premier bateau pour la Guadeloupe accoste le 24 décembre.' },
  { year: 1902, title: 'Éruption de la montagne Pelée', detail: 'La ville de Saint-Pierre, en Martinique, est anéantie le 8 mai.' },
  { year: 1928, title: 'Grand cyclone', detail: 'Il ravage la Guadeloupe en septembre.' },
  { world: '39-45', year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Les îles dépendent de Vichy et manquent de tout, jusqu’à leur ralliement à la France libre en 1943.' },
  { year: 1946, title: 'Départements français', detail: 'Loi du 19 mars, pour la Guadeloupe, la Martinique, la Guyane et la Réunion.' },
  { year: 1963, title: 'Départs vers la métropole', detail: 'Un organisme d’État, le Bumidom, organise l’émigration jusqu’en 1982.' },
  { year: 1967, title: 'Émeutes de Pointe-à-Pitre', detail: 'Une grève est durement réprimée à la fin de mai.', minor: true },
  { year: 1976, title: 'Éruption de la Soufrière', detail: 'Le sud de la Basse-Terre est évacué pendant plusieurs mois.' },
  { year: 1989, title: 'Ouragan Hugo', detail: 'Il ravage la Guadeloupe en septembre.' },
  { year: 2009, title: 'Grève contre la vie chère', detail: '44 jours de grève générale en Guadeloupe, à partir du 20 janvier.' },
]

const ALGERIA: HistoricalEvent[] = [{ year: 1962, title: 'Indépendance de l’Algérie', detail: 'Le 5 juillet.' }]

const CANADA: HistoricalEvent[] = [
  { year: 1608, title: 'Fondation de Québec', detail: 'Par Samuel de Champlain, le 3 juillet.' },
  { year: 1663, end: 1673, title: 'Les « Filles du Roi »', detail: 'Environ 800 jeunes femmes viennent de France pour se marier et peupler la colonie.' },
  { year: 1755, title: 'Déportation des Acadiens', detail: 'Les Britanniques chassent ces habitants de langue française ; elle dure jusqu’en 1763.' },
  { year: 1759, title: 'Bataille des plaines d’Abraham', detail: 'Québec est pris par les Britanniques le 13 septembre.' },
  { year: 1763, title: 'Le Canada devient britannique', detail: 'La France le cède par le traité de Paris.' },
  { year: 1774, title: 'Acte de Québec', detail: 'Les lois civiles françaises et la religion catholique sont reconnues.', minor: true },
  { year: 1791, title: 'Haut-Canada et Bas-Canada', detail: 'La colonie est divisée entre anglophones et francophones.' },
  { drafted: false, year: 1812, end: 1815, title: 'Guerre contre les États-Unis', detail: '' },
  { year: 1837, end: 1838, title: 'Rébellion des Patriotes', detail: 'Soulèvement au Bas-Canada, écrasé par l’armée britannique.' },
  { year: 1840, end: 1930, title: 'Départs vers les États-Unis', detail: 'Environ 900 000 Canadiens français partent, surtout pour les usines de Nouvelle-Angleterre.' },
  { year: 1867, title: 'Naissance de la Confédération canadienne', detail: 'Le 1er juillet.' },
  { year: 1885, title: 'Le train traverse le pays', detail: 'La ligne du Canadien Pacifique rejoint la côte ouest.' },
  { world: '14-18', year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: 'Plus de 60 000 Canadiens tués ; le service obligatoire de 1917 divise le pays.' },
  { year: 1918, title: 'Droit de vote des femmes', detail: 'Pour les élections fédérales ; en 1940 pour celles du Québec.' },
  { year: 1931, title: 'Statut de Westminster', detail: 'Le Canada fait désormais ses propres lois.' },
  { world: '39-45', year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Environ 45 000 Canadiens tués.' },
  { year: 1960, title: 'Révolution tranquille', detail: 'Le Québec se modernise ; l’État remplace l’Église dans les écoles et les hôpitaux.' },
  { year: 1965, title: 'Le drapeau à la feuille d’érable', detail: 'Hissé pour la première fois le 15 février.', minor: true },
  { year: 1967, title: 'Exposition universelle de Montréal', detail: '' },
  { year: 1970, title: 'Crise d’Octobre', detail: 'Enlèvements au Québec ; l’armée est déployée.' },
  { year: 1976, title: 'Jeux olympiques de Montréal', detail: '', minor: true },
  { year: 1977, title: 'Loi 101', detail: 'Le français devient la langue de l’école et du travail au Québec.' },
  { year: 1980, title: 'Premier référendum au Québec', detail: 'Le « non » à la souveraineté l’emporte le 20 mai.' },
  { year: 1982, title: 'Nouvelle Constitution', detail: 'Le Canada peut la modifier sans l’accord de Londres.' },
  { year: 1994, title: 'Libre-échange nord-américain', detail: 'Avec les États-Unis et le Mexique.', minor: true },
  { year: 1995, title: 'Second référendum au Québec', detail: 'Le « non » l’emporte de très peu le 30 octobre.' },
  { year: 1998, title: 'Crise du verglas', detail: 'En janvier, une grande partie du Québec est privée d’électricité.' },
  { year: 2005, title: 'Mariage ouvert aux couples de même sexe', detail: 'Loi du 20 juillet.' },
]

const UNITED_KINGDOM: HistoricalEvent[] = [
  { year: 1666, title: 'Grand incendie de Londres', detail: 'Du 2 au 5 septembre.' },
  { year: 1688, end: 1689, title: 'Glorieuse Révolution', detail: 'Le roi Jacques II est renversé.' },
  { year: 1707, title: 'Union de l’Angleterre et de l’Écosse', detail: 'Un seul parlement pour le royaume de Grande-Bretagne.' },
  { year: 1837, title: 'Début du règne de Victoria', detail: 'Elle règne jusqu’en 1901.' },
  { year: 1837, title: 'État civil en Angleterre et au pays de Galles', detail: 'Naissances, mariages et décès sont enregistrés à partir du 1er juillet.' },
  { year: 1845, end: 1852, title: 'Grande famine en Irlande', detail: 'Un million de morts ; beaucoup d’Irlandais émigrent.' },
  { world: '14-18', year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: 'Le service militaire devient obligatoire en 1916.' },
  { year: 1918, title: 'Droit de vote des femmes', detail: 'Sous conditions, puis comme les hommes en 1928.' },
  { world: '39-45', year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'De septembre 1940 à mai 1941, Londres et d’autres villes sont bombardées.' },
  { year: 1948, title: 'Santé gratuite pour tous', detail: 'Création du National Health Service.' },
  { year: 1952, title: 'Élisabeth II devient reine', detail: 'Elle règne plus de 70 ans.' },
  { year: 1973, title: 'Entrée dans l’Europe', detail: 'Le 1er janvier.' },
  { year: 1979, title: 'Margaret Thatcher Première ministre', detail: 'Première femme à ce poste, jusqu’en 1990.' },
  { year: 1984, end: 1985, title: 'Grève des mineurs', detail: 'Contre la fermeture des mines de charbon.' },
  { year: 1994, title: 'Tunnel sous la Manche', detail: 'Inauguré le 6 mai.', minor: true },
  { year: 1998, title: 'Accord de paix en Irlande du Nord', detail: 'Signé le 10 avril.' },
  { year: 2005, title: 'Attentats de Londres', detail: 'Le 7 juillet, dans les transports.' },
  { year: 2020, title: 'Brexit', detail: 'Le pays quitte l’Union européenne le 31 janvier.' },
  { year: 2022, title: 'Mort d’Élisabeth II', detail: 'Son fils Charles III lui succède le 8 septembre.' },
]

/** Repères d'un pays pour un territoire donné, selon l'époque (la Moselle n'est pas française en 1900). */
function nationalEvents(t: Territory): Array<HistoricalEvent & { country: Territory }> {
  const of = (country: Territory, list: HistoricalEvent[]) => list.map((e) => ({ ...e, country }))
  switch (t) {
    case 'fr':
      return of('fr', FRANCE)
    case 'am': {
      const own = new Set(ALSACE_MOSELLE.map((e) => e.world))
      const french = FRANCE.filter((e) => (e.year < 1871 || e.year > 1918) && !(e.world && own.has(e.world)))
      return [...of('fr', french), ...of('am', ALSACE_MOSELLE)]
    }
    case 'sav':
      return [...of('it', ITALY.filter((e) => e.year < 1860)), ...of('fr', FRANCE.filter((e) => e.year >= 1860))]
    case 'alg':
      return [...of('fr', FRANCE.filter((e) => e.year <= 1962)), ...of('alg', ALGERIA)]
    case 'ant': {
      const own = new Set(ANTILLES.map((e) => e.world))
      return [...of('fr', FRANCE.filter((e) => e.year >= 1635 && !e.mainland && !(e.world && own.has(e.world)))), ...of('ant', ANTILLES)]
    }
    case 'it':
      return of('it', ITALY)
    case 'lu':
      return of('lu', LUXEMBOURG)
    case 'be':
      return of('be', BELGIUM)
    case 'de':
      return of('de', GERMANY)
    case 'ch':
      return of('ch', SWITZERLAND)
    case 'es':
      return of('es', SPAIN)
    case 'pt':
      return of('pt', PORTUGAL)
    case 'pl':
      return of('pl', POLAND)
    case 'ca':
      return of('ca', CANADA)
    case 'gb':
      return of('gb', UNITED_KINGDOM)
    case 'autre':
      return []
  }
}

/** Un repère choisi pour une vie ; `country` dit quel pays raconte un repère mondial (absent pour la version générale). */
export type LifeEvent = HistoricalEvent & { origin: Origin; country?: Territory }

/** Territoires français d'aujourd'hui, pour les repères européens. */
const EUROPEAN: Partial<Record<Territory, Territory>> = { am: 'fr', sav: 'fr', ant: 'fr' }

/**
 * Événements survenus pendant une vie, choisis selon le pays de chaque période. Un événement mondial n'apparaît
 * qu'une fois : raconté par le pays où la personne se trouvait, ou en version générale si l'on hésite entre deux pays.
 */
export function eventsDuring(stays: Stay[]): LifeEvent[] {
  if (!stays.length) return []
  const national = new Map<string, LifeEvent>()
  const told = new Map<WorldKey, Map<Territory, LifeEvent>>()
  const overlaps = (e: HistoricalEvent, s: Stay) => (e.end ?? e.year) >= s.from && e.year <= s.to
  for (const stay of stays) {
    for (const t of stay.territories) {
      for (const e of nationalEvents(t)) {
        if (!overlaps(e, stay)) continue
        if (!e.world) national.set(`${e.country}-${e.year}-${e.title}`, { ...e, origin: e.country })
        else told.set(e.world, (told.get(e.world) ?? new Map<Territory, LifeEvent>()).set(e.country, { ...e, origin: 'monde' }))
      }
    }
  }
  const europe = EUROPE.filter((e) => stays.some((s) => overlaps(e, s) && s.territories.some((t) => e.in.includes(EUROPEAN[t] ?? t))))
  const life: Stay = { from: stays[0].from, to: stays[stays.length - 1].to, territories: [] }
  const world: LifeEvent[] = []
  for (const e of WORLD) {
    const versions = e.world ? told.get(e.world) : undefined
    if (versions?.size === 1) world.push([...versions.values()][0])
    else if (overlaps(e, life)) world.push({ ...e, origin: 'monde' })
  }
  return [...world, ...europe.map((e): LifeEvent => ({ ...e, origin: 'europe' })), ...national.values()].sort((a, b) => a.year - b.year)
}

const MARKING = /guerre|république|révolution|empire|royaume|indépendance|annexion|grippe|covid|crise (?:économique|financière)|choc pétrolier|URSS|mur de Berlin/i

/** Les quelques repères qui marquent une vie, pour un récit : ceux du monde entier d'abord s'il y en a trop. */
export function markingEvents(stays: Stay[], max = 8): LifeEvent[] {
  const all = eventsDuring(stays).filter((e) => !e.minor && MARKING.test(e.title))
  const chosen = new Set([...all].sort((a, b) => Number(!!b.world) - Number(!!a.world)).slice(0, max))
  return all.filter((e) => chosen.has(e))
}
