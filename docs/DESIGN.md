# Guide d'interface

L'application reprend le style de **Robliv** (`rmonteil/robliv`, voir son `docs/DESIGN.md`) :
Material Design 3, schéma « tonal spot » généré depuis le bleu calme `#4a6fa5`, police système (Roboto),
icônes Material Symbols Rounded en SVG, clair et sombre.

## Règles

- **Jetons** : `src/styles/m3.css` est une copie des jetons et composants de base de Robliv (`src/app.css`).
  Aucune couleur, taille de police ou rayon en dur dans `src/index.css` ou les composants : utiliser les `--md-*`.
  Si Robliv fait évoluer ses jetons, recopier le fichier.
- **Icônes** : `<Icon name>` (`src/components/icons.ts`), jamais d'emoji ni de caractère Unicode comme icône.
- **Navigation** : rail à gauche à partir de 600 px, barre en bas sur téléphone, **8 entrées au plus** :
  Arbre, Lignées, Découvrir, Documents, Carte, Recherches, Vérifier, Réglages. Pas de nouvel onglet : un nouvel outil
  va dans l'écran qui lui correspond (souvent une carte dans Découvrir) et allume l'onglet parent (`also` dans `src/App.tsx`).
  Personnes remarquables est dans Découvrir.
- **Réglages** : Affichage, puis l'arbre ouvert (sous son nom), puis l'application. Une ligne par chose à faire, un seul sujet par
  écran : Synchronisation, Sauvegarde (copie pour soi), Exporter ou partager (fichier pour d'autres), Historique, Renommer. Deux
  lignes ne doivent pas pouvoir se confondre à la lecture de leur seul titre. Supprimer un arbre se fait dans la liste des arbres (⋮).
  Le dossier où l'application enregistre ses données est en bas de Sauvegarde : personne n'en a besoin au quotidien.
- **Écran Arbre** : à gauche, seulement ce qui concerne la personne choisie (sa fiche, qui voir autour d'elle), sans défiler à 1366 × 820
  en taille « Moyen ». Ce qui est général (comment l'arbre est dessiné, légende, aide) est au-dessus du dessin, à côté du zoom, dans le
  bouton « Affichage » (`<BarPanel>`), qui compte les options allumées. Une nouvelle option s'ajoute là. Une vue passagère (cousins, tout
  l'arbre, pistes d'une personne) a son bandeau au-dessus du dessin pour en sortir. Une action sur une personne va dans ses raccourcis.
- **Mêmes gestes partout** : avant d'écrire un écran, reprendre ces composants plutôt que d'en faire une variante.
  - *Titre* : le mot de l'onglet, ou de la ligne qui y mène (Découvrir, Réglages), sans le rallonger. Chaque écran commence par une
    `<TopAppBar>` ; un écran enfant a une flèche de retour, jamais de lien « ← Retour ». Si la barre est une recherche, passer quand même
    `title` (titre caché). Fiche, frise et histoire d'une personne : `scrolledTitle` remet son nom en haut quand on descend.
  - *À côté d'un dessin ou d'un aperçu* (Arbre, Lignées, Carte, Livre et fiches, Imprimer) : à gauche, de qui on parle puis
    `<ViewChoice>`, ce qu'on regarde, avec l'explication du seul choix actif. Dans la barre, `<ZoomActions>`, puis « Affichage »
    (`<BarPanel>`) pour les réglages du dessin, la légende et l'aide.
  - *Parties d'un écran* (Documents et Sources, Recherches, Vérifier) : `<Tabs>` tout en haut, puis la phrase d'explication.
  - *Trier une liste* : `<Filters>` juste au-dessus, au pluriel, chacun avec son nombre, coche sur l'actif. Une puce ne sert à rien
    d'autre qu'à trier ou à mener ailleurs : une option s'allume avec un `.switch`.
  - *Une réponse parmi deux à quatre mots courts* : `<Segmented>`. Dès que les mots sont longs : `<ViewChoice>`, ou des
    `.merge-choice` quand chaque réponse demande une phrase (Exporter).
  - *Choisir une personne* : `<PersonField>` dans un écran ou un formulaire, `<PersonSearch>` dans la barre d'un dessin,
    `<PersonPicker>` pour une action qui commence par « qui ? ». Jamais un `<select>` de tout l'arbre.
  - *Action principale* : ajouter quelque chose à une liste, bouton flottant « Ajouter… » ; obtenir un fichier ou un papier, bouton plein
    dans la barre d'app ; un formulaire à remplir de haut en bas (Exporter), bouton plein à la fin.
  - *Rien à montrer* : `<EmptyState>`, ce qui manque puis quoi faire.
  - *Icônes* : à gauche du texte, à la même distance du bord sur toutes les lignes d'une liste ou d'un choix (un rond vide si le choix n'a
    pas de dessin). Le décalage de `-8` ne vaut que pour l'icône en tête d'un bouton à large marge.
  - *Marges* : tout commence et finit à la même distance du bord (`--gutter`), cartes comprises.
  - *Nombres* : `toLocaleString('fr-FR')` dès qu'ils peuvent dépasser mille.
- **Retour** (`src/lib/navigation.tsx`) : la flèche ramène à l'écran d'où l'on vient ; `backTo` ne sert que si
  l'application s'est ouverte directement sur l'écran. Choisir une personne dans un dessin est une étape de l'historique
  (`useTrail`), avec « Revenir à… » (`<VisitedTrail>`) au-dessus. Changer une vue ou un filtre n'en est pas une (`replace`).
- **Recherche avec l'IA** (docs/RECHERCHE-IA.md) : montrer avant l'envoi le texte exact qui part, dire ce que cela consomme,
  pouvoir arrêter, écrire « à vérifier » sur chaque résultat. La fonctionnalité s'appelle « Avec l'IA », sans nom de marque.
- **Fiches** : s'ouvrent en lecture (seulement les informations connues) ; « Modifier » (crayon) dans la barre d'app,
  actions rares ou destructrices dans le menu ⋮.
- **Fiche à côté d'un dessin** (`src/lib/sheet.ts`, `<PersonSheet>`) : depuis l'arbre, les lignées et la carte, la fiche s'ouvre à droite
  (`?fiche=` dans l'adresse) et le dessin garde sa place et son zoom. Tant qu'elle est ouverte, toucher quelqu'un change la fiche sans
  bouger le dessin ; « Mettre au centre » le fait sur demande. Elle prend la place du panneau de gauche, sauf sur un grand écran où les deux
  tiennent. Sans la place (téléphone, petite fenêtre) et depuis les listes, la fiche a son propre écran, et le retour ramène l'arbre là
  où on l'avait laissé. Toujours ouvrir une fiche avec `useSheet().open(id)`, qui choisit. Le contenu est le même partout
  (`<PersonDetails>`) : il doit tenir dans 360 unités de large, avec `@container fiche` et non `@media`.
- **Confirmations** : dialogue M3 (`useUi().confirm`) avec un verbe précis ; messages brefs en snackbar
  (`useUi().snackbar`). Jamais `alert`, `confirm`, `prompt`.
- **Arbre par dates** (`src/lib/timeLayout.ts`) : le haut d'une carte tombe sur l'année de naissance, à échelle constante.
  Une année estimée (`src/lib/birthYears.ts`) est toujours signalée, n'est jamais enregistrée, et n'est pas écrite pour
  une personne peut-être vivante. Les cases « Ajouter… » n'existent que dans l'arbre par générations.
- **Arbre par durées de vie** (`src/lib/lifeLayout.ts`, fin de vie dans `src/lib/lives.ts`) : pour voir qui a pu connaître qui. Une carte
  va de la naissance au décès, à la même échelle pour tous ; deux contemporains sont donc toujours côte à côte : ancêtres à gauche, conjoints
  et enfants à droite. Un décès n'est jamais estimé : sans date, la couleur s'arrête à la dernière année prouvée (mariage, naissance d'un
  enfant) puis s'estompe. Une carte trop courte pour le nom est complétée en blanc, sans couleur. Un trait qui croise quelqu'un d'autre
  repasse par-dessus sa carte, jamais sur son nom, et un point marque le parent. Écrire « ont pu se connaître », jamais « se sont connus ».
- **Frise de vie** (`src/lib/countries.ts`, `src/lib/history.ts`) : les événements historiques suivent le pays où la personne
  vivait, déduit des lieux écrits dans l'arbre (rien en ligne, rien d'enregistré). Départ non daté : les deux pays sont
  montrés et l'écran le dit. Chaque événement porte son origine (Monde, Europe, un pays), que l'on peut éteindre dans « Affichage ».
  Un événement secondaire est `minor` : visible seulement avec « Tous », pour ne pas noyer la vie de la personne. Vérifier chaque
  date sur une source, rester neutre sur la politique récente. Nouveau pays : un `Territory` et une liste dans `history.ts`.
- **Noms jamais coupés** dans l'arbre et les lignées : `fitText` (`src/lib/textFit.ts`) choisit la plus grande taille qui fait
  tenir le nom entier dans son cadre ; pas de « … » ni de `line-clamp` sur un nom de personne.
- **Carte** (`src/lib/geocode.ts`) : un lieu n'est cherché que dans le pays et la région écrits ; une position moins précise
  (commune à la place du hameau) est signalée. Si la recherche change, augmenter `GEOCODE_METHOD`.
- **Pistes** (`src/components/leads.tsx`) : personnes possibles, jamais dans `TreeData`, donc jamais comptées. Pointillé rond et teinte
  `tertiary` avec l'étiquette « Piste » ; les tirets et l'étiquette « Probable » restent réservés aux personnes de l'arbre.
- **Lieux et métiers sur les cartes** (`src/lib/cardFacts.ts`) : éteints par défaut, écrits comme sur la fiche, jamais coupés. La carte
  grandit (`cardHeight`, `LayoutNode.h`) : dans l'arbre à l'écran, utiliser `heightOfNode(n)` et non `CARD_H`. Un seul lieu
  de vie : adresse, commune et date ; plusieurs : les communes seulement, la fiche donne le détail. Sans lieu de vie connu, la ligne
  « Enfants nés à… » donne un indice, sans affirmer que la personne y habitait.
- **Lieux de vie** (`src/components/residences.tsx`, `index.homesOf`) : liste de la fiche, par date, les non datés à la fin. Commune et
  adresse sont deux champs : la carte et la recherche de position n'utilisent que la commune. La source se choisit parmi celles déjà
  citées sur la fiche ; sans source, la ligne le dit. On n'écrit jamais un lieu de vie déduit d'une naissance ou d'un mariage.
- **Ce que montre l'arbre** (`?vue=`, « Qui voir dans l'arbre » dans le panneau) : ancêtres et descendants (par défaut), `cousins`, `complet`.
  Les deux dernières viennent de `familyLayout.ts` et ont un bandeau avec « Quitter cette vue ». Dans l'arbre complet, le dessin
  part toujours de la personne principale et ne change pas quand on choisit quelqu'un : on s'y repère comme sur une affiche. Vu de
  loin, c'est un seul SVG (`WholeMap`) : une carte par personne rendrait chaque zoom lent. Pas de pistes, de dates ni de cases
  « Ajouter » dans ces vues.
- **Frères et sœurs** (`siblings` dans `layout.ts` et `timeLayout.ts`, `siblingGroups` dans `family.ts`) : ceux de la personne au centre
  seulement, sinon l'arbre devient illisible ; pour ceux d'un ancêtre, on le met au centre et l'interrupteur reste allumé. Aînés à gauche,
  cadets à droite du conjoint, demi-frères aux deux bouts avec leur propre trait. « Demi- » n'est écrit que si les deux parents sont
  connus des deux côtés. La case « Ajouter un conjoint » s'efface quand il y a des cadets.
- **Raccourcis d'une personne** (clic droit, appui long, touche Menu) : tout élément qui montre une personne de l'arbre porte
  `{...personTarget(id)}` (`src/lib/personShortcuts.ts`) ; `PersonMenuProvider` écoute pour toute l'application. Une nouvelle
  action s'ajoute dans `personShortcuts`, qui sert aussi au menu ⋮ de la fiche : 6 entrées au plus dans `main`, le reste dans
  `more`. Ne pas marquer les listes où l'on choisit quelqu'un (`<PersonPicker>`, formulaires) : partir ferait perdre la saisie.
- **Personnes remarquables** (`src/lib/highlights.ts`) : l'application repère ce qui est écrit clairement (métier, dates, lignes
  « Première Guerre mondiale : … » des notes) sans rien enregistrer ; un indice mince n'est qu'une proposition, un nom ne prouve
  rien. Le choix fait à la main l'emporte. Chaque carte dit pourquoi en une phrase, et « Selon la famille » ou « À vérifier »
  quand la fiche le dit. Nouvelle raison : `REASONS`, et son icône dans `src/components/highlights.tsx`.
