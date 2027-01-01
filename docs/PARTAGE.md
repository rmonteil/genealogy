# Partager l'arbre avec la famille

L'application reste 100 % locale : rien n'est envoyé sur un serveur. Pour partager, elle produit des fichiers
que l'on transmet soi-même (clé USB, e-mail, dossier Dropbox, Google Drive…).

**Notes personnelles** (fiche d'une personne, `src-tauri/src/personal_notes.rs`) : elles ne sortent que par la sauvegarde complète
(`arbre.json`) et par la synchronisation Google Drive, qui reste dans le compte de l'utilisateur. Ni GEDCOM, ni site familial, ni branche
envoyée (même en `.zip`), ni impression ou rapport, ni dossier partagé, qui peut servir avec quelqu'un d'autre. Elles ne sont pas dans `TreeData`, dont partent toutes ces
sorties ; ne pas les y ajouter. Un test par sortie le vérifie.

## Site familial en lecture seule

Écran **Réglages › Exporter ou partager** (voir « Exporter tout l'arbre ou une branche » plus bas ; module `src-tauri/src/site.rs`).

Le `.zip` contient un dossier `<nom de l'arbre>/` avec :

- `index.html` : **l'interface de l'application elle-même**, en lecture seule et en un seul fichier (scripts, styles,
  fond de carte compris) ;
- `donnees.js` : `window.ARBRE = {…}` (un script plutôt qu'un JSON, que les navigateurs refusent de charger depuis un
  fichier local) ;
- `documents/<id de l'arbre>/<uuid>.<ext>` : photos et documents partagés.

On le décompresse puis on ouvre `index.html` dans n'importe quel navigateur, sans Internet (seul le fond détaillé de la
carte vient d'OpenStreetMap France quand on est connecté). Le même dossier peut aussi être déposé tel quel sur un
hébergement de pages statiques si on veut une adresse web (c'est alors à l'utilisateur de le choisir).

### Comment c'est construit

- `npm run build` construit l'application, puis `vite build --mode site` construit `site-familial.html` en un seul
  fichier, `dist/site-familial.txt` (voir `vite.config.ts`) : un navigateur refuse un module JavaScript séparé depuis
  `file://`, mais accepte un script écrit dans la page. L'extension `.txt` évite que Tauri ajoute ses règles de
  sécurité aux pages HTML. Le fichier est embarqué avec l'interface ; `export_site` le relit par
  `app.asset_resolver()` et vérifie son repère (`VIEWER_MARK`).
- Dans le navigateur, `src/lib/site.ts` reconnaît `window.ARBRE` (`isSite`) : les commandes de lecture
  (`load_tree`, `load_sources`, `list_document_readings`, `list_places`…) répondent depuis les données, toute écriture
  est refusée, `useTree().canEdit` est faux (les boutons de modification disparaissent), les adresses passent après
  `#` (HashRouter), les documents sont lus dans `documents/`, et liens, Wikipédia et documents s'ouvrent dans un
  nouvel onglet.
- Écrans du site : Arbre, fiche, frise, histoire, Lignées, Découvrir (parenté, livre de famille, statistiques,
  personnes remarquables), Documents et Sources, Carte, Affichage (taille, couleurs, contraste, « À propos de ce site »). Pas
  de Recherches, Vérifier, Fusionner, Historique, Sauvegarde ni « Imprimer l'arbre » (PDF fait par le cœur Rust).
- Carte : seulement les lieux déjà placés dans l'application (table `places`) ; le site ne cherche rien lui-même.
  L'écran de partage signale les lieux pas encore placés.

### Données (`donnees.js`, format 2)

`{ format, generated_at, living, tree, sources, readings, places, private }` : `tree` a la forme de `load_tree`,
`sources` celle de `load_sources`, `readings` les lectures d'actes des documents partagés, `places` les lieux placés,
`private` les personnes vivantes dont les détails ont été retirés.

### Personnes vivantes

Les lieux de vie d'une personne vivante sont retirés avec ses détails. Pour les autres, une adresse de moins de 100 ans ou non datée est
retirée aussi (quelqu'un de la famille peut encore y habiter) ; la commune reste.

Est considérée vivante une personne non marquée décédée, sans date de décès, née il y a moins de 100 ans, ou sans date
de naissance et sans enfant né il y a plus de 85 ans. Trois choix (`living`) :

- `nom` (par défaut) : seuls les noms et le sexe restent ;
- `anonyme` : « Personne vivante », sans nom ;
- `tout` : tout est montré (l'écran rappelle de demander leur accord).

Avec `nom` ou `anonyme`, sont retirés : dates, lieux, métier, notes et photo, la date, le lieu et la forme de ses unions (mariage, PACS…), les
sources citées sur sa fiche, et **tout document qui la concerne** (avec ses lectures), même s'il concerne aussi une
personne décédée. Une source qui n'est plus citée nulle part n'est pas exportée.

Aperçu depuis une sauvegarde (après `npm run build`) :
`SITE_DEPUIS=sauvegarde.zip SITE_VERS=/tmp/site.zip cargo test apercu -- --ignored`.

## Exporter tout l'arbre ou une branche

Un seul écran pour tout fichier destiné à d'autres (`src/pages/BranchPage.tsx`, module `src-tauri/src/branch.rs`) : **Réglages ›
Exporter ou partager**, ou fiche d'une personne › ⋮ › **Envoyer sa branche…**. L'arbre de départ n'est jamais modifié. Il n'y a pas
d'autre commande d'export : seule la sauvegarde complète est à part.

- **Qui** (`scope`) : `tout`, ou à partir d'une personne `ancetres` (la personne et ses ascendants), `famille` (ses ancêtres et tous leurs
  descendants, avec les conjoints, mais pas les ancêtres de ces conjoints), `descendants` (avec les conjoints).
- **Format** : GEDCOM (Geneanet…), site familial, sauvegarde `.zip` (à importer, ou « Reprendre une sauvegarde dans cet arbre »).
- **À retirer**, coché par défaut (une option absente vaut « retirer ») : les détails des personnes vivantes (`living`) ; leur nom
  (coché pour un GEDCOM, proposé pour le site, jamais pour le `.zip`) ; les notes des fiches et des sources et les phrases des personnes
  remarquables (`remove_notes`) ; les témoignages de la famille, sources de type `temoignage` (`remove_testimony`).
- **À vérifier** (`src-tauri/src/mentions.rs`) : un document ou une source peut nommer une personne vivante sans être rattaché à elle (une fiche
  de famille jointe à l'arrière-grand-père cite ses petits-enfants). L'application lit titres, descriptions, lectures et citations, y cherche le
  nom des vivants de l'arbre et les naissances de moins de 100 ans, et **retire ce qu'elle trouve**. L'écran en montre la liste avec
  l'extrait ; décocher une ligne la laisse partir (`allowed`, vide par défaut, oublié en quittant l'écran). Un vieil acte n'est pas retenu quand
  un défunt explique le nom. Un nom visible seulement sur l'image, sans transcription, n'est pas trouvé : l'écran le dit. Ce que l'arbre
  contient sur une vraie sauvegarde : `SAUVEGARDE=arbre.zip cargo test mentions_reelles -- --ignored --nocapture`.
- **Bilan** avant d'enregistrer : combien de personnes et de documents partent, et ce qui est retiré.
- **Avec elle** : les liens et unions entre personnes de la branche, leurs documents, lectures, citations et sources. Pas
  l'espace de travail (trouvailles, hypothèses). La personne choisie devient la personne centrale.
- **Vivants** : mêmes règles et mêmes choix que le site familial (`site::protect`), pour tous les formats, nom seul par
  défaut (sans nom pour un GEDCOM). La protection s'applique à l'arbre entier avant de couper la branche : un document qui concerne aussi une
  personne vivante hors de la branche ne part pas. `anonyme` n'est pas possible pour le `.zip`.
- **Android** : « Partager… » écrit le fichier dans le cache puis ouvre le menu du système (`src-tauri/src/share.rs`,
  `PartagePlugin.kt`). Sur ordinateur : « Enregistrer » puis « Montrer le fichier ».

Essai sur une vraie sauvegarde : `SAUVEGARDE=arbre.zip PERSONNE=Prénom cargo test branche_reelle -- --ignored --nocapture`.

## Synchronisation entre appareils

Deux façons, au même fonctionnement : **Google Drive** (connexion au compte Google, voir plus bas) ou un **dossier partagé**.

Écran **Réglages › Synchronisation** et, sur l'écran des arbres, **Rejoindre un arbre partagé**
(module `src-tauri/src/sync.rs`, interface `src/lib/sync.tsx`). Pas de serveur ni de compte : l'utilisateur choisit un dossier
déjà partagé entre les ordinateurs (Dropbox, Google Drive, OneDrive, dossier réseau, clé USB qu'on promène…).
Le dossier partagé est réservé aux ordinateurs (Android ne donne pas accès à un dossier libre) ; Google Drive marche aussi sur téléphone.

### Dossier partagé

```text
<nom de l'arbre>/
  synchro.json                       format, identifiant et nom de l'arbre
  base.json                          état de l'arbre au moment du partage (lignes à rejouer)
  appareils/<id>/appareil.json       nom de l'ordinateur
  appareils/<id>/<date>-<uid>.json   une entrée de l'historique : libellé, date, lignes avant/après
  documents/<id de l'arbre>/<fichier> photos et documents
  lieux/<id>.json                    lieux placés à la main sur la carte par cet ordinateur
```

Tout ce qui est dans l'arbre passe par l'historique, donc par la synchronisation : personnes, liens, unions, documents
(et leurs fichiers), sources et citations, lectures de documents (transcriptions), trouvailles et hypothèses. Les lieux
placés à la main sur la carte ne sont pas dans l'arbre (cache commun à tous les arbres) : ils voyagent à part, dans
`lieux/`, la correction la plus récente l'emportant, sans aperçu (ce n'est pas une modification de l'arbre). Restent
propres à chaque ordinateur : l'historique lui-même (chacun a le sien), les réglages d'affichage, le cache des tuiles
et des lieux trouvés automatiquement.

Chaque ordinateur n'écrit que dans `appareils/<son id>/` (et ajoute des fichiers dans `documents/`, jamais modifiés ensuite) :
le service de partage n'a jamais deux versions d'un même fichier à concilier. Les fichiers sont écrits sous un nom temporaire
puis renommés.

### Envoyer

Chaque entrée de l'historique local (`history_changes`, source autre que `sync:…`) est copiée en un fichier, avec ses lignes
brutes (`history::raw_rows`). Envoyer ne change rien à l'arbre local : c'est fait sans demander, quelques secondes après
chaque modification, à l'ouverture de l'arbre, au retour sur la fenêtre et toutes les 2 minutes. `sync_links.sent_upto`
retient la dernière entrée envoyée. Les annulations sont des entrées comme les autres : elles partent aussi.

### Recevoir

Les fichiers des autres ordinateurs pas encore reçus (`sync_seen`) sont rejoués dans l'ordre de leur date avec
`history::apply_rows` : d'abord en aperçu (`sync_incoming`, bandeau « N modifications faites sur un autre ordinateur »),
puis, si l'utilisateur valide, en **une** entrée d'historique « Reçu de … » (source `sync:<appareils>`), annulable comme
toute modification. Une entrée reçue n'est jamais renvoyée.

Ligne modifiée des deux côtés (l'état local n'est ni l'état « avant » ni l'état « après » de l'envoyeur) : la modification la
plus récente l'emporte, ligne par ligne (`sync_row_times` garde la date de la dernière modification connue de chaque ligne).
Chaque ordinateur fait le même choix, donc tous finissent identiques. L'aperçu le signale (« Modifié aussi sur cet
ordinateur : … »).

**Notes personnelles** : seulement par Google Drive (`share_into` et `send` les retirent pour un dossier partagé, même le libellé d'une
modification qui ne contient qu'elles). Modifiées des deux côtés, elles sont réunies ligne à ligne (`personal_notes::merge_lines`)
au lieu de garder la plus récente. À chaque réception, `replay_notes` les recalcule depuis `base.json` en rejouant toutes les
modifications connues dans un ordre commun (`Entry::rank` : une modification vient après toutes celles que son ordinateur avait déjà), après
avoir envoyé celles d'ici : les ordinateurs qui ont les mêmes fichiers ont donc les mêmes notes, et des notes devenues différentes se réalignent. Celles écrites avant cette synchronisation partent une fois, ensemble (`sync_links.notes_sent`).
Reçues pour une personne supprimée ici, elles sont ignorées. Une version antérieure à la 0.14.0 ne sait pas les recevoir.

### Rejoindre

`sync_join` recrée l'arbre à partir de `base.json` avec les **mêmes identifiants** (contrairement à l'import d'une
sauvegarde), copie les documents, puis toutes les modifications faites depuis arrivent par le chemin normal, avec aperçu.
Rejoindre depuis l'ordinateur d'origine (après « Arrêter la synchronisation ») relie simplement l'arbre existant.

### Par Google Drive

Module `src-tauri/src/gdrive.rs`, interface `src/components/GoogleDrive.tsx`. Pas de serveur à nous : l'application parle
directement à l'API de Google Drive avec le compte de la personne.

- **Connexion** : OAuth 2 pour application de bureau. La page de Google s'ouvre dans le navigateur du système, la réponse
  revient sur `http://127.0.0.1:<port libre>` (PKCE S256, `state` vérifié, 5 minutes au plus). Droit demandé :
  `drive.file` seulement (l'application ne voit que les fichiers qu'elle a créés ; droit « non sensible » chez Google,
  sans vérification de l'application). Le jeton de renouvellement reste sur l'ordinateur, dans `google-drive.json`
  (dossier de données) ; « Changer de compte » le révoque chez Google puis l'efface.
- **Connexion sur Android** : les services Google du téléphone (`AuthorizationClient`) montrent les comptes, demandent l'accord, gardent et
  renouvellent les jetons ; `google-drive.json` n'y contient que l'adresse et le nom. « Changer de compte » n'y révoque rien : l'accord vaut
  pour toute l'application, ordinateur compris.
- **Dossiers sur Drive** : `Arbre de famille/<nom de l'arbre>/`, puis exactement la structure du dossier partagé
  ci-dessus. Chaque fichier et dossier porte la propriété d'application `arbre=<id de l'arbre>` (les dossiers aussi leur
  `chemin`), ce qui permet de tout lister en une recherche.
- **Copie locale** : `<données>/google-drive/<id de l'arbre>/` joue le rôle du dossier partagé pour `sync.rs`
  (`sync_links.remote = "gdrive:<id du dossier Drive>"`). Avant de lire, on télécharge ce que les autres ont déposé
  (`pull`) ; après avoir écrit, on envoie ce qui est nouveau ou modifié (`push`, envoi « reprenable »). L'état de la copie
  (identifiants Drive, taille et date des fichiers échangés) est dans `.google-drive.json`. `synchro.json` part en dernier :
  un arbre n'apparaît aux autres ordinateurs qu'une fois complet.
- **Gros arbres** : quatre documents à la fois, progression en octets (`DriveProgress`), reprise au fichier près, jeton renouvelé en route,
  attente quand Google demande de ralentir. Les documents partent avant les modifications qui les citent ; un fichier arrivé après sa fiche
  est rangé à la vérification suivante (`sync::settle_documents`). Sur téléphone, les documents ne sont pas gardés en double dans la copie
  locale (`sync::LIGHT`) et ceux déjà rangés ne sont pas téléchargés de nouveau.
- **Copie importée avant** : rejoindre crée l'arbre avec ses identifiants d'origine, à côté d'une sauvegarde importée. L'application le dit
  et propose de supprimer la copie ; elle ne le fait jamais seule.
- **Quand** : à chaque vérification (`sync_status` : ouverture, retour sur la fenêtre, toutes les 2 minutes, 10 sur téléphone, quelques
  secondes après une modification), à l'envoi et avant l'aperçu des modifications reçues. Une seule à la fois. Sans
  Internet, l'écran le dit et tout part au retour de la connexion.
- **Recevoir** : inchangé (aperçu, puis une entrée d'historique annulable, conflits : la plus récente l'emporte).
- **Rejoindre** : la liste des arbres partagés avec le même compte Google ; l'arbre est téléchargé puis rejoint comme
  un dossier partagé.
- **Limite** : `drive.file` ne donne accès qu'aux fichiers créés par l'application pour ce compte. Pour partager avec
  quelqu'un qui a un **autre** compte, utiliser le dossier partagé (par exemple Google Drive pour ordinateur, Dropbox).

Pages publiques exigées par Google (accueil, confidentialité, conditions) : docs/SITE.md.

Identifiants de l'application chez Google : client OAuth « Application de bureau », fourni à la compilation par les secrets
GitHub `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` (pour essayer en local : variables `GENEALOGIE_GOOGLE_CLIENT_ID` et
`GENEALOGIE_GOOGLE_CLIENT_SECRET` au lancement). Sans eux, Google Drive n'est simplement pas proposé. Création pas à pas :
docs/GOOGLE-DRIVE.md.

Test de bout en bout avec un faux Google Drive : `cargo test two_computers_through_drive`.
