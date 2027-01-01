# Audit UX/UI avant la 0.3.0

21 décembre 2026. Audit fait sur la vraie application (Tauri, version de développement à jour de `main`),
avec l'arbre réel de la famille (583 personnes, 15 actes), fenêtre de 1280 × 860, en clair et en sombre,
puis en texte « Énorme » et dans la fenêtre minimale (800 × 600). Contrôles complétés par axe-core
(WCAG 2.1 A/AA et bonnes pratiques) sur 17 écrans × 2 thèmes, par un parcours au clavier (Tab) et par une
mesure des tailles de texte et de cibles.

Statistiques, Synchronisation, Histoire de sa vie et Imprimer l'arbre, arrivés dans `main` pendant l'audit, ont été
vérifiés ensuite avec la même méthode (voir « Écrans ajoutés pendant l'audit »).

Statut : **fait** = corrigé (P0 et P1 dans la PR #26, finitions P2 dans la PR suivante).

## Ce qui va bien

- Le style est cohérent d'un écran à l'autre : mêmes jetons M3, même barre d'app, mêmes listes, même bleu.
  Le thème sombre est soigné, aucun écran n'a été oublié.
- Aucun problème de contraste ni de libellé manquant relevé par axe-core sur les écrans standards.
- Texte de base à 18 px par défaut, réglable jusqu'à 23 px ; boutons de 48 px ; anneau de focus visible.
- Les modifications passent par un aperçu puis l'historique : les gestes risqués (délier un parent,
  supprimer une fiche) sont rattrapables.
- Les états vides expliquent quoi faire (« Si quelqu'un de la famille a une page Wikipédia, ouvrez sa fiche… »).
- Le vocabulaire est simple et en français courant, sans jargon technique.

## P0 : bloquant pour un public âgé

### 1. Trop d'onglets dans la barre de gauche (11) — fait

Arbre, Lignées, Découvrir, Documents, Carte, Recherches, Célébrités, Vérifier, Historique, Sauvegarde, Réglages :
au-delà de 7 entrées, une personne âgée ne lit plus la liste, elle cherche. Plusieurs entrées sont rares
(Célébrités, Historique) ou du même ordre (Sauvegarde, Réglages).

Recommandation : 8 entrées, rangées par fréquence d'usage.

| Avant | Après |
| --- | --- |
| Célébrités | carte « Personnes connues » dans **Découvrir**, à côté de Lien de parenté et Livre de famille |
| Historique | section « Cet arbre » de **Réglages** (et toujours « Annuler » dans le message après chaque modification) |
| Sauvegarde | section « Cet arbre » de **Réglages**, en premier |

La barre garde : Arbre, Lignées, Découvrir, Documents, Carte, Recherches, Vérifier, Réglages.
Les écrans enfants allument l'onglet parent (une fiche allume « Arbre », Sources allume « Documents »,
Fusionner allume « Vérifier », Sauvegarde et Historique allument « Réglages ») : on sait toujours où l'on est.

### 2. La barre de gauche déborde — fait

- Fenêtre minimale (800 × 600) : Vérifier, Historique, Sauvegarde et Réglages sont coupés et
  **inaccessibles** (la barre est fixe et ne défile pas).
- Texte « Énorme » : les libellés sont rognés des deux côtés (« ocuments », « echerches », « auvegarde »),
  la barre faisant 88 px quelle que soit la taille du texte.

Recommandation : barre qui défile si besoin, largeur qui suit la taille du texte, entrées plus serrées
quand la fenêtre est basse.

### 3. L'éventail est illisible au-delà de 4 générations — fait

À 5 générations (réglage par défaut) l'éventail est réduit à 83 % pour tenir : les noms des arrière-arrière-grands-parents
s'affichent en 10 px environ, 12 px pour la génération d'avant. C'est le texte le plus petit de l'application,
sur l'écran le plus « affectif ».

Recommandation : 4 générations par défaut (le choix de l'utilisateur reste mémorisé), et des caractères
plus grands à chaque génération.

### 4. Boutons de zoom de la carte minuscules — fait

Les boutons + et − de la carte font 30 × 30 px (la règle du projet est 48 px) et restent blancs en thème sombre :
la règle CSS prévue était écrasée par celle de Leaflet.

## P1 : gêne réelle, à corriger avant la version

### 5. Le nom de l'onglet ne correspond pas au titre de l'écran — fait

| Onglet | Titre affiché |
| --- | --- |
| Recherches | Espace de travail |
| Célébrités | Personnes connues |
| Carte | Carte des lieux |
| Vérifier | Vérifier l'arbre |

On clique sur « Recherches » et l'on arrive sur « Espace de travail » : on doute d'être au bon endroit.
Recommandation : même mot dans l'onglet et dans le titre (« Recherches », « Personnes connues » partout,
« Carte des lieux » et « Vérifier l'arbre » restent compréhensibles et commencent par le mot de l'onglet).

### 6. Écrans sans titre — fait

Arbre, Lignées, Documents et Sources remplacent le titre par la barre de recherche : un lecteur d'écran
n'annonce pas l'écran (axe : `page-has-heading-one`), et l'écran Arbre n'a pas de zone principale
(`landmark-one-main`). Recommandation : un titre caché pour les aides techniques, une zone `main` partout.

### 7. Onze arrêts au clavier avant le contenu — fait

Chaque écran commence par les onglets : il faut appuyer 11 fois sur Tab pour atteindre la recherche.
Recommandation : un lien « Aller au contenu » qui apparaît au premier Tab.

### 8. Documents : bouton « Sources » collé au bord, bouton flottant sur les vignettes — fait

Le bouton « Sources » touche le bord droit de la fenêtre ; le bouton « Ajouter des documents » cache le bas
de la dernière rangée de vignettes. Recommandation : marge à droite, espace sous la grille.

### 9. Fiche : titres de section et textes décalés — fait

Sur la fiche, les titres (« Documents et photos », « Sources », « Chercher sur Internet ») sont 16 px plus à droite
que les textes qu'ils annoncent. Recommandation : aligner textes et boutons de section sur leur titre.

### 10. Listes déroulantes coupées dans l'écran Arbre — fait

« Jusqu'aux arrière-grands-pare… » : le choix est coupé dès le texte « Grand ». Recommandation : libellés courts
(« 3 générations », « Arrière-grands-parents »…).

## P2 : finitions

11. Panneau de l'arbre : « né en 1987 » puis « Né à Montmorency » (majuscule incohérente, l'année répétée). — fait
12. Réglages : la ligne « version » n'est pas alignée sur le reste. — fait
13. Fiche : l'icône « délier » (maillon cassé) à côté de chaque parent, conjoint et enfant était peu parlante
    et très exposée. Elle passe dans un menu ⋮ par ligne (« Retirer ce lien », et « Modifier l'union » pour
    un conjoint). — fait