- **Lire un acte** (`src/components/ActReader.tsx`) : image et texte côte à côte, l'un sous l'autre sur un téléphone tenu droit. Un repère
  dont la place n'est pas sûre n'est pas montré : la ligne entière l'est, et l'écran le dit. Tout ce qui marche au survol marche aussi au
  toucher et au clavier. Voir `docs/LECTURE-ACTES.md`.
- **Longs textes** (`src/components/LongText.tsx`, règles dans `src/lib/longText.ts`) : tout texte libre de l'arbre passe par `<LongText>`,
  jamais dans un `<p>` brut. Il découpe pour l'affichage sans rien enregistrer ni perdre un mot (un test le vérifie). `fold` montre le
  début puis la liste des parties ; sans `fold`, tout est affiché ; `paper` pour un rapport imprimé (adresses entières).
- **Rien ne bouge au survol** : dans un dessin (`.tree-inner`) et dans le voile de survol, n'animer que des couleurs ou une ombre, jamais
  `opacity`, `transform` ni `filter`. WebKitGTK (app Linux) les met sur une couche à part et redessine alors tout le reste un peu décalé,
  parfois avec un clignotement ; Chromium ne le montre pas. `npm run verifier:survol` le mesure dans WebKitGTK, y ajouter tout nouveau
  dessin.
