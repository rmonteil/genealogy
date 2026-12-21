# Audit UX/UI sur toutes les tailles d'écran

21 décembre 2026, avant la version qui suit la 0.3.0 (première avec l'APK Android). Robin signalait que certaines vues
étaient inutilisables sur téléphone. Cet audit compte comme l'audit UX/UI préalable à la prochaine version.

## Méthode

- Interface lancée avec Vite, cœur Rust simulé (`window.__TAURI_INTERNALS__.invoke` renvoie la sauvegarde réelle de
  l'arbre de Robin : 1 196 personnes, 17 actes, 42 sources), pilotée par Playwright (Chromium).
- 23 vues (Mes arbres, Arbre, fiche, fiche en modification, Frise, Histoire, Lignées, Découvrir, Parenté,
  Statistiques, Imprimer, Rapports, Documents, Carte, Recherches, Personnes connues, Vérifier, Fusionner, Sources,
  Historique, Sauvegarde, Réglages, menu « Plus »), en clair et en sombre, texte « Grand » (réglage par défaut).
- 6 tailles : téléphone 360 × 740 et 412 × 915 (agent Android, écran tactile), tablette 800 × 1280 et 1280 × 800
  (tactile), portable 1366 × 768, grand écran 1920 × 1080.
- Mesures automatiques sur chaque vue : largeur de la page comparée à la fenêtre, éléments coupés, cibles tactiles
  de moins de 44 px, textes de moins de 14 px.
- Captures avant / après : dossier du projet `captures-audit-responsive/` (`avant/<taille>/`, `apres/<taille>/`).

## Ce qui n'allait pas, et ce qui a été fait

Priorité : **P0** = vue inutilisable, **P1** = gêne forte, **P2** = finition. Statut : tout est **fait** dans la même PR.

| | Constat | Où | Correction |
|---|---|---|---|
| P0 | La carte n'avait aucune hauteur sous 900 px : seule la liste des lieux s'affichait | Carte, téléphone et tablette en portrait | Carte en haut (3/5 de l'écran), panneau dessous qui défile seul ; la carte se recalcule quand sa place change (rotation, fenêtre) |
| P0 | La page débordait à droite (jusqu'à 835 px pour 360) : il fallait faire glisser l'écran de côté | Sources, Vérifier, Statistiques, Frise, Réglages | Grilles bornées à la largeur, textes des boutons-cartes qui passent à la ligne, choix exclusifs sur deux lignes au besoin |
| P0 | Fenêtre « Modifier » coupée à droite (choix « Je ne sais pas » et champs tronqués) | Toutes les fenêtres de saisie, téléphone | Fenêtres en plein écran sous 600 px, boutons Annuler / Enregistrer collés en bas |
| P0 | Lien de parenté : les deux personnes côte à côte, noms coupés lettre par lettre | Parenté, téléphone | Les deux personnes l'une sous l'autre, bouton d'échange tourné |
| P1 | Arbre : le dessin réduit à 60 % de l'écran puis toute la page défilait pour lire le panneau | Arbre, Lignées, sous 900 px | Écran fixe : dessin en haut, panneau dessous avec son propre défilement ; avatar du panneau masqué (déjà sur la carte) |
| P1 | Recherche écrasée à « Rec… » par les boutons de zoom dans la barre d'app | Arbre, Lignées, Documents, téléphone | Titre et boutons en haut, recherche pleine largeur sur une deuxième ligne ; « 100 % » masqué (pincer pour zoomer) |
| P1 | Imprimer l'arbre : aperçu réduit à 48 px de large | Imprimer, sous 900 px | Réglages puis aperçu l'un sous l'autre |
| P1 | Rapports : deux zones qui défilent chacune dans une demi-hauteur | Rapports, sous 900 px | Toute la page défile ; marges du papier réduites |
| P1 | Titre coupé (« Histoir… », « Rapports … ») par un bouton à libellé | Histoire, Rapports, téléphone | Bouton en icône seule sur téléphone (libellé gardé pour les lecteurs d'écran et en info-bulle) |
| P1 | Frise : cartes larges de 160 px, colonne des années trop large, interrupteur « Événements historiques » coupé | Frise, téléphone | Colonne des années plus étroite, en-tête qui passe à la ligne |
| P2 | Filtres (puces) et boutons texte de 40 px de haut | Documents, Sources, Carte… sur écran tactile | 48 px au doigt (`pointer: coarse`), inchangé à la souris |
| P2 | Statistiques : cartes de 22rem plus larges qu'un téléphone, barres trop serrées | Statistiques, téléphone | Cartes à la largeur de l'écran, colonnes des barres resserrées |
| P2 | Créer un arbre : champ du nom étroit à côté du bouton | Mes arbres, téléphone | Champ pleine largeur, bouton dessous |
| P2 | Erreur Leaflet quand on quitte la carte avant la fin du chargement du fond | Carte | Chargement abandonné si l'écran est quitté |

## Ce qui allait déjà bien

- Barre de navigation en bas sur téléphone avec « Plus », rail dès 600 px : rien à changer.
- Portable et grand écran : aucun débordement, aucune cible trop petite relevée.
- Thème sombre : mêmes résultats que le clair sur toutes les tailles.

## Règles qui en découlent (reprises dans DESIGN.md)

- Une grille d'écran déclare `minmax(0, 1fr)` ; un bouton qui contient une phrase a `white-space: normal`.
- Écran à deux zones (dessin + panneau) : sous 900 px, dessin en haut et panneau dessous, chacun son défilement.
- Barre d'app avec recherche et boutons : passer `title` à `<TopAppBar>`, il réapparaît sur téléphone.
- Bouton à libellé dans la barre d'app : libellé dans `<span className="wide-label">`, icône seule sur téléphone.
- Toute feuille propre à un écran est chargée après `responsive.css` : y préfixer les adaptations par `.content`.

## Reste à surveiller

- La grille « Les dates qui reviennent » (Statistiques) défile de côté sur téléphone : voulu, 31 colonnes ne
  tiennent pas en 360 px ; ses cases de 19 px restent petites au doigt (le détail s'affiche aussi en texte).
- À vérifier sur un vrai téléphone Android : marges des zones système (encoche, barre de gestes).