14. Documents : titres des vignettes coupés à deux lignes (« Mariage d'André Victor Leroy et… »).
    Trois lignes, titre complet en info-bulle, vignettes d'une rangée à la même hauteur. — fait
15. Largeurs de contenu différentes d'un écran à l'autre (Recherches, Vérifier, filtres de Documents ne commençaient
    pas au même endroit que Découvrir). Règle unique : textes et commandes à `--gutter` du bord, seules les cartes
    et bandeaux vont au bord. — fait
16. Écran d'accueil (« Mes arbres ») atteignable seulement depuis Réglages. Quand il y a plusieurs arbres, le panneau
    de l'écran Arbre montre le nom de l'arbre ouvert et un bouton « Changer ». — fait
17. Carte : les noms de pays s'affichaient dans leur langue. Fond « OSM France » (noms en français) ; les tuiles
    sont gardées dans un nouveau dossier `tuiles-fr/`, l'ancien `tuiles/` peut être supprimé. — fait

## Écrans ajoutés pendant l'audit

### Imprimer l'arbre — fait

- Réglages par défaut (A3, 4 générations) : l'écran s'ouvrait sur l'avertissement « Les noms seront très petits ».
  Le premier écran ne doit jamais commencer par un problème : 3 générations par défaut, lisibles en A3.
- L'avertissement donnait un conseil à appliquer soi-même. Il propose maintenant la correction en un clic
  (« Passer en A2 », « Une génération de moins »).
- Le choix du papier n'avait pas la coche des autres choix exclusifs de l'application ; listes déroulantes
  raccourcies comme sur l'écran Arbre (« Arrière-grands-parents »).

### Histoire de sa vie — fait

- Récit clair, bonne longueur de ligne, mention de l'origine du texte : rien de bloquant.
- Le bouton « copier » n'était qu'une icône en haut à droite, peu compréhensible : bouton « Copier le texte » avec
  son libellé.

## Règles à garder pour les prochains écrans

Ajoutées à `docs/DESIGN.md` :

- Pas de nouvel onglet : un nouvel outil va dans l'écran qui lui correspond (souvent Découvrir), sous forme de carte.
  La barre est limitée à 8 entrées.
- Le titre de l'écran reprend le mot de l'onglet.
- Aucun texte sous 14 px à l'écran, y compris dans les dessins (éventail, sablier, frise).
- Tout écran sans titre visible a un titre caché (`<TopAppBar title>` avec une barre de recherche le fait seul).
- Vérifier chaque écran en texte « Énorme » et dans la fenêtre minimale (800 × 600).

# Audit avant la 0.5.0

21 décembre 2026. 25 vues (tous les écrans, plus l'aperçu et le bilan de « Mettre à jour cet arbre », le détail de
l'historique et la synchronisation active), avec l'arbre réel (1 276 personnes) et une mise à jour simulée de 338 changements :
79 personnes nouvelles, 24 fiches complétées. Interface dans Chromium, cœur Rust simulé. Cinq réglages : téléphone 360 × 740,
tablette 800 × 1280, portable 1366 × 768 en clair et en sombre, fenêtre minimale 800 × 600 en texte « Énorme ».
Contrôles : axe-core, débordements, textes de moins de 14 px, boutons de moins de 40 px, lecture des captures.

| | Constat | Correction |
|---|---|---|
| P0 | L'aperçu d'une grosse mise à jour faisait 95 000 px de haut (222 000 sur téléphone), avec le bouton pour valider tout en bas sur ordinateur | À partir de 13 changements, regroupement par genre à déplier ; boutons toujours visibles ; de même dans l'historique et à la réception d'une synchronisation |
| P1 | Texte « Très grand » et « Énorme » : noms et dates coupés dans les cartes de l'arbre | Texte des cartes limité à 18 px, et arbre agrandi d'autant au départ (`cardZoom`) |
| P1 | Vérifier, téléphone : cartes d'alerte plus larges que l'écran | Grilles bornées (`minmax(0, 1fr)`) |
| P1 | Avant / après sur téléphone : trois colonnes, mots coupés lettre par lettre | Nom du champ, puis « Avant : » et « Après : » l'un sous l'autre |
| P1 | « Votre arbre est enregistré uniquement sur cet ordinateur », même synchronisé ou sur téléphone | Texte selon le cas |
| P2 | Bilan de la mise à jour : liste qui défile dans la page qui défile | Cinq différences, puis « Voir les N autres » |
| P2 | Barre du bas sur téléphone : « Plus » décalé | Quatre onglets de même largeur |
| P2 | Noms des onglets et petites mentions à 13,5 px (12 px en texte « Normal ») | 14 px au moins (`--md-label-medium`, `--md-label-small`, `--md-body-small`) |
| P2 | Titres coupés sur téléphone (« Historique des modifica… », fenêtres) | « Historique » ; le titre des fenêtres passe à la ligne |
| P2 | Carte, téléphone : échelle cachée sous la mention des auteurs | Échelle masquée sur téléphone |
| P2 | axe-core : cases de la grille des dates, titres des statistiques, éventail, aperçu des rapports au clavier | Rôles et niveaux corrigés ; plus aucune alerte |

Laissé tel quel : les cases de la grille « Les dates qui reviennent » (19 à 25 px, voulu, le détail s'affiche en texte)
et les liens de la mention OpenStreetMap.

# Audit avant la 0.7.0

22 décembre 2026. 23 vues, arbre réel (1 288 personnes), interface dans Chromium et cœur Rust simulé, mêmes cinq réglages et
mêmes contrôles que pour la 0.5.0.

| | Constat | Correction |
|---|---|---|
| P0 | Arbre par dates ouvert directement : les années de l'axe restaient en haut de l'arbre (une personne née en 1987 en face de 1847) | L'axe suit le défilement dès le premier affichage (`TimeAxis`) |
| P1 | Histoire de vie, téléphone : une adresse internet dans les notes élargissait la page (505 px pour 360) | Coupure des mots trop longs |
| P1 | Frise : adresse longue dans la description d'un acte, titres coupés | Colonne bornée, coupure des mots trop longs |
| P2 | Frise : transcription entière d'un acte (plus d'un écran) | Quatre lignes ; la carte ouvre l'acte |
| P2 | Fiche, téléphone et texte « Énorme » : « Arrière-grand-mère de… » coupé des deux côtés | Le texte passe à la ligne |

Laissé tel quel : les cases de la grille des dates (voulu) et, dans l'éventail, les noms abrégés à l'écran mais lus en
entier par les lecteurs d'écran (axe-core signale l'écart).

# Audit avant la 0.8.0

22 décembre 2026. 22 vues dont « Envoyer une branche » (avec et sans personne choisie), arbre réel (1 292 personnes), interface
dans Chromium et cœur Rust simulé, mêmes cinq réglages et mêmes contrôles (axe-core sauf sur tablette). Aucun débordement,
aucun texte de moins de 14 px.

| | Constat | Correction |
|---|---|---|
| P2 | Recherches : écran sans titre pendant le chargement | Barre avec le titre dès l'ouverture |
| P2 | Lien de parenté : « Ancêtre commun » sautait un niveau de titre | Titre de niveau 2 |
| P2 | Envoyer une branche : trop d'espace entre les sections | Espacement réduit |

Laissé tel quel : la grille des dates et les noms abrégés de l'éventail, comme pour la 0.7.0.

# Audit de performances et d'interface après la 0.8.0

22 décembre 2026. Arbre réel d'environ 1 300 personnes et 130 documents.

## Performances

Mesures dans la vraie application (Tauri, WebKitGTK, dessin sans carte graphique : un ordinateur ordinaire va plus vite),
0.8.0 comparée à cette version, le même jour, avec les mêmes gestes. « Bloqué » : temps pendant lequel la page ne répond pas.

| Geste | Avant | Après |
| --- | --- | --- |
| Documents : faire défiler (bloqué) | 2,5 s | 0,8 s |
| Documents : faire défiler (plus long arrêt) | 0,5 s | 0,1 s |
| Documents : chercher (bloqué) | 0,9 s | 0,3 s |
| Documents : ouvrir (bloqué) | 0,6 s | 0,3 s |
| Vérifier › Doublons (prêt en) | 0,33 s | 0,16 s |
| Liste Sosa (prêt en) | 0,26 s | 0,13 s |
| Sources (prêt en) | 0,19 s | 0,08 s |
| Arbre (prêt en) | 0,4 s | 0,4 s |
| Carte (prêt en) | 1,0 à 1,2 s | 1,1 à 1,2 s |
| Éventail, première ouverture (prêt en) | 0,2 s | 0,4 s |

- La cause principale était dans Documents : chaque carte chargeait la photo d'origine. Le cœur Rust fabrique maintenant
  des vignettes, gardées dans `vignettes/`, et répond sans bloquer la fenêtre.
- Les calculs lourds (doublons, contrôles, lieux) sont gardés tant que l'arbre ne change pas (`src/lib/perTree.ts`).
- L'éventail est plus lent la première fois, parce qu'il cherche la taille qui écrit chaque nom en entier. Les mesures sont
  gardées : les ouvertures suivantes prennent 0,1 s.
- Le cœur Rust n'est pas en cause : lire l'arbre prend environ 40 ms, préparer une modification moins de 10 ms.
- Reste à savoir : de près, déplacer un grand arbre déplié garde de petits à-coups (environ 0,1 s) sans carte graphique,
  dus au dessin des cartes.

## Interface

29 écrans dans 6 réglages (téléphone, tablette, ordinateur, sombre, texte « Énorme », téléphone sombre et « Énorme »), avec
axe-core, la recherche de débordements et celle des textes sous 14 px : aucune page ne déborde, aucun texte sous 14 px.

| Constat | Correction |
| --- | --- |
| Après un appui sur une personne dans l'arbre, aucun moyen de revenir | « Revenir à… », dernières personnes vues, vrai historique |
| La flèche menait à un écran fixe, pas à celui d'où l'on venait | Elle ramène à l'écran d'où l'on vient, à la même hauteur |
| Le bouton retour du téléphone quittait l'écran quand une fenêtre était ouverte | Il ferme d'abord la fenêtre |
| L'arbre se repliait au retour d'une fiche | Il reste déplié |
| Un acte ne pouvait pas être agrandi dans l'application | « Voir en grand » |
| Listes déroulantes de tout l'arbre (document, piste, proche existant) | Recherche par le nom |
| Barre de recherche peu visible et titres coupés dans les fenêtres | Corrigé |
| Petits boutons icônes de 36 px | 40 px |
| Doublons et résumé Sosa trop larges sur téléphone | Une seule colonne, tableau plus compact |
| Une erreur imprévue laissait une fenêtre blanche | Message, « Réessayer », navigation conservée |

Laissés tels quels : les cases du calendrier des dates (19 à 25 px, pour montrer l'année entière) et le titre
« Histoire de sa vie », coupé seulement sur téléphone en texte « Énorme ».

# Contrôle d'« Imprimer l'arbre » pour la 0.9.0

22 décembre 2026. Arbre réel (1 320 personnes), six réglages (clair, sombre, téléphone, texte « Énorme » en 800 × 600, par
dates, affiche), axe-core sans alerte, aucun débordement, aucun texte de moins de 14 px, PDF de l'arbre réel (76 pages) généré et regardé en entier, en vue réduite.

| | Constat | Correction |
|---|---|---|
| P1 | Tout l'arbre d'un seul tenant : une bande de 12 m, plus de 200 feuilles | Groupes numérotés rangés les uns sous les autres, environ 80 feuilles |
| P2 | Numéros des feuilles posés sur les cartes dans l'aperçu | Plus petits, dans le coin de la feuille |
| P1 | Traits d’union passant derrière les cartes d’oncles et de cousins | Le trait du couple passe sous la rangée |
| P2 | Croix de repère superposées dans les coins | Écartées des coins |

# Contrôle avant la 0.10.0

22 décembre 2026. Arbre réel (1 360 personnes), 24 écrans dans cinq réglages (clair, sombre, 800 × 600 en texte « Énorme »,
téléphone de 360 px, téléphone sombre et « Énorme »), avec axe-core : aucune alerte, aucune page qui déborde, aucun texte
de moins de 14 px. Clic droit, clavier et glisser vérifiés aussi dans WebKitGTK.

| | Constat | Correction |
|---|---|---|
| P1 | Menu ⋮ de la fiche coupé à gauche sur téléphone en texte « Énorme » | Largeur limitée à l'écran, libellés sur deux lignes si besoin |
| P1 | Statistiques sur téléphone : libellés coupés (« Cultivateu-r », lieux avec « … ») | Libellé entier au-dessus de sa barre |
| P1 | Personnes remarquables sur téléphone : les raisons remplissaient l'écran avant la première personne | Une seule ligne qui défile |
| P2 | Double-clic sur « Plus d'actions » : le deuxième clic tombait sur « Supprimer » | Le deuxième clic est ignoré |
| P2 | Deux-points seul en début de ligne dans les chiffres | Espace insécable |

Laissés tels quels : les cases du calendrier des dates, et les titres d'écran coupés sur téléphone en texte « Énorme ».

# Contrôle avant la 0.10.1

22 décembre 2026. Arbre réel (1 492 personnes), 25 écrans et fenêtres dans les cinq mêmes réglages, avec axe-core : aucune
alerte, aucune page qui déborde, aucun texte de moins de 14 px. Mise à jour, comparaison et réunion des documents essayées
aussi dans l'application (WebKitGTK), d'une ancienne sauvegarde à la nouvelle.

| | Constat | Correction |
|---|---|---|
| P1 | Bilan de mise à jour : « fusionnez depuis Vérifier », où la paire ne figurait pas toujours | Bouton « Comparer » pour chaque paire |
| P1 | Le bilan disparaissait dès qu'on ouvrait une fiche | On le retrouve en revenant |
| P2 | Les personnes à comparer passaient après une longue liste de différences | Placées en premier, et annoncées dans l'aperçu |
| P2 | Fusion de deux fiches : les notes communes étaient recopiées deux fois | Lignes communes gardées une seule fois |

# Contrôle avant la 0.11.0

23 décembre 2026. Arbre réel (1 540 personnes, 12 pistes), 14 écrans et les fenêtres d'une piste dans les cinq mêmes réglages
(clair, sombre, 800 × 600 en « Énorme », téléphone, téléphone sombre en « Énorme »), avec axe-core.

| | Constat | Correction |
|---|---|---|
| P1 | « Voir ses pistes » : la piste pouvait être hors de l'écran | L'arbre se place pour montrer la piste, avec la personne si les deux tiennent |
| P1 | Confirmer un enfant : l'autre parent était choisi d'avance | « Je ne sais pas » par défaut |
| P1 | Recherches : le texte d'une piste serré à côté de ses boutons, carte trop large sur téléphone | Texte sur toute la largeur, boutons dessous |
| P1 | Téléphone en « Énorme » : Découvrir et les sources d'une fiche dépassaient de l'écran | Une seule colonne, boutons sous le texte |
| P2 | « Voir sa fiche · 4 documents » coupé en « Énorme » | Le bouton grandit |
| P2 | Supprimer une piste ne demandait rien | Confirmation, qui rappelle qu'on peut l'écarter |
| P2 | Titres sautant un niveau dans Recherches | Niveaux corrigés |

Laissé tel quel : le nom lu à voix haute pour la case centrale de l'éventail (Lignées) n'est pas mot à mot le texte affiché.

# Contrôle avant la 0.11.1

23 décembre 2026. Version limitée aux fenêtres : formulaire d'une fiche, aperçu et question « Fermer sans enregistrer ? »
avec un arbre d'essai, dans les cinq mêmes réglages, avec axe-core : aucune alerte. Clic à côté, double-clic, glisser commencé dedans,
Échap, toucher et bouton retour essayés un par un ; clic, glisser et saisie aussi dans WebKitGTK.

| | Constat | Correction |
|---|---|---|
| P1 | Après « Ne rien changer » dans l'aperçu, « Enregistrer » restait grisé dans la fiche | Le bouton redevient actif |
| P1 | Échap dans une image en grand ou un choix de personne fermait aussi la fenêtre du dessous | Seule la fenêtre du dessus se ferme |
| P1 | Téléphone et texte « Énorme » : « Ajouter un métier, un nom de jeune fille… » coupé | Le texte passe à la ligne |

# Contrôle avant la 0.12.0

24 décembre 2026. Version limitée à l'écran Arbre : arbre réel (1 640 personnes, 13 pistes), lieux et métiers affichés, en clair,
sombre, 800 × 600 en « Énorme », téléphone, téléphone sombre en « Énorme », et rangé par dates, avec axe-core. Aucune page ne
déborde, et aucun texte ne dépasse de sa carte, arbre entièrement déplié (575 cartes) dans trois tailles de texte.

| | Constat | Correction |
|---|---|---|
| P1 | De loin, allumer « lieux » agrandissait les cartes sans rien montrer | « L'arbre est trop petit pour les lire » et « Agrandir pour lire » |
| P1 | Par dates, une carte plus haute aurait décalé un jeune parent (« Dates à vérifier » à tort) | Les années s'écartent avec les cartes |
| P2 | Point-virgule seul en début de ligne | Espace insécable |

Laissé tel quel : de loin, le nom lu à voix haute n'est pas mot à mot le texte affiché (déjà le cas avant).

# Audit de lisibilité, toutes tailles et tous publics (après la 0.12.0)

24 décembre 2026, à la demande de Robin : très lisible et simple pour des retraités qui voient mal, sans infantiliser un
utilisateur jeune. Mené avec les personnes de `docs/PERSONAS.md`, sur l'arbre réel (1 642 personnes), interface dans Chromium et
cœur Rust simulé. 27 vues ; huit écrans : téléphone debout (360 × 740) et couché (740 × 360), tablette debout, fenêtre minimale
(800 × 600), portable (1366 × 768), 1920 × 1080, 2560 × 1440 ; de la plus petite à la plus grande taille ; clair, sombre, contraste
renforcé ; axe-core. Tous les croisements n'ont pas été faits : les extrêmes d'abord.

| | Constat | Pour qui | Correction |
|---|---|---|---|
| P0 | Le réglage de taille n'agrandissait que le texte : à « Énorme », icônes, boutons, champs et espaces restaient petits ; à « Normal », ils restaient gros | Tous | Toutes les dimensions suivent la taille (`--u`, `--s`) ; cinq tailles, de 16 à 28 px |
| P0 | L'arbre s'ouvrait sans montrer les parents : quatre générations les rejetaient à plus d'un écran du centre | Tous | Autant de générations que la place en permet avec les deux parents visibles (`openingAncestors`) ; le reste se déplie |
| P0 | Téléphone : le panneau prenait la moitié de l'écran, une seule carte visible | Léa, Karim | Panneau replié sous le dessin : la personne, « Voir sa fiche », « Affichage » |
| P0 | Téléphone couché : barre d'onglets coupée après « Carte », dessin de 150 px de haut | Karim | Quatre onglets et « Plus », panneau sur une ligne |
| P1 | Grande taille et fenêtre basse : derniers onglets hors de l'écran, sans indice | Monique | Les onglets se resserrent, les huit restent visibles |
| P1 | « Modifier », « Voir tout l'arbre », « Recentrer » : des icônes seules | Monique | Le nom est écrit dès qu'il y a la place |
| P1 | Taille du texte en bas des réglages, noms qui jugent (« Énorme ») | Tous | « Affichage » en premier, noms neutres, un « Aa » par taille ; proposé aussi au tout premier lancement |
| P1 | Pas de contraste renforcé | Monique, Gérard | Réglage « Contraste renforcé », en clair et en sombre |
| P1 | Téléphone : le choix actif ne se voyait qu'à une teinte pâle | Monique | Contour épais et gras |
| P1 | Titres coupés sur téléphone (« Casimir Prosp… », « Arbre : Fa… ») | Tous | Deux lignes ; « Arbre » |
| P2 | Pas de raccourci pour la taille | Léa | Ctrl et « + », Ctrl et « − » (devant un dessin, ils zooment dessus) |
| P2 | Éventail minuscule sur téléphone, et perdu sur un grand écran | Tous | Trois générations au départ sur petit écran, dessin agrandi sur grand écran |

Laissés tels quels :

- l'éventail vu en entier sur téléphone garde des noms de 9 à 10 px (7 à 8 avant) : il faut pincer pour lire ;
- au téléphone, le texte s'arrête à 6,4 % de la largeur : « Maximum » n'est proposé que si l'écran peut le donner ;
- les cases du calendrier des dates (19 px sur téléphone) ;
- fiche d'un document et lecture des actes : traitées à part.

Pas vérifié : un vrai téléphone Android, Windows et macOS.

## Arbre complet, oncles, tantes et cousins

Même jour, à la demande de Robin, qui ne trouvait pas sa cousine dans l'arbre. Mêmes personnes, même arbre réel ; téléphone debout et
couché, 800 × 600 au maximum, portable, 2560 × 1440, tablette sombre ; axe-core sans alerte ; un aperçu dans WebKitGTK.

| | Constat | Pour qui | Correction |
|---|---|---|---|
| P0 | D'un seul tenant, 1 642 personnes font un ruban près de quarante fois plus large que haut, illisible | Tous | Familles rangées aux proportions de l'écran, titres qui gardent leur taille de loin |
| P0 | 1 700 cartes à redessiner : plus d'une seconde et demie à l'ouverture | Tous | Un seul dessin de loin : un quart de seconde (ordinateur de test) |
| P0 | Téléphone : la vue des cousins s'ouvrait sans montrer le cousin | Léa, Karim | Cadrée sur la personne et son cousin le plus proche |
| P1 | De loin, impossible de toucher une carte de 10 px | Monique | Toucher une famille l'agrandit ; un repère montre où est la personne choisie |
| P1 | « Tout voir » (zoom) et « Voir l'arbre complet » se confondaient | Tous | Le bouton de zoom s'appelle « Vue d'ensemble » |
| P1 | Choix possible seulement au clic droit | Monique | Les trois vues sont écrites dans le panneau, avec le nombre de personnes |

Laissés tels quels : en fenêtre 800 × 600 à la taille « Maximum », le dessin n'a plus que 100 px de haut ; sur téléphone, seules les
grandes familles ont leur titre de loin.

## Recherche de mise à jour

26/12/2026, avant la 0.16.1. Réglages et bandeau, téléphone (Pixel 5) et ordinateur, avec un cœur qui ne répond jamais.

| | Constat | Pour qui | Correction |
|---|---|---|---|
| P0 | Téléphone : bouton grisé sans fin, aucun message | Tous | Recherche réparée, abandon après 20 secondes avec un message |
| P1 | Téléphone : messages courts sur la moitié de la largeur, « Fermer » coupé | Tous | Toute la largeur utile |

Pas vérifié : l'ouverture de l'APK dans le navigateur d'un vrai téléphone.

## Organisation d'ensemble

26/12/2026, avant la 0.17.0. Tous les écrans, à 1366 × 900, 800 × 600 en « Maximum », 360 × 740 et 740 × 360, avec un cœur simulé.

| | Constat | Pour qui | Correction |
|---|---|---|---|
| P0 | Arbre : la personne, l'affichage et l'aide mélangés dans le panneau de gauche | Tous | À gauche la personne, le reste dans « Affichage » |
| P0 | Réglages : trois lignes difficiles à distinguer pour les arbres, la sauvegarde et le dossier | Monique, Gérard | Une ligne par sujet, dossier des données dans Sauvegarde |
| P1 | Choisir une personne, changer de vue, ajouter, imprimer : un geste différent par écran | Tous | Composants communs, « Mêmes gestes partout » dans DESIGN.md |
| P1 | Carte sur téléphone réduite par sa liste | Léa, Karim | Liste repliée sous « Lieux et filtres » |
| P1 | La fiche fait perdre sa place dans l'arbre | Tous | Fiche à droite du dessin sur ordinateur |
| P2 | Icônes décalées dans les choix, les listes et les pastilles | Tous | Une seule règle, alignement à gauche |

# Audit de performances de toutes les vues, après la 0.20.0

1er janvier 2027. Arbre réel : 1 908 personnes, 800 documents, 642 sources et 3 221 citations. 31 écrans et 23 gestes, dans la vraie
application Linux, ancienne et nouvelle version en alternance, sans carte graphique (un ordinateur ordinaire va plus vite). Deux modes de
WebKitGTK : dessin par le processeur (médiane de deux ou trois passages), et carte graphique simulée (un passage).

| Geste | Processeur, avant | après | Carte simulée, avant | après |
|---|---|---|---|---|
| Éventail « Toutes », un pas de zoom | 149 ms | 53 ms | 316 ms | 94 ms |
| Arbre complet, un pas de zoom | 57 ms | 30 ms | 125 ms | 50 ms |
| Sources, une image du défilement | 30 ms | 17 ms | 52 ms | 20 ms |
| Sources, ouverture | 342 ms | 278 ms | | |

Avec 5 400 000 caractères de transcriptions (quatre fois plus qu'aujourd'hui), chercher dans Documents prend 4 ms de calcul par lettre au
lieu de 15 à 35. Sur un Chromium au format téléphone, ralenti quatre fois, Sources s'ouvre en 0,85 s au lieu de 1,45 s.

- Pendant un zoom, WebKitGTK redessinait une large bande autour de la zone visible. `useZoomPan` l'évite le temps du geste.
- L'éventail « Toutes » dessinait aussi les noms illisibles. Sous 3 px ils attendent qu'on zoome (ordinateur seulement : dans le
  Chromium ralenti, les ajouter et les retirer doublait le temps d'un pas).
- `content-visibility` sur chaque ligne accélère l'ouverture mais freine le défilement : Sources et Vérifier passent par paquets de 20.
- Sources parcourait les 3 221 citations pour chacune des 642 sources, à chaque lettre tapée.

Essayé et laissé de côté : `will-change` sur les dessins (cinq fois plus lent dans l'éventail), `text-rendering`, et un calcul d'avance des
tailles de texte (un quart de mesures en moins, aucun temps gagné).

Laissé tel quel : les autres écrans s'ouvrent en moins de 0,4 s, le démarrage affiche la fenêtre en une seconde environ et l'arbre 0,4 s plus tard ;
déplacer l'arbre ou l'éventail est fluide. Restent une seconde à la toute première ouverture de l'éventail « Toutes », un à deux secondes à
la première ouverture de la carte, et de petits à-coups la première fois qu'on fait défiler Documents (création des vignettes).

Pas vérifié : un vrai téléphone Android, un ordinateur avec sa carte graphique, la carte avec ses tuiles et ses lieux (pas d'Internet ici).

# Audit avant la 0.21.0

1er janvier 2027. Les 24 écrans avec l'arbre réel, à 1366 × 900, 360 × 740, 740 × 360, 800 × 600 et 412 × 860 (ces deux derniers en
« Maximum »), axe-core en 1366 et 360. Puis, de près, la liste « À vérifier » d'Exporter, « Lire l'acte » avec des transcriptions de
1 700 mots et leur traduction, et la mise à jour depuis une sauvegarde dans la vraie application Linux.

| | Constat | Pour qui | Correction |
|---|---|---|---|
| P0 | Petit écran : le mot touché et « Corriger » cachés par le panneau du mot | Monique, Léa | Trois lignes de texte toujours visibles, panneau réduit à ses boutons |
| P1 | Acte en plusieurs images : fermer et rouvrir pour chaque page, avec le même texte | Tous | « Page 1 sur 3 » et deux flèches sur l'image, le texte garde sa place |
| P1 | Toute la transcription passait en bleu en touchant un mot, sans repère sur l'image | Tous | Seul le mot est marqué |
| P2 | Sources : filtres dans un ordre de hasard, « Autre » en deuxième | Gérard | Toujours le même ordre, « Autre » à la fin |
| P2 | « 1885 fiches », « 1908 personnes » | Tous | Espace des milliers, comme ailleurs |

Laissé tel quel : la liste « À vérifier » n'en montre que cinq d'emblée, chacune avec la raison et le passage ; sans transcription, un nom
visible seulement sur l'image n'est pas trouvé, et l'écran le dit. Pas vérifié : un vrai téléphone Android.