- **Longues listes** : en une colonne de cartes, `<Packs>` (`src/components/Packs.tsx`). Pas de `content-visibility` sur chaque ligne d'une
  liste de centaines de cartes : WebKitGTK ralentit à chaque image du défilement. Mesurer toute nouvelle liste dans l'app Linux.
- **Images** : `thumbnailUrl` dans les listes et les cartes, l'original seulement dans la visionneuse.
- **Listes** : `.list` > `.list-item`.

## Écarts assumés par rapport à Robliv (tous les âges)

Pour qui l'on dessine, et comment concilier : `docs/PERSONAS.md`.

- **Taille d'affichage** réglable (Réglages › Affichage, `src/lib/preferences.ts`) : Petit 16 px, **Moyen 18 px par défaut**, Grand 20,
  Très grand 23, Maximum 28. Elle change tout, pas seulement le texte. Les dimensions s'écrivent pour la taille « Moyen » :
  `calc(48 * var(--u))` pour un bouton, un champ, une icône, une largeur ; `calc(16 * var(--s))` pour une marge ou un écart
  (`--s` ne grandit pas sur téléphone). En TypeScript : `scaled(48)`. Jamais de `px` seuls au-delà de 3 px, sauf dans un dessin.
- **Dessins** (`.tree-inner`) : dimensions fixes à l'intérieur, c'est tout le dessin qui est agrandi (`cardZoom`).
- **Contraste renforcé** : `data-contrast="fort"` ne change que des jetons ; ne pas coder de couleur à part.
- **Bouton de la barre d'app** : nom écrit à côté de l'icône dès qu'il y a la place (`wide-label` dès 600 px, `bar-label-wide` dès 1200 px).
- **Petit écran** : à côté d'un dessin (Arbre, Lignées, Carte), utiliser `<SidePane>`, qui se replie et laisse la place au dessin.
- Boutons et boutons icônes de 48 px de haut en « Moyen » (au lieu de 40 px) ; au doigt, jamais moins, même en « Petit ».
- Un choix actif ne se voit jamais à la couleur seule : coche, contour ou gras.
- Une fenêtre se ferme par un clic à côté. S'il y a une saisie ou un aperçu pas encore enregistré, elle demande d'abord :
  « Rester ici » ou « Fermer sans enregistrer ». Toute nouvelle fenêtre de saisie doit donc passer `unsaved` à `<Modal>`
  (avec `useChanged`, `src/lib/dialogs.ts`), et `busy` pendant un envoi. Un clic à côté ne valide jamais rien.
