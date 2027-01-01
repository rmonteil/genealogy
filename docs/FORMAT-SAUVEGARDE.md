# Format de la sauvegarde `.zip`

Une sauvegarde (onglet *Sauvegarde › Sauvegarde complète*) est une archive `.zip` qui contient :

| Fichier | Contenu |
|---|---|
| `arbre.json` | toutes les données, format de l’application (c’est lui qui est relu à l’import) |
| `arbre.ged` | les mêmes personnes en GEDCOM 5.5.1, pour les autres logiciels |
| `documents/<chemin de stockage>` | les photos et documents |

On peut fabriquer une archive à la main (ou avec un script) : seul `arbre.json` est obligatoire. À l’import, tous les
identifiants sont régénérés. Ceux des personnes sont retenus s’ils ont la forme d’un UUID : un script qui redonne le même UUID à
la même personne permet de la reconnaître à la mise à jour suivante, quoi qu’il ait corrigé sur sa fiche.

**Mettre à jour un arbre existant** (*Réglages › Sauvegarde › Reprendre une sauvegarde dans cet arbre*, `src-tauri/src/update.rs`) : la même archive peut aussi entrer dans un arbre déjà ouvert. Les personnes sont reconnues par leurs identifiants, puis par prénoms, noms, dates, notes identiques, puis par leurs proches déjà reconnus ; les sources par titre, cote et adresse ; les documents par leur contenu (sans la marque de provenance APP11 des JPEG), le titre départageant deux documents de même image ; les citations par source, personne, événement et page. Ce qui manque est ajouté, les champs vides ou moins précis sont complétés, rien n’est supprimé ; le tout passe par l’aperçu et l’historique (docs/HISTORIQUE.md). Une archive sans
`arbre.json` est lue à partir du premier fichier `.ged` qu’elle contient.

## `arbre.json`

```json
{
  "format": "arbre-de-famille",
  "version": 1,
  "exported_at": "2026-12-20T20:13:01.123Z",
  "data": {
    "tree": { "id": "t1", "name": "Famille Monteil", "root_person_id": "p1", "created_at": "2026-12-20T20:13:01.123Z" },
    "persons": [
      {
        "id": "p1",
        "tree_id": "t1",
        "first_names": "Victor Marie",
        "last_name": "Hugo",
        "birth_name": "",
        "sex": "M",
        "birth_date": "26/02/1802",
        "birth_place": "Besançon",
        "death_date": "22/05/1885",
        "death_place": "Paris",
        "is_deceased": true,
        "occupation": "Écrivain",
        "notes": "Texte libre, sauts de ligne autorisés.",
        "photo_document_id": null,
        "wikipedia_url": "https://fr.wikipedia.org/wiki/Victor_Hugo"
      }
    ],
    "parentLinks": [{ "tree_id": "t1", "parent_id": "p0", "child_id": "p1" }],
    "unions": [
      { "id": "u1", "tree_id": "t1", "person1_id": "p1", "person2_id": "p2", "kind": "mariage", "date": "12/10/1822", "place": "Paris", "ended": false }
    ],
    "documents": [
      {
        "id": "d1", "tree_id": "t1", "title": "Acte de naissance", "kind": "acte", "description": "", "doc_date": "1802",
        "storage_path": "t1/d1.jpg", "mime_type": "image/jpeg", "size_bytes": 123456, "created_at": "2026-12-20T20:13:01.123Z"
      }
    ],
    "documentPersons": [{ "tree_id": "t1", "document_id": "d1", "person_id": "p1" }]
  },
  "workspace": {
    "finds": [
      {
        "id": "f1", "tree_id": "t1", "kind": "note", "title": "Recensement de 1906", "content": "Pierre Martin habite à côté.",
        "url": "", "source": "Archives du Cantal", "document_id": null, "hypothesis_id": "h1",
        "created_at": "2026-12-20T20:13:01.123Z", "updated_at": "2026-12-20T20:13:01.123Z"
      }
    ],
    "hypotheses": [
      {
        "id": "h1", "tree_id": "t1", "title": "Qui est le père de Jean ?", "notes": "", "person_id": "p1", "relation": "pere",
        "status": "ouverte", "chosen_candidate_id": null, "created_at": "2026-12-20T20:13:01.123Z", "updated_at": "2026-12-20T20:13:01.123Z"
      }
    ],
    "candidates": [
      {
        "id": "c1", "tree_id": "t1", "hypothesis_id": "h1", "person_id": null, "first_names": "Pierre", "last_name": "Martin",
        "sex": "M", "birth_date": "vers 1865", "birth_place": "", "death_date": "", "death_place": "",
        "arguments": "Voisin en 1906.", "created_at": "2026-12-20T20:13:01.123Z"
      }
    ],
    "dismissals": [
      { "candidate_id": "c1", "tree_id": "t1", "reason": "Son acte nomme d’autres parents.", "created_at": "2026-12-22T20:13:01.123Z" }
    ]
  }
}
```

