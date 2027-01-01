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
- Un acte en plusieurs images : « Page 2 sur 3 » et deux flèches, posées sur l'image. Les pages sont les documents au même titre, à
  « (page 2 sur 3) » près (`src/lib/docPages.ts`). Le texte ne bouge pas en changeant de page, car la transcription vaut souvent pour toutes.
- Petit écran, un mot choisi : les onglets, « Avant » et « Suivante » s'effacent pour laisser le mot visible dans sa phrase.

## Transcription et traduction

Un document qui n'est pas en français propose toujours les deux : **Transcription** et **Traduction**.

- **Langue** (`src/lib/language.ts`) : ce que dit la fiche (« Transcription (latin) »), sinon les petits mots du texte.
  Sans réseau ; dans le doute, rien n'est annoncé.
- **Traduction** : elle vient de la lecture (partie FRANÇAIS COURANT) ou de la fiche, écrite ainsi après la transcription :
  `Traduction (faite par Claude, à vérifier) : « … »`. La transcription d'origine n'est jamais modifiée.
- **Traduire en français avec Claude** (`translate_with_claude`) : si elle manque, Claude Code traduit le texte déjà transcrit,
  sans l'image et sans aucun outil. Elle entre dans la fiche par l'aperçu, ou dans la lecture par l'historique.
- **Transcription complète** : un passage « Transcription complète (…) : « … » » remplace à l'écran l'extrait et la traduction
  écrits avant lui dans la fiche. Le texte de la fiche, lui, garde tout.
- Une traduction reste « À vérifier » même quand la transcription a été relue sur l'original.

## Où est chaque ligne, où est chaque mot ? (`src-tauri/src/placement.rs`)

Règle : **un repère faux est pire que pas de repère**. Claude lit bien une écriture mais ne sait pas dire où elle
est : au premier essai réel (24/12/2026), ses positions en pixels tombaient à côté, parfois sur un autre acte.
L'application trouve donc les lignes elle-même.

- **Lignes** : l'encre est séparée du papier, suivie de bande en bande, puis coupée aux marges et entre deux pages.
  Chaque ligne reçoit un numéro, écrit sur une étiquette jaune dans la copie montrée à Claude (jamais sur l'original).
- **Claude** écrit ce qu'il lit sur chaque numéro (`12| Le vingt aoust…`). Un numéro inconnu, donné deux fois, ou dont la
  ligne est bien trop longue ou trop courte pour le texte ne donne pas de repère.
- **Mots** : plusieurs découpages de la ligne sont cherchés d'après la longueur des mots et les blancs. Un mot n'est montré
  que si tous les découpages vraisemblables concordent et qu'un vrai blanc l'entoure ; sinon seule sa ligne l'est, et
  l'écran le dit. Sur quatre écritures annotées à la main, un tiers des mots a une place, presque toujours la bonne.
- Deuxième essai réel (24/12/2026, six actes) : Claude donne le bon numéro presque partout, et se tait quand l'étiquette est loin.
  Points faibles : écritures très penchées ou serrées, lignes courbes (coupées en morceaux), signatures.
- Essais à la main : `essai_consigne` puis `essai_place` (tests ignorés de `reading.rs`).

## Comment ça marche

- L'application **ne se connecte jamais à Claude elle-même** : pas de clé API, pas de
  compte claude.ai dans l'application. Elle lance le programme `claude` (Claude Code, tel
  que publié par Anthropic) que la personne a installé et connecté **à son propre
  abonnement Claude**. C'est ce que permettent les
  [conditions de Claude Code](https://code.claude.com/docs/en/legal-and-compliance).
- Le document est copié (l'image : réduite à 1 800 px, lignes numérotées) dans un dossier temporaire, effacé ensuite. Claude Code est lancé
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
