# Notre arbre de famille 🌳

Application de généalogie **pour ordinateur** (Windows, macOS, Linux), pensée pour être **simple et lisible par toute la
famille, y compris les personnes âgées**. Tout reste sur l’ordinateur : pas de compte, pas de connexion, pas d’internet
nécessaire.

Même style que [Robliv](https://github.com/rmonteil/robliv) (Material 3, bleu calme, clair/sombre), avec une taille de
texte réglable et de grands boutons. Règles d’interface : [`docs/DESIGN.md`](docs/DESIGN.md).

## Fonctionnalités

- **Vue « lignée »** centrée sur une personne : ancêtres en éventail au-dessus (jusqu’à 5 générations), conjoint(s) à côté,
  enfants et petits-enfants en dessous. Un clic sur une personne recentre l’arbre sur sa famille. Zoom (boutons, **Ctrl + molette** autour de la souris, Ctrl + « + » / « - » / 0),
  déplacement à la souris, recherche par nom. La photo de chacun s’affiche dans sa case : celle choisie comme photo de profil,
  sinon la première photo où la personne est seule.
- **Cases « + Ajouter le père / la mère / un enfant / un conjoint »** directement dans l’arbre ; on peut créer une nouvelle personne ou relier quelqu’un déjà présent.
- **Fiche personne** : photo, dates et lieux (dates libres : « vers 1850 », « 12/03/1921 »), métier, son histoire, famille proche, documents.
- **Personnes remarquables** : soldats et combattants, maires et notables, métiers hors du commun, personnes célèbres, vies très
  longues… et pourquoi, en une phrase. L’application les repère d’après les fiches ; on ajoute ou retire qui l’on veut.
- **Page Wikipédia** : un lien sur la fiche (ouvert dans le navigateur) ; une étoile signale la personne dans l’arbre.
- **Documents** : photos, actes, lettres, PDF… (glisser-déposer, 200 Mo max par fichier), rattachés à une ou plusieurs personnes,
  visionneuse intégrée, « Ouvrir avec l’ordinateur », « Enregistrer une copie », « utiliser comme photo de profil ».
- **Recherches** (espace de travail) : on y dépose les trouvailles pas encore classées (note, lien, document) avant de
  les **ranger sur la fiche** d’une personne, et on y note ses **hypothèses** (« qui est le père de Jean ? ») avec
  plusieurs pistes et leurs indices ; « C’est la bonne » fait entrer la piste dans l’arbre avec le bon lien, « Écarter » garde
  la raison. L’arbre peut **afficher les pistes** en pointillé, toutes ou celles d’une seule personne (clic droit). Le tout
  fait partie de la sauvegarde `.zip`.
- **Recherches avec l’IA** (ordinateur, avec Claude Code) : l’IA cherche sur les pages publiques les parents, le mariage ou la vie
  d’une personne décédée, donne ses sources, et ce qu’elle trouve se garde comme piste à vérifier. Rien ne part sur les vivants
  ([`docs/RECHERCHE-IA.md`](docs/RECHERCHE-IA.md)).
- **Commencer pas à pas** : un arbre vide se remplit en six courtes étapes, de soi à ses grands-parents.
- **Carte des lieux** (onglet *Carte*) : les naissances, mariages et décès placés sur une carte ; plus un rond est
  grand, plus il s’y est passé de choses. Filtres par type d’événement et « ancêtres de… » ; un clic sur un lieu liste
  qui y est né, s’y est marié ou y est mort. Les lieux (texte libre, ex. « Ingria (Piémont) ») sont cherchés une fois sur
  OpenStreetMap (Nominatim, une recherche par seconde) puis gardés sur l’ordinateur ; un lieu mal placé ou introuvable
  se corrige à la main. Les morceaux de carte déjà vus sont gardés aussi : sans Internet, la carte reste utilisable
  (fond simplifié du monde pour les zones jamais vues).
- **Sauvegarde, export et synchronisation** (onglet *Réglages*) :
  - **Sauvegarde complète** en un fichier `.zip` : données, photos et documents. Elle se rouvre sur n’importe quel
    ordinateur avec *Importer un fichier* (écran « Mes arbres »), ce qui sert aussi à transmettre l’arbre à la famille.
  - **Export GEDCOM** (`.ged`, version 5.5.1) pour Geneanet, Heredis, Gramps…
  - **Import** d’une sauvegarde `.zip` ou d’un fichier GEDCOM venant d’un autre logiciel ; l’arbre importé s’ajoute à
    côté des autres sans rien remplacer.

## Où sont les données ?

Dans le dossier de données de l’application (*Réglages › Sauvegarde › Ouvrir ce dossier*) :

| Système | Dossier |
|---|---|
| Windows | `%APPDATA%\fr.robinmonteil.genealogie\` |
| macOS | `~/Library/Application Support/fr.robinmonteil.genealogie/` |
| Linux | `~/.local/share/fr.robinmonteil.genealogie/` |

Il contient `genealogie.sqlite3` (la base, avec le cache des positions des lieux), `documents/<id de l’arbre>/…` (les fichiers)
`tuiles-fr/` (morceaux de carte déjà vus) et `vignettes/` (photos réduites) ; ces deux derniers peuvent être supprimés sans risque.

Contenu d’une sauvegarde `.zip` : `arbre.json` (toutes les données, format de l’application), `arbre.ged` (les mêmes
personnes en GEDCOM, avec les liens vers les documents) et `documents/…`. Format détaillé (pour fabriquer une
sauvegarde avec un script) : [`docs/FORMAT-SAUVEGARDE.md`](docs/FORMAT-SAUVEGARDE.md).

## Installer

Les installeurs sont construits par GitHub Actions (workflow **Installeurs**) :

- pour une version : créer une étiquette `vX.Y.Z` (`git tag v0.1.0 && git push --tags`) ; une *release* en brouillon
  est créée avec tous les installeurs, il reste à la publier. Une fois publiée, l’application déjà installée
  affiche un bandeau « Une nouvelle version est disponible » et s’installe en un clic
  (voir [docs/MISES-A-JOUR.md](docs/MISES-A-JOUR.md)) ;
- à chaque pull request : les installeurs sont téléchargeables dans l’onglet *Actions* du dépôt (section *Artifacts*).

| Système | Fichier |
|---|---|
| Windows | `…_x64-setup.exe` (ou `.msi`) |
| macOS | `…_aarch64.dmg` (Apple Silicon) ou `…_x64.dmg` (Intel) |
| Linux | `.AppImage`, `.deb` ou `.rpm` |

Les installeurs ne sont pas encore signés : Windows affiche « Windows a protégé votre ordinateur » (*Informations
complémentaires › Exécuter quand même*) et macOS refuse d’ouvrir l’app la première fois (clic droit sur l’app › *Ouvrir*,
ou *Réglages système › Confidentialité et sécurité › Ouvrir quand même*).

## Technique

| Élément | Choix |
|---|---|
| Application de bureau | [Tauri 2](https://v2.tauri.app) : cœur en Rust, fenêtre web du système (WebView2, WebKit) |
| Interface | React 19 + Vite + TypeScript |
| Données | SQLite (`rusqlite`, embarqué) + fichiers dans le dossier de données |
| Échanges | archive `.zip` et GEDCOM 5.5.1, écrits en Rust |

- `src-tauri/src/db.rs` : schéma SQLite et accès aux données ; `storage.rs` : fichiers des documents ;
  `archive.rs` : sauvegarde et import ; `gedcom.rs` et `dates.rs` : GEDCOM et conversion des dates françaises ;
  `lib.rs` : commandes appelées par l’interface et protocole `doc://` qui sert les fichiers à l’interface.
- `src/lib/api.ts` : appels de l’interface vers le cœur Rust.
- `src/lib/layout.ts` : calcul de la disposition de l’arbre (testé dans `layout.test.ts`).

### Développer

Prérequis : Node 22, Rust stable, et les [dépendances système de Tauri](https://v2.tauri.app/start/prerequisites/)
(sous Linux : `libwebkit2gtk-4.1-dev`, `librsvg2-dev`, `libayatana-appindicator3-dev`).

```bash
npm install
npm run tauri dev            # lance l’application avec rechargement à chaud
npm test                     # tests de l’interface
(cd src-tauri && cargo test) # tests du cœur Rust (base, GEDCOM, sauvegarde)
npm run tauri build          # installeur pour le système courant, dans src-tauri/target/release/bundle/
```

## Et ensuite ?

- Sauvegarde automatique régulière (vers un dossier choisi, ex. clé USB ou dossier synchronisé).
- Signature des installeurs (certificat Windows, compte développeur Apple) et mises à jour automatiques.
- Vue « descendance complète », frise chronologique, lieux de résidence sur la carte.
- Version mobile.