### Personnes (`persons`)

Tous les champs sont facultatifs sauf `id` ; un champ absent vaut sa valeur vide.

| Champ | Contenu |
|---|---|
| `first_names`, `last_name` | prénoms, nom d’usage |
| `birth_name` | nom de naissance s’il diffère (nom de jeune fille) ; c’est lui que l’application montre partout, `last_name` reste sur la fiche comme nom d’épouse |
| `sex` | `F`, `M` ou `U` (inconnu) |
| `birth_date`, `death_date` | texte libre : `12/03/1921`, `03/1921`, `1921`, `vers 1850`, `avant 1900`, `après 1900`, `entre 1850 et 1860` |
| `birth_place`, `death_place`, `occupation` | texte libre |
| `is_deceased` | `true` si la personne est décédée (même sans date connue) |
| `notes` | « Son histoire » : texte libre |
| `photo_document_id` | identifiant d’un document de `documents` utilisé comme photo de profil, ou `null` |
| `wikipedia_url` | **page Wikipédia d’une personne connue**, ou `""`. Doit être une adresse de `wikipedia.org` (n’importe quelle langue, `https://` ajouté s’il manque, espaces changés en `_`) ; une adresse d’un autre site est ignorée à l’import. Les personnes qui en ont une apparaissent dans l’écran *Personnes remarquables* et ont une étoile dans l’arbre. |

### Autres listes

- `parentLinks` : un lien par parent et par enfant (deux lignes pour un enfant dont on connaît le père et la mère).
- `unions` : `kind` vaut `mariage`, `pacs`, `union` ou `autre` ; `ended` = divorce ou séparation.
- `documents` : `kind` vaut `photo`, `acte`, `texte` ou `autre` ; le fichier doit être dans l’archive sous
  `documents/<storage_path>` (sinon le document est ignoré). `storage_path` est libre (`<arbre>/<id>.<extension>`
  conseillé) ; l’extension sert à reconnaître le type du fichier.
- `documentPersons` : rattache un document à une ou plusieurs personnes.
- `identities` (facultatif, à côté de `data`) : `{ "person_id", "uids": […], "former": [{ "first_names", "last_name", "birth_name",
  "birth_date", "birth_place", "death_date", "death_place", "occupation" }] }`. `uids` : autres identifiants (UUID) de la même personne, venus de
  sauvegardes précédentes ou de fiches fusionnées. `former`, écrit seulement par les scripts : ce que disait la fiche avant une
  correction. Une ancienne fiche n’est reconnue que si prénoms et nom sont exactement ceux-là et qu’un proche est commun ; une
  valeur restée à l’ancienne version est alors corrigée.
- `highlights` (facultatif, absent des anciennes sauvegardes) : choix faits à la main parmi les personnes remarquables, un par
  personne et par raison : `{ "tree_id": "t1", "person_id": "p1", "reason": "charge", "hidden": false, "text": "Maire de 1890 à 1904" }`.
  `reason` vaut `combat`, `charge`, `metier`, `connu`, `longevite` ou `destin` (une autre valeur est gardée telle quelle) ;
  `hidden` à `true` = ne pas montrer, même si l’application repère cette personne ; `text` vide = la phrase trouvée sur la fiche.
  Les personnes repérées automatiquement n’y sont pas. Mise à jour d’un arbre : un choix déjà fait dans l’arbre est gardé.

- `residences` (facultatif, absent des anciennes sauvegardes) : lieux de vie, autant que voulu par personne :
  `{ "id": "…", "tree_id": "t1", "person_id": "p1", "place": "Paris", "address": "12 rue Blanche", "date": "de 1904 à 1910", "citation_id": null }`.
  `place` est la commune, écrite comme les autres lieux ; `address` et `date` peuvent être vides. `date` accepte aussi `de 1904 à 1910`,
  `depuis 1904` et `jusqu’en 1910`. `citation_id` : la citation (`sources.citations`) de la même personne qui le prouve, ou `null`.
  Mise à jour d’un arbre : un lieu est reconnu à son `id`, sinon à sa commune, sa date et son adresse ; ce qui manque est complété. Garder
  le même `id` (UUID) d’une sauvegarde à l’autre.