- Application de bureau d'abord (fenêtre de 1280 × 860, au minimum 800 × 600), mais aussi publiée pour Android :
  chaque écran doit rester utilisable de 360 px de large à 1920 px. Règles par palier dans `src/styles/responsive.css`
  et `docs/AUDIT-RESPONSIVE.md` (dessin en haut et panneau dessous sous 900 px, dialogues plein écran et recherche sur
  sa propre ligne sous 600 px, cibles de 48 px au doigt).
- Pas de compte ni de connexion : on ouvre l'application et on retrouve ses arbres.
- Impression : un dessin SVG converti en PDF vectoriel par le cœur Rust (`src/lib/pdf.ts` → `save_svg_pdf`), pas `window.print()` ; le papier reste blanc en thème sombre.
  Un grand arbre se découpe en feuilles A4 (`src/lib/mosaic.ts`) : 10 mm de marge, 10 mm de recouvrement, repères de coupe et de collage.
  `src/lib/familyLayout.ts` dispose une branche entière ; qui a sa place à deux endroits n'est dessiné qu'une fois, avec une carte de rappel ailleurs.
- Fichiers : les actions sur l’ordinateur passent par les fenêtres du système (choisir un fichier, enregistrer sous) ;
  on dit où le fichier est enregistré, sans jargon (« Enregistrer une sauvegarde », « Ouvrir ce dossier »).

## Vérification avant PR

Aucun texte sous 14 px à l'écran, y compris dans les dessins (éventail, sablier, frise). Audit complet et règles
qui en découlent : `docs/AUDIT-UX.md`.

Captures en clair et en sombre à 1280 px et à 360 px (téléphone), plus un passage en taille « Maximum », en « Petit », téléphone couché (740 × 360) et dans la fenêtre minimale (800 × 600) ; `npm test`, `npm run build` et `cargo test` (dans `src-tauri`) passent.
