/**
 * Grands événements de l'histoire de France, pour situer la vie de nos ancêtres.
 * Liste volontairement courte : ce qui a pu changer la vie quotidienne d'une famille
 * (guerres, régimes, lois, épidémies, hivers terribles, inventions).
 */
export interface HistoricalEvent {
  year: number
  /** année de fin pour une période (guerre…) */
  end?: number
  title: string
  detail: string
}

export const HISTORY: HistoricalEvent[] = [
  { year: 1539, title: 'Ordonnance de Villers-Cotterêts', detail: 'Les curés doivent tenir les registres de baptêmes, en français.' },
  { year: 1598, title: 'Édit de Nantes', detail: 'Henri IV accorde la liberté de culte aux protestants.' },
  { year: 1610, title: 'Assassinat d’Henri IV', detail: 'Louis XIII devient roi à 8 ans.' },
  { year: 1643, title: 'Début du règne de Louis XIV', detail: 'Le plus long règne de l’histoire de France (72 ans).' },
  { year: 1667, title: 'Code Louis', detail: 'Les registres paroissiaux doivent être tenus en deux exemplaires.' },
  { year: 1685, title: 'Révocation de l’édit de Nantes', detail: 'De nombreux protestants fuient la France.' },
  { year: 1693, end: 1694, title: 'Grande famine', detail: 'Près d’1,3 million de morts en France.' },
  { year: 1709, title: 'Le « Grand Hiver »', detail: 'Froid extrême, récoltes perdues et famine.' },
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
  { year: 1816, title: 'L’« année sans été »', detail: 'Froid et pluie : mauvaises récoltes et disette.' },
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
  { year: 1914, end: 1918, title: 'Première Guerre mondiale', detail: '1,4 million de soldats français tués.' },
  { year: 1918, end: 1919, title: 'Grippe espagnole', detail: 'Environ 250 000 morts en France.' },
  { year: 1919, title: 'Retour de l’Alsace-Moselle à la France', detail: 'Traité de Versailles.' },
  { year: 1929, title: 'Grande crise économique', detail: 'Le krach de Wall Street touche la France à partir de 1931.' },
  { year: 1936, title: 'Front populaire', detail: 'Premiers congés payés (deux semaines) et semaine de 40 heures.' },
  { year: 1939, end: 1945, title: 'Seconde Guerre mondiale', detail: 'Défaite de 1940, Occupation, Libération en 1944.' },
  { year: 1944, title: 'Droit de vote des femmes', detail: 'Elles votent pour la première fois en 1945.' },
  { year: 1945, title: 'Sécurité sociale', detail: 'Assurance maladie et retraites pour tous les salariés.' },
  { year: 1946, end: 1954, title: 'Guerre d’Indochine', detail: '' },
  { year: 1954, end: 1962, title: 'Guerre d’Algérie', detail: 'Plus d’un million et demi d’appelés du contingent.' },
  { year: 1958, title: 'Cinquième République', detail: 'Le général de Gaulle président.' },
  { year: 1960, title: 'Le nouveau franc', detail: '100 anciens francs deviennent 1 franc.' },
  { year: 1968, title: 'Mai 68', detail: 'Grèves et manifestations dans tout le pays.' },
  { year: 1969, title: 'Premiers pas sur la Lune', detail: 'Neil Armstrong, le 21 juillet.' },
  { year: 1974, title: 'Majorité à 18 ans', detail: 'Elle était à 21 ans.' },
  { year: 1981, title: 'Abolition de la peine de mort', detail: '' },
  { year: 1989, title: 'Chute du mur de Berlin', detail: '' },
  { year: 2002, title: 'L’euro remplace le franc', detail: '1 euro = 6,56 francs.' },
  { year: 2020, title: 'Pandémie de Covid-19', detail: 'Premier confinement en mars.' },
]

/** Événements qui ont eu lieu (au moins en partie) entre deux années. */
export function eventsBetween(from: number, to: number): HistoricalEvent[] {
  return HISTORY.filter((e) => (e.end ?? e.year) >= from && e.year <= to)
}