- `text_corrections` (facultatif, à côté de `data`) : `[{ "before", "after" }]`, les passages réécrits depuis les sauvegardes
  précédentes, par exemple une transcription relue sur l’image. À la mise à jour d’un arbre, chaque `before` trouvé mot pour mot dans
  les notes des personnes, les titres et descriptions des documents, les sources et les extraits de citations devient `after` (vide : le
  passage est retiré) ; le reste du texte ne bouge pas. Dans l’ordre de la liste, du plus long au plus court. Une sauvegarde qui en
  contient porte `"version": 2` : une application plus ancienne la refuse, au lieu de garder le texte faux à côté du bon. L’application
  n’en écrit jamais (ses propres sauvegardes restent en version 1).
- `personal_notes` (facultatif, à côté de `data`, depuis la 0.14.0) : notes personnelles de l’utilisateur,
  `[{ "person_id": "p1", "text": "…" }]`. Seulement dans `arbre.json` de la sauvegarde complète : jamais dans `arbre.ged`, ni dans la
  sauvegarde `.zip` d’une branche. Mise à jour d’un arbre : les lignes qui manquent sont ajoutées à la suite ; rien n’est effacé ni remplacé,
  même en demandant les valeurs de la sauvegarde.

### Espace de travail (`workspace`, facultatif)

L’écran *Recherches* : ce qui n’est pas encore rangé dans l’arbre. Absent des anciennes sauvegardes (il est alors vide).

- `finds` (trouvailles) : `kind` vaut `note`, `lien` ou `document`. `url` pour un lien ; `document_id` pour un document
  (un document de `documents`, qui n’est rattaché à personne tant que la trouvaille n’est pas rangée) ; `source` = où
  on l’a trouvée ; `hypothesis_id` = hypothèse qu’elle concerne, ou `null`.
- `hypotheses` : une question (`title`), éventuellement sur une personne (`person_id`) et un lien recherché
  (`relation` : `pere`, `mere`, `conjoint`, `enfant` ou `autre`). `status` : `ouverte`, `validee` ou `abandonnee` ;
  `chosen_candidate_id` = piste retenue.
- `candidates` (pistes d’une hypothèse) : soit une personne de l’arbre (`person_id`), soit une personne décrite par ses
  champs (`first_names`, `last_name`, `sex`, dates et lieux) ; `arguments` = indices pour ou contre.
- `dismissals` (depuis la 0.11.0) : pistes écartées, avec la raison (`reason`). Absent des sauvegardes plus anciennes.

Une piste s’affiche dans l’arbre si son hypothèse est `ouverte` et désigne une place précise (`person_id` et une `relation`
autre que `autre`) ; `notes` dit alors ce qu’il manque pour la prouver. Des identifiants stables (UUID) d’une sauvegarde à
l’autre évitent que reprendre une sauvegarde propose deux fois la même piste ; une piste écartée ou confirmée ici le reste.

### Sources structurées (`sources`, facultatif)

Absent des anciennes sauvegardes (il est alors vide).

```json
"sources": {
  "sources": [
    {
      "id": "s1", "tree_id": "t1", "title": "État civil de Cardaillac, naissances 1888", "kind": "etat-civil",
      "repository": "Archives départementales du Lot", "cote": "4 E 870", "url": "https://archives.lot.fr/…", "notes": "",
      "created_at": "2026-12-21T01:00:00.000Z", "updated_at": "2026-12-21T01:00:00.000Z"
    }
  ],
  "citations": [
    {
      "id": "c1", "tree_id": "t1", "source_id": "s1", "person_id": "p1", "document_id": "d1", "event": "naissance",
      "page": "acte n° 13, vue 2", "quality": "original", "extract": "", "created_at": "2026-12-21T01:00:00.000Z",
      "ai_reading": "a-verifier"
    }
  ]
}
```

- `sources` : décrite une fois, citée autant de fois qu’il faut. `kind` vaut `etat-civil`, `paroisse`, `recensement`,
  `militaire`, `notaire`, `base` (base ou arbre en ligne), `livre`, `temoignage` ou `autre` ; `repository` = lieu de
  conservation ; `cote` = cote d’archives.
- `citations` : la source citée sur une fiche. `event` : `general`, `naissance`, `bapteme`, `mariage`, `deces`,
  `inhumation`, `recensement` ou `autre` ; `page` = page, vue ou numéro d’acte ; `quality` (qualité de la preuve) :
  `original` (acte vu), `copie` (copie, relevé, index), `indirect` (arbre en ligne, témoignage) ou `supposition` ;
  `extract` = ce que dit la source ; `document_id` = image de l’acte, ou `null` ; `ai_reading` (qui a lu l’acte) :
  `""` (une personne), `a-verifier` (une IA, pas encore relue) ou `verifiee` (une IA, puis relue sur l’image).
  Absent des sauvegardes plus anciennes : vaut alors `""`.

