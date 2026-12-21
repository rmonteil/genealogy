# Partager l'arbre avec la famille

L'application reste 100 % locale : rien n'est envoyé sur un serveur. Pour partager, elle produit des fichiers
que l'on transmet soi-même (clé USB, e-mail, dossier Dropbox, Google Drive…).

## Site familial en lecture seule

Écran **Sauvegarde et partage › Partager avec la famille** (commande Rust `export_site`, module `src-tauri/src/site.rs`).

Le `.zip` contient un dossier `<nom de l'arbre>/` avec :

- `index.html` : la visionneuse (`src-tauri/src/site/index.html`, HTML + CSS + JavaScript sans dépendance) ;
- `donnees.js` : `window.ARBRE = {…}` (un script plutôt qu'un JSON, que les navigateurs refusent de charger depuis un fichier local) ;
- `documents/<id de l'arbre>/<uuid>.<ext>` : photos et documents partagés.

On le décompresse puis on ouvre `index.html` dans n'importe quel navigateur, sans Internet. Le même dossier peut aussi être
déposé tel quel sur un hébergement de pages statiques si on veut une adresse web (c'est alors à l'utilisateur de le choisir).

Contenu : fiches (dates, lieux, métier, notes, Wikipédia), parents, conjoints, enfants, frères et sœurs, ascendance sur
3 générations, photos et documents, recherche par nom, liste « Tout le monde », taille du texte réglable, clair et sombre.

### Personnes vivantes

Option activée par défaut. Est considérée vivante une personne non marquée décédée, sans date de décès, née il y a moins
de 100 ans, ou sans date de naissance et sans enfant né il y a plus de 85 ans. Pour elle, le site ne garde que les noms et
le sexe : dates, lieux, métier, notes et photo sont retirés, ainsi que la date et le lieu de ses unions et **tout document
qui la concerne**, même s'il concerne aussi une personne décédée.

Aperçu depuis une sauvegarde : `SITE_DEPUIS=sauvegarde.zip SITE_VERS=/tmp/site.zip cargo test apercu -- --ignored`.

## Synchronisation entre ordinateurs

Écran **Sauvegarde et partage › Synchroniser entre ordinateurs** et, sur l'écran des arbres, **Rejoindre un arbre partagé**
(module `src-tauri/src/sync.rs`, interface `src/lib/sync.tsx`). Pas de serveur ni de compte : l'utilisateur choisit un dossier
déjà partagé entre les ordinateurs (Dropbox, Google Drive, OneDrive, dossier réseau, clé USB qu'on promène…).
Ordinateur seulement : Android ne donne pas accès à un dossier libre.

### Dossier partagé

```text
<nom de l'arbre>/
  synchro.json                       format, identifiant et nom de l'arbre
  base.json                          état de l'arbre au moment du partage (lignes à rejouer)
  appareils/<id>/appareil.json       nom de l'ordinateur
  appareils/<id>/<date>-<uid>.json   une entrée de l'historique : libellé, date, lignes avant/après
  documents/<id de l'arbre>/<fichier> photos et documents
```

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

### Rejoindre

`sync_join` recrée l'arbre à partir de `base.json` avec les **mêmes identifiants** (contrairement à l'import d'une
sauvegarde), copie les documents, puis toutes les modifications faites depuis arrivent par le chemin normal, avec aperçu.
Rejoindre depuis l'ordinateur d'origine (après « Arrêter la synchronisation ») relie simplement l'arbre existant.
