# Aide à la lecture des actes

Sur un document (photo, image ou PDF), le bouton **Aide à la lecture** propose une
transcription de l'acte et un résumé « en clair ». Il n'apparaît que si **Claude Code**
est installé sur l'ordinateur.

## Comment ça marche

- L'application **ne se connecte jamais à Claude elle-même** : pas de clé API, pas de
  compte claude.ai dans l'application. Elle lance le programme `claude` (Claude Code, tel
  que publié par Anthropic) que la personne a installé et connecté **à son propre
  abonnement Claude**. C'est ce que permettent les
  [conditions de Claude Code](https://code.claude.com/docs/en/legal-and-compliance).
- Le document est copié dans un dossier temporaire, effacé ensuite. Claude Code est lancé
  dans ce dossier avec le seul outil de lecture de fichiers (`--tools Read`), sans
  commandes, sans écriture, sans web, sans serveurs MCP, et sans garder la session.
- La consigne est envoyée par l'entrée standard ; la réponse est lue au format JSON.
- **Chaque lecture est gardée** avec son document (table `document_readings`) : en rouvrant
  *Aide à la lecture*, on retrouve la dernière lecture sans redemander à Claude. Le bouton
  devient alors **Voir la lecture**, même sur un ordinateur sans Claude Code (lecture reçue
  par synchronisation ou sauvegarde). **Relire avec Claude** en demande une nouvelle ; les
  anciennes restent consultables.
- Une lecture porte « À vérifier » tant qu'une personne ne l'a pas relue mot à mot sur
  l'image (bouton **Je l'ai relue sur l'original**). Les lectures entrent dans l'historique
  (annulables), les sauvegardes `.zip` (`readings`) et la synchronisation.
- La fiche du document, elle, ne change que si on choisit « Ajouter à la description »,
  par l'aperçu et l'historique comme toute modification.

Code : `src-tauri/src/reading.rs` (recherche de `claude`, lancement, consigne),
`src/components/ReadingDialog.tsx`.

## Installer Claude Code

Voir https://code.claude.com/docs/en/quickstart, puis lancer `claude` une fois dans un
terminal pour se connecter avec son compte Claude. L'application cherche `claude` dans le
PATH et dans les dossiers d'installation habituels (`~/.local/bin`, `~/.claude/local`,
`/opt/homebrew/bin`, `%APPDATA%\npm`…).
