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
