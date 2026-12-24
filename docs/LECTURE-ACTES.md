# Aide à la lecture des actes

Sur l'image d'un acte, le bouton **Lire l'acte** ouvre l'image et le texte **côte à côte**
(`src/components/ActReader.tsx`). Le texte vient d'une lecture par Claude ou, à défaut, de la
transcription déjà écrite dans la fiche du document (« Transcription : « … » »). Faire lire un acte
demande **Claude Code** sur l'ordinateur ; tout le reste marche partout, téléphone et site familial compris.
Pour un PDF, **Aide à la lecture** garde l'ancienne fenêtre (`ReadingDialog.tsx`), sans repères sur l'image.

## Côte à côte

- **Surbrillance** : survoler, toucher ou choisir au clavier (flèches) un mot montre sa ligne et sa place de
  l'autre côté. L'image se déplace vers la ligne lue ; « Avant » et « Suivante » avancent ligne par ligne.
- **Mieux voir** : contraste, lumière, blanc sur noir, rotation et redressement. Réglage d'affichage retenu
  sur l'appareil (`acte.image.<document>`) ; le fichier n'est jamais modifié.
- **Mots incertains** (« Ritier [?] », « [Fillon ou Tillon ?] », « [illisible] ») : « C'est bien ça » ou
  « Corriger ce mot ». La correction entre dans l'historique ; dans la fiche du document, elle passe par l'aperçu.
- **Lexique** (`src/lib/glossary.ts`) : les mots soulignés en pointillé ont une explication. Écrit à la main, sans
  réseau ; n'y ajouter que ce qui est sûr, ou dire que le sens dépend de l'acte.
- **Français courant** : l'acte réécrit en français d'aujourd'hui, traduit s'il le faut, par Claude pendant la lecture.

## Où est chaque mot ? (`src-tauri/src/placement.rs`)

Claude annonce la place des lignes et des mots ; l'application la vérifie sur l'encre avant de la garder.
Essai du 24/12/2026 sur quatre écritures (1704, 1744, 1801 en latin, 1900) : les lignes tombent juste, les mots
dérivent souvent d'un demi-mot. D'où la règle : **un repère faux est pire que pas de repère**.

- La ligne est recalée d'une demi-hauteur au plus ; sans encre dessous, elle n'a pas de place.
- Les coupures entre mots sont cherchées deux fois : près de ce que dit Claude, puis d'après la seule longueur des
  mots. Un mot n'est montré que si les deux concordent ; sinon seule sa ligne l'est, et l'écran le dit.
- Essais à la main : `essai_consigne` puis `essai_place` (tests ignorés de `reading.rs`).

## Comment ça marche

- L'application **ne se connecte jamais à Claude elle-même** : pas de clé API, pas de
  compte claude.ai dans l'application. Elle lance le programme `claude` (Claude Code, tel
  que publié par Anthropic) que la personne a installé et connecté **à son propre
  abonnement Claude**. C'est ce que permettent les
  [conditions de Claude Code](https://code.claude.com/docs/en/legal-and-compliance).
- Le document est copié (l'image : réduite à 1 800 px) dans un dossier temporaire, effacé ensuite. Claude Code est lancé
  dans ce dossier avec le seul outil de lecture de fichiers (`--tools Read`), sans
  commandes, sans écriture, sans web, sans serveurs MCP, et sans garder la session.
- La consigne, avec ce que la fiche du document dit déjà, est envoyée par l'entrée standard ; la réponse est lue au format JSON.
- **Chaque lecture est gardée** avec son document (table `document_readings`) : en rouvrant
  l'acte, on retrouve la dernière lecture sans redemander à Claude, même sur un ordinateur sans
  Claude Code (lecture reçue par synchronisation ou sauvegarde). **Relire avec Claude** en demande une nouvelle ; les
  anciennes restent consultables.
- Une lecture porte « À vérifier » tant qu'une personne ne l'a pas relue mot à mot sur
  l'image (bouton **Je l'ai relue sur l'original**). Les lectures entrent dans l'historique
  (annulables), les sauvegardes `.zip` (`readings`) et la synchronisation.
- La fiche du document, elle, ne change que si on choisit « Ajouter à la description »,
  par l'aperçu et l'historique comme toute modification.

Code : `src-tauri/src/reading.rs` (recherche de `claude`, lancement, consigne),
`src/components/ActReader.tsx`, `src/components/ReadingDialog.tsx`, `src/lib/actText.ts`.

## Installer Claude Code

Voir https://code.claude.com/docs/en/quickstart, puis lancer `claude` une fois dans un
terminal pour se connecter avec son compte Claude. L'application cherche `claude` dans le
PATH et dans les dossiers d'installation habituels (`~/.local/bin`, `~/.claude/local`,
`/opt/homebrew/bin`, `%APPDATA%\npm`…).