### Lectures d’actes par une IA (`readings`, facultatif)

Les transcriptions faites par *Aide à la lecture*, gardées pour ne pas redemander. Absent des anciennes sauvegardes
(il est alors vide).

```json
"readings": [
  {
    "id": "r1", "tree_id": "t1", "document_id": "d1", "tool": "Claude",
    "text": "TRANSCRIPTION\nL’an mil huit cent…", "status": "a-verifier", "created_at": "2026-12-21T11:30:00.000Z",
    "layout": "[{\"at\":[0.12,0.2,0.95,0.24,0.1],\"words\":[[0.12,0.15],null]}]"
  }
]
```

- `document_id` : le document lu (une lecture dont le document manque est ignorée) ; `tool` : l’outil qui a lu ;
  `text` : la réponse complète, en trois parties titrées `TRANSCRIPTION`, `FRANÇAIS COURANT` (depuis la 0.13.0) et
  `EN CLAIR` ; `status` : `a-verifier` (pas encore relue) ou `verifiee`
  (relue par une personne sur l’image).
- `layout` (depuis la 0.13.0, facultatif) : place du texte sur l’image, en JSON dans une chaîne, vide si inconnue. Un élément
  par ligne non vide de la transcription, ou `null` : `at` = x et y du début de la ligne, x et y de sa fin (bas des petites
  lettres), hauteur de l’écriture ; `words` = bords gauche et droit de chaque mot séparé par des espaces, ou `null` quand la
  place n’est pas sûre. Tout est en fractions (0 à 1) de la largeur et de la hauteur de l’image.
- Mise à jour d’un arbre : une lecture au même `created_at` et au même `tool` qu’une lecture déjà là est la même, même si un mot
  y a été corrigé depuis. Elle n’est pas ajoutée une seconde fois. Un script doit donc garder ces deux valeurs d’une fois à l’autre.

## GEDCOM

Correspondances propres à l’application, en plus des balises habituelles (`NAME`, `SEX`, `BIRT`, `DEAT`, `OCCU`, `NOTE`,
`FAM`, `MARR`…) :

| Donnée | Export | Import |
|---|---|---|
| Page Wikipédia | `1 WWW https://fr.wikipedia.org/wiki/…` sous l’individu | `WWW`, `_WWW`, `_URL` ou `URL` sous l’individu, ou `OBJE` dont le `FILE` est une page de `wikipedia.org` ; le premier lien Wikipédia trouvé est gardé |
| Personne remarquable (choisie à la main) | `1 FACT` phrase + `2 TYPE Remarquable: charge` sous l’individu ; rien pour une personne retirée | idem |
| Nom de naissance / d’usage | premier `NAME` = naissance, second `NAME` avec `2 TYPE married` | idem |
| PACS, union libre | `1 EVEN` + `2 TYPE PACS` / `Union` dans la famille | idem |
| Sources | `0 @S1@ SOUR` : `1 TITL`, `1 REPO @R1@` + `2 CALN` (cote), `1 WWW`, `1 _TYPE` (type de source), `1 NOTE` ; dépôts `0 @R1@ REPO` + `1 NAME` | idem ; `ABBR` si pas de `TITL` ; une source écrite en clair (`1 SOUR texte`) devient une source |
| Lieux de vie | `1 RESI` sous l'individu, avec `DATE` (`FROM … TO …` pour une période), `PLAC` (commune), `ADDR` (adresse) et `SOUR` | idem ; `ADR1`, `CITY` et `CTRY` sont lus quand `ADDR` ou `PLAC` manque |
| Citations | `2 SOUR @S1@` sous `BIRT` / `DEAT`, sinon `1 SOUR @S1@` sous l'individu avec `2 EVEN` ; `PAGE`, `DATA` + `TEXT` (extrait), `QUAY` (3 acte original, 2 copie, 1 arbre ou témoignage, 0 supposition) ; image de l'acte en `OBJE` dans la sauvegarde `.zip` | idem, plus `SOUR` sous `CHR`, `BAPM`, `BURI`, `CENS` et sous le `MARR` d'une famille (cité pour les deux conjoints) |
| Documents (sauvegarde `.zip` seulement) | `1 OBJE` + `2 FILE documents/…` | non relus (le `.zip` passe par `arbre.json`) |
