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
}

type WorldKey = 'hiver1709' | 'ete1816' | '14-18' | 'grippe' | 'crise1929' | '39-45' | 'berlin' | 'covid'

/** Repères communs, quel que soit le pays. */
const WORLD: HistoricalEvent[] = [
  { world: 'hiver1709', year: 1709, title: 'Le « Grand Hiver »', detail: 'Froid extrême dans toute l’Europe, récoltes perdues.' },
  { world: 'ete1816', year: 1816, title: 'L’« année sans été »', detail: 'Froid et pluie : mauvaises récoltes et disette.' },
  { world: '14-18', year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: 'Près de dix millions de soldats tués.' },
  { world: 'grippe', year: 1918, end: 1919, title: 'Grippe espagnole', detail: 'Des dizaines de millions de morts dans le monde.' },
  { world: 'crise1929', year: 1929, title: 'Grande crise économique', detail: 'Le krach de Wall Street entraîne le chômage dans de nombreux pays.' },
  { world: '39-45', year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Le conflit le plus meurtrier de l’histoire.' },
  { year: 1969, title: 'Premiers pas sur la Lune', detail: 'Neil Armstrong, le 21 juillet.' },
  { world: 'berlin', year: 1989, title: 'Chute du mur de Berlin', detail: '' },
  { world: 'covid', year: 2020, title: 'Pandémie de Covid-19', detail: 'Confinements dans de nombreux pays.' },
]

const FRANCE: HistoricalEvent[] = [
  { year: 1539, title: 'Ordonnance de Villers-Cotterêts', detail: 'Les curés doivent tenir les registres de baptêmes, en français.' },
  { year: 1598, title: 'Édit de Nantes', detail: 'Henri IV accorde la liberté de culte aux protestants.' },
  { year: 1610, title: 'Assassinat d’Henri IV', detail: 'Louis XIII devient roi à 8 ans.' },
  { year: 1643, title: 'Début du règne de Louis XIV', detail: 'Le plus long règne de l’histoire de France (72 ans).' },
  { year: 1667, title: 'Code Louis', detail: 'Les registres paroissiaux doivent être tenus en deux exemplaires.' },
  { year: 1685, title: 'Révocation de l’édit de Nantes', detail: 'De nombreux protestants fuient la France.' },
  { year: 1693, end: 1694, title: 'Grande famine', detail: 'Près d’1,3 million de morts en France.' },
  { world: 'hiver1709', year: 1709, title: 'Le « Grand Hiver »', detail: 'Froid extrême, récoltes perdues et famine.' },
  { year: 1715, title: 'Mort de Louis XIV', detail: 'Son arrière-petit-fils Louis XV lui succède.' },
  { year: 1756, end: 1763, title: 'Guerre de Sept Ans', detail: 'La France perd le Canada et une partie de l’Inde.' },
  { year: 1774, title: 'Louis XVI devient roi', detail: '' },
  { year: 1789, title: 'Révolution française', detail: 'Prise de la Bastille le 14 juillet, abolition des privilèges.' },
  { year: 1792, title: 'Première République et état civil', detail: 'Les mairies tiennent désormais les actes de naissance, mariage et décès.' },
  { year: 1793, end: 1794, title: 'La Terreur', detail: 'Exécution de Louis XVI ; guerre de Vendée.' },
  { year: 1795, title: 'Système métrique', detail: 'Le mètre et le kilogramme deviennent les mesures officielles.' },
  { year: 1804, title: 'Napoléon Ier empereur', detail: 'Création du Code civil.' },
  { year: 1812, title: 'Campagne de Russie', detail: 'La Grande Armée perd plus de 400 000 hommes.' },
  { year: 1815, title: 'Waterloo', detail: 'Fin de l’Empire, retour du roi Louis XVIII.' },
  { year: 1830, title: 'Révolution de Juillet', detail: 'Louis-Philippe devient roi des Français.' },
  { year: 1832, title: 'Épidémie de choléra', detail: 'Plus de 100 000 morts en France.' },
  { year: 1846, end: 1847, title: 'Crise du pain', detail: 'Maladie de la pomme de terre et mauvaises récoltes.' },
  { year: 1848, title: 'Deuxième République', detail: 'Suffrage universel masculin et abolition de l’esclavage.' },
  { year: 1852, title: 'Second Empire', detail: 'Napoléon III empereur ; essor du chemin de fer.' },
  { year: 1863, end: 1890, title: 'Phylloxéra', detail: 'Un insecte ravage les vignes françaises.' },
  { year: 1870, end: 1871, title: 'Guerre franco-prussienne', detail: 'Défaite de Sedan ; l’Alsace et la Moselle deviennent allemandes.' },
  { year: 1871, title: 'Troisième République et Commune de Paris', detail: '' },
  { year: 1882, title: 'École gratuite, laïque et obligatoire', detail: 'Lois Jules Ferry, de 6 à 13 ans.' },
  { year: 1889, title: 'Tour Eiffel', detail: 'Construite pour l’Exposition universelle de Paris.' },
  { year: 1905, title: 'Séparation des Églises et de l’État', detail: '' },
  { world: '14-18', year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: '1,4 million de soldats français tués.' },
  { world: 'grippe', year: 1918, end: 1919, title: 'Grippe espagnole', detail: 'Environ 250 000 morts en France.' },
  { year: 1919, title: 'Retour de l’Alsace-Moselle à la France', detail: 'Traité de Versailles.' },
  { world: 'crise1929', year: 1929, title: 'Grande crise économique', detail: 'Le krach de Wall Street touche la France à partir de 1931.' },
  { year: 1936, title: 'Front populaire', detail: 'Premiers congés payés (deux semaines) et semaine de 40 heures.' },
  { world: '39-45', year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Défaite de 1940, Occupation, Libération en 1944.' },
  { year: 1944, title: 'Droit de vote des femmes', detail: 'Elles votent pour la première fois en 1945.' },
  { year: 1945, title: 'Sécurité sociale', detail: 'Assurance maladie et retraites pour tous les salariés.' },
  { year: 1946, end: 1954, title: 'Guerre d’Indochine', detail: '' },
  { year: 1954, end: 1962, title: 'Guerre d’Algérie', detail: 'Plus d’un million et demi d’appelés du contingent.' },
  { year: 1958, title: 'Cinquième République', detail: 'Le général de Gaulle président.' },
  { year: 1960, title: 'Le nouveau franc', detail: '100 anciens francs deviennent 1 franc.' },
  { year: 1968, title: 'Mai 68', detail: 'Grèves et manifestations dans tout le pays.' },
  { year: 1974, title: 'Majorité à 18 ans', detail: 'Elle était à 21 ans.' },
  { year: 1981, title: 'Abolition de la peine de mort', detail: '' },
  { year: 2002, title: 'L’euro remplace le franc', detail: '1 euro = 6,56 francs.' },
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
  { year: 1958, end: 1963, title: 'Miracle économique', detail: 'L’industrie du Nord attire des millions d’Italiens des campagnes et du Sud.' },
  { year: 1975, title: 'Majorité à 18 ans', detail: 'Elle était à 21 ans.' },
  { year: 2002, title: 'L’euro remplace la lire', detail: '1 euro = 1 936,27 lires.' },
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
  { year: 2002, title: 'L’euro remplace le franc luxembourgeois', detail: '1 euro = 40,34 francs.' },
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
  { year: 1951, title: 'Baudouin devient roi', detail: '' },
  { year: 1960, title: 'Indépendance du Congo belge', detail: '' },
  { year: 2002, title: 'L’euro remplace le franc belge', detail: '1 euro = 40,34 francs.' },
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
  { world: '39-45', year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Bombardements, défaite, et des millions de réfugiés venus de l’Est.' },
  { year: 1949, title: 'Deux Allemagnes', detail: 'République fédérale à l’Ouest, République démocratique à l’Est.' },
  { year: 1961, title: 'Construction du mur de Berlin', detail: '' },
  { year: 1990, title: 'Réunification', detail: 'Le 3 octobre.' },
  { year: 2002, title: 'L’euro remplace le mark', detail: '1 euro = 1,96 mark.' },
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
  { year: 1971, title: 'Droit de vote des femmes', detail: 'Au niveau fédéral.' },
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
  { year: 1986, title: 'Entrée dans l’Europe', detail: 'Avec le Portugal.' },
  { year: 2002, title: 'L’euro remplace la peseta', detail: '1 euro = 166,39 pesetas.' },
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
  { year: 1974, title: 'Révolution des Œillets', detail: 'Le 25 avril, retour à la liberté.' },
  { year: 1986, title: 'Entrée dans l’Europe', detail: 'Avec l’Espagne.' },
  { year: 2002, title: 'L’euro remplace l’escudo', detail: '1 euro = 200,48 escudos.' },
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
  { year: 1980, title: 'Solidarność', detail: 'Le syndicat de Lech Wałęsa naît à Gdańsk.' },
  { year: 1989, title: 'Fin du régime communiste', detail: 'Premières élections en partie libres en juin.' },
  { year: 2004, title: 'Entrée dans l’Union européenne', detail: '' },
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
      return of('fr', FRANCE.filter((e) => e.year <= 1962))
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
    case 'autre':
      return []
  }
}

/** Un repère choisi pour une vie ; `country` est absent pour un repère mondial. */
export type LifeEvent = HistoricalEvent & { country?: Territory }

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
        if (!e.world) national.set(`${e.country}-${e.year}-${e.title}`, e)
        else told.set(e.world, (told.get(e.world) ?? new Map<Territory, LifeEvent>()).set(e.country, e))
      }
    }
  }
  const life: Stay = { from: stays[0].from, to: stays[stays.length - 1].to, territories: [] }
  const world: LifeEvent[] = []
  for (const e of WORLD) {
    const versions = e.world ? told.get(e.world) : undefined
    if (versions?.size === 1) world.push([...versions.values()][0])
    else if (overlaps(e, life)) world.push(e)
  }
  return [...world, ...national.values()].sort((a, b) => a.year - b.year)
}
