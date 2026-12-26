# Mises à jour de l'application

L'application vérifie, trois secondes après son ouverture, si une nouvelle version a été publiée sur
GitHub. Si c'est le cas, un bandeau apparaît en bas de l'écran : un clic dessus télécharge la
nouvelle version, l'installe et relance l'application. « Plus tard » cache le bandeau jusqu'au
prochain lancement. Dans **Réglages**, « Rechercher une mise à jour » lance la vérification à la main.

Les données (base et documents) sont dans le dossier de données de l'ordinateur : la mise à jour ne
les touche pas.

## Comment ça marche

- Le module « updater » de Tauri lit
  `https://github.com/rmonteil/genealogy/releases/latest/download/latest.json`.
  Ce fichier est ajouté à chaque version par le workflow **Installeurs** (`tauri-action`).
  `releases/latest` ne voit que les versions **publiées** : tant qu'une version est en brouillon,
  personne ne se la voit proposer.
- Chaque paquet est signé avec une clé privée. L'application refuse tout fichier dont la signature
  ne correspond pas à la clé publique inscrite dans `src-tauri/tauri.conf.json`
  (`plugins.updater.pubkey`).
- La clé privée et son mot de passe sont dans les secrets GitHub du dépôt :
  `TAURI_SIGNING_PRIVATE_KEY` et `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
  Sans eux, une étiquette `v*` fait échouer le workflow (sinon la version ne serait pas proposée
  en mise à jour) ; les pull requests construisent alors des installeurs sans fichiers de mise à jour.

**Ne jamais perdre la clé privée ni son mot de passe** : sans eux, les ordinateurs déjà équipés ne
pourront plus accepter de mise à jour, et il faudrait réinstaller l'application à la main partout.

## Quels installeurs se mettent à jour seuls

| Système | Installé avec | Mise à jour en un clic |
| --- | --- | --- |
| Windows | `-setup.exe` ou `.msi` | Oui (fenêtre de progression, l'application se ferme puis se relance) |
| macOS | `.dmg` | Oui |
| Linux | `.AppImage` | Oui |
| Linux | `.deb` ou `.rpm` | Oui, mais l'ordinateur demande le mot de passe administrateur |

Depuis le 21/12/2026, seuls Linux et Android sont construits (`.github/workflows/installeurs.yml`) : Windows et macOS
sont mis de côté tant qu'ils ne servent pas. Leur `latest.json` ne les cite plus : un ordinateur Windows ou Mac
reste sur sa version sans message d'erreur au démarrage (la vérification échoue en silence), et repartira dès qu'une
version les reconstruira.

## Sur Android

Le module de mises à jour de Tauri ne fonctionne que sur ordinateur. Sur téléphone (depuis la 0.4.0),
le cœur Rust (`src-tauri/src/apk.rs`) lit `https://api.github.com/repos/rmonteil/genealogy/releases/latest`
(seulement les versions publiées), compare son numéro à celui de l'application et, s'il est plus récent,
le même bandeau propose de l'installer. L'application télécharge elle-même l'APK dans son cache, vérifie sa taille et
son empreinte SHA-256 (données par GitHub), puis ouvre l'installation d'Android (`PartagePlugin.kt`, commande
`installer`, permission `REQUEST_INSTALL_PACKAGES`). Android refuse un APK signé par une autre clé (docs/ANDROID.md).
Le fichier est gardé tant que l'installation n'est pas faite : y renoncer, ou autoriser l'application à installer, ne le
fait pas télécharger deux fois. Il est effacé quand l'application est à jour. Seuls les fichiers `.apk` des versions
de ce dépôt sont acceptés. Jusqu'à la 0.17.0, le navigateur du téléphone téléchargeait l'APK : Brave pouvait rester
bloqué à 100 %. Il ne sert plus qu'en secours, après un échec. Les APK 0.3.0 et plus anciens
ne savent pas vérifier : la 0.4.0 s'installe une fois à la main.

**De la 0.4.0 à la 0.16.0, la recherche ne finissait jamais sur téléphone** : reqwest passait par le vérificateur de
certificats d'Android, jamais initialisé dans l'application. La requête paniquait et la commande ne répondait pas.
L'application Android utilise maintenant les certificats de Mozilla embarqués (`embedded_certs` dans `places.rs`), ce qui
répare aussi la carte et les recherches en ligne. Une version corrigée doit être installée une fois à la main.

Sur ordinateur comme sur téléphone, une recherche sans réponse est abandonnée après 20 secondes
(`CHECK_TIMEOUT_MS`, `src/lib/updates.tsx`) : le bouton redevient utilisable et un message le dit.

Les versions installées **avant** l'arrivée des mises à jour (0.1.0) ne savent pas se mettre à jour :
il faut installer une fois la version suivante à la main, ensuite tout se fait depuis le bandeau.

## Publier une version

1. Monter le numéro dans `package.json`, `src-tauri/Cargo.toml` et `src-tauri/tauri.conf.json`
   (le bandeau compare ce numéro à celui de `latest.json`).
2. Créer l'étiquette `vX.Y.Z` : le workflow construit une version en brouillon.
3. Publier le brouillon sur GitHub : le bandeau apparaît alors chez tout le monde.

## Changer de clé (en cas de perte ou de fuite)

`npx tauri signer generate -w ~/.tauri/genealogie.key`, remplacer `pubkey` dans
`src-tauri/tauri.conf.json` par le contenu de `genealogie.key.pub`, mettre à jour les deux secrets.
Les ordinateurs qui ont l'ancienne version devront installer la suivante à la main.
