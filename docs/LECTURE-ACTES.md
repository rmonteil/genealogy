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
- Rien n'est écrit dans l'arbre : « Garder dans la description » passe par l'aperçu et
  l'historique (annulable) comme toute modification.

Code : `src-tauri/src/reading.rs` (recherche de `claude`, lancement, consigne),
`src/components/ReadingDialog.tsx`.

## Installer Claude Code

Voir https://code.claude.com/docs/en/quickstart, puis lancer `claude` une fois dans un
terminal pour se connecter avec son compte Claude. L'application cherche `claude` dans le
PATH et dans les dossiers d'installation habituels (`~/.local/bin`, `~/.claude/local`,
`/opt/homebrew/bin`, `%APPDATA%\npm`…).
