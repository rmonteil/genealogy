# Guide d'interface

L'application reprend le style de **Robliv** (`rmonteil/robliv`, voir son `docs/DESIGN.md`) :
Material Design 3, schéma « tonal spot » généré depuis le bleu calme `#4a6fa5`, police système (Roboto),
icônes Material Symbols Rounded en SVG, clair et sombre.

## Règles

- **Jetons** : `src/styles/m3.css` est une copie des jetons et composants de base de Robliv (`src/app.css`).
  Aucune couleur, taille de police ou rayon en dur dans `src/index.css` ou les composants : utiliser les `--md-*`.
  Si Robliv fait évoluer ses jetons, recopier le fichier.
- **Icônes** : `<Icon name>` (`src/components/icons.ts`), jamais d'emoji ni de caractère Unicode comme icône.
- **Navigation** : rail à gauche à partir de 600 px, barre en bas sur téléphone (Arbre, Documents, Partage, Réglages).
  Chaque écran commence par une `<TopAppBar>` ; un écran enfant (fiche) a une flèche de retour, jamais de lien « ← Retour ».
- **Fiches** : s'ouvrent en lecture (seulement les informations connues) ; « Modifier » (crayon) dans la barre d'app,
  actions rares ou destructrices dans le menu ⋮.
- **Confirmations** : dialogue M3 (`useUi().confirm`) avec un verbe précis ; messages brefs en snackbar
  (`useUi().snackbar`). Jamais `alert`, `confirm`, `prompt`.
- **Choix exclusif** : `.segmented` ; filtres : `.chip` ; listes : `.list` > `.list-item`.

## Écarts assumés par rapport à Robliv (public âgé)

- Taille du texte réglable (Réglages › Affichage : Normal 16 px, **Grand 18 px par défaut**, Très grand, Énorme) ;
  toute l'échelle typographique M3 est en `rem`, elle suit ce réglage.
- Boutons et boutons icônes de 48 px de haut (au lieu de 40 px) pour viser plus facilement à la souris.
- Les fenêtres de saisie ne se ferment pas par un clic sur le voile, pour ne pas perdre une saisie par erreur.
- Desktop d'abord (l'arbre a besoin de place), téléphone correct ensuite ; c'est l'inverse de Robliv.

## Vérification avant PR

Captures en clair et en sombre à 1440 px, et une à 412 px ; `npm test` et `npm run build` passent.
